import { createHash, randomBytes } from 'node:crypto'

import { object } from '../domain/cloud.ts'
import { may, type Principal, type Permission } from '../domain/membership.ts'
import {
  type AuthorizeDispatch,
  type RecordCompletion,
  type JobInfo,
  type NodeInfo,
  type QueueRepository,
  leaseDecision,
  dispatchPermission,
  executeDispatch,
  dispatchLeaseMs,
  hardLimit,
  credential,
  text,
  title,
  check,
  fields,
} from '../domain/dispatch.ts'
const digest = (value: string) =>
  createHash('sha256')
    .update(value)
    .digest('hex')
const id = () => randomBytes(16).toString('hex')
const secret = () => randomBytes(32).toString('hex')
function nodeView({ id, name, seen, revoked }: NodeInfo) {
  return { id, name, seen, revoked: !!revoked }
}
function jobView(row: JobInfo | undefined, canDispatch = true) {
  check(row, 503)
  const { id, name, status, kind, created, updated, attempts, node, until, reason } = row
  return {
    id,
    name,
    status,
    kind,
    created,
    updated,
    attempts,
    node,
    until,
    reason,
    text: canDispatch ? row.output ?? '' : '',
  }
}

export function openDispatch(
  store: QueueRepository,
  clock: () => number,
  onComplete: RecordCompletion,
  require59?: AuthorizeDispatch,
) {
  const atomic = <T>(work: (now: number) => T) => store.write(() => work(clock()))
  function valid(owner: string, tenant: string, permission: Permission) {
    if (!require59) return true
    try {
      return !!require59(owner, tenant, permission)
    } catch (e) {
      if (
        object(e) &&
        e.name === 'CloudError' &&
        typeof e.status === 'number' &&
        [403, 404].includes(e.status)
      )
        return false
      throw e
    }
  }

  function sweep(tenant: string, now: number) {
    for (const node of store.activeNodes(tenant)) {
      if (!valid(node.issuer, tenant, 'manage')) store.invalidate(tenant, node.id)
    }
    for (const job of store.unfinished(tenant)) {
      const change = leaseDecision(job, now, valid(job.sender, tenant, 'dispatch'))
      if (!change) continue
      if (change.status === 'queued') store.release(now, change.reason, tenant, job.id)
      else store.terminate(change.status, now, change.reason, tenant, job.id)
    }
  }
  function request(ctx: Principal, cmd: unknown) {
    const { tenant, user, role } = ctx
    check(
      title(tenant, 128) &&
        title(user, 128) &&
        (!object(cmd) || cmd.tenant === undefined || cmd.tenant === tenant),
      403,
      '组织无权访问。',
    )
    const permission = dispatchPermission(cmd)
    check(object(cmd))
    return atomic((now) => {
      const allowed = (scope: Permission) =>
        require59 ? valid(user, tenant, scope) : may(role, scope)
      check(allowed(permission), 403, '当前角色无权执行此操作。')
      const base = ['op', 'tenant']
      sweep(tenant, now)
      switch (cmd.op) {
        case 'list': {
          fields(cmd, base)
          const dispatch = allowed('dispatch')

          const nodes = store.nodes(tenant).map(nodeView)
          const jobs = store.jobs(tenant).map((row) => jobView(row, dispatch))
          return {
            nodes,
            jobs,
            now,
            next: store.next(tenant),
            dispatch,
            manage: allowed('manage'),
          }
        }
        case 'local': {
          fields(cmd, [...base, 'job', 'approved'])
          check(allowed('dispatch') && cmd.approved === true, 403, '请确认本次处理的首单和用量。')
          check(
            title(cmd.job, 64) && store.next(tenant) === cmd.job,
            409,
            '队首已变化，请刷新后重新确认。',
          )
          // Issue a short-lived in-station capability and use the normal claim
          // and completion checks, inside the same outer transaction.
          const key = secret()
          const machine = id()

          store.addNode(machine, tenant, user, '本站-' + machine, digest(key))
          const result = worker({ op: 'claim', key })
          const task = result.task
          check(task?.id === cmd.job, 409, '任务状态已变化，请重新确认。')
          worker({ op: 'complete', key, job: task.id, lease: task.lease, text: executeDispatch(task) })

          store.retireLocal(tenant, task.id, machine)
          return { job: jobView(store.lookup(tenant, task.id)) }
        }
        case 'register': {
          fields(cmd, [...base, 'name'])
          check(title(cmd.name, 60), 400, '节点名须为 1 至 60 字的单行文本。')

          const rows = store.activeNodes(tenant)
          check(rows.length < 16, 429, '最多启用 16 个节点。')
          const name = cmd.name.trim()
          check(!rows.some((n) => n.name === name), 409, '该节点名已启用。')
          const key = secret()

          const node = store.addNode(id(), tenant, user, name, digest(key))
          return { node: nodeView(node), key }
        }
        case 'revoke': {
          fields(cmd, [...base, 'node'])
          check(title(cmd.node, 64))
          check(store.invalidate(tenant, cmd.node), 404, '未找到有效节点。')
          sweep(tenant, now)
          return { ok: true }
        }
        case 'submit': {
          fields(cmd, [...base, 'name', 'kind', 'goal', 'text', 'requestId'])
          const { requestId, name, text: input, goal, kind = 'seats' } = cmd
          check(typeof requestId === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(requestId))
          check(
            title(name, 160) && text(input, 12000) && text(goal, 500),
            400,
            '资料名最多 160 字、目标 500 字、原文 12000 字。',
          )
          check(kind === 'seats' || kind === 'summary')
          const signature = digest(JSON.stringify([name, kind, input, goal]))

          const prior = store.prior(tenant, user, requestId)
          if (prior) {
            check(prior.signature === signature, 409, '此请求编号已用于其他内容，请重新确认任务。')
            return { job: jobView(prior), duplicate: true }
          }

          const quota = store.usage(tenant, now)
          check(
            quota.pending < 32 && quota.daily < 200,
            429,
            '组织最多同时排队 32 单，每 24 小时可提交 200 单。',
          )
          // Check the task is satisfiable before it can monopolize the queue.
          executeDispatch({ text: input, goal, kind })

          const row = store.submit({
            id: id(),
            tenant,
            user,
            requestId,
            signature,
            name,
            kind,
            goal,
            input,
            now,
          })
          return { job: jobView(row), duplicate: false }
        }
        case 'cancel': {
          fields(cmd, [...base, 'job'])
          check(title(cmd.job, 64))
          check(
            store.terminate('cancelled', now, '已取消', tenant, cmd.job),
            409,
            '任务不存在或已结束。',
          )
          return { job: jobView(store.lookup(tenant, cmd.job)) }
        }
        default:
          check(false)
      }
    })
  }

  function worker(cmd: unknown) {
    check(object(cmd) && credential(cmd.key), 403, '节点授权无效。')
    const claim = cmd.op === 'claim',
      done = cmd.op === 'complete'
    check(claim || done || cmd.op === 'heartbeat')
    fields(cmd, claim ? ['op', 'key'] : ['op', 'key', 'job', 'lease', 'text'])
    const { key, job, lease, text: output } = cmd
    if (!claim) check(title(job, 64) && credential(lease))
    if (done) check(text(output, 13000))
    const result = atomic((now) => {
      const node = store.node(digest(key))
      check(node, 403, '节点授权无效。')
      const { tenant } = node
      sweep(tenant, now)
      // Commit the invalidation even if this caller has just lost permission.

      if (!store.touch(now, tenant, node.id)) return { denied: true }
      if (claim) {
        if (store.busy(tenant, node.id)) return { task: null }
        const lease = secret()
        const row = store.claim(
          tenant,
          node.id,
          digest(lease),
          now + dispatchLeaseMs,
          now + hardLimit,
          now,
        )
        if (!row) return { task: null }
        const { input, ...info } = row
        return { task: { ...info, text: input, lease } }
      }
      check(typeof job === 'string' && typeof lease === 'string')
      const row = store.lookup(tenant, job)
      if (!row || row.node !== node.id || row.lease !== digest(lease)) return { expired: true }
      if (done && row.status === 'done' && row.output === output)
        return { ok: true, duplicate: true }
      if (
        row.status !== 'running' ||
        row.until === null ||
        row.until <= now ||
        row.deadline === null
      )
        return { expired: true }
      if (!done) {
        const until = Math.min(now + dispatchLeaseMs, row.deadline)

        store.renew(tenant, row.id, now, until)
        return { ok: true, until }
      }
      check(
        typeof output === 'string' &&
          output === executeDispatch({ kind: row.kind, goal: row.goal, text: row.input }),
        409,
        '节点结果与原文不符，已阻止交付。',
      )

      store.complete(tenant, row.id, output, now)
      const charged = onComplete({ tenant, job: row.id, units: 1, user: row.sender })
      check(
        !(
          charged &&
          (typeof charged === 'object' || typeof charged === 'function') &&
          'then' in charged &&
          typeof charged.then === 'function'
        ),
        503,
        '用量记录必须与交付同步。',
      )
      return { ok: true, duplicate: false }
    })
    check(!result.denied, 403, '节点所属成员已失去管理权限。')
    check(!result.expired, 409, '租约无效或任务已结束，请重新领取。')
    return result
  }
  // The organization service calls this before committing role changes.
  // A revoke-then-regrant must never resurrect a task or node credential.
  return { request, worker, sweep: (tenant: string) => atomic((now) => sweep(tenant, now)) }
}
