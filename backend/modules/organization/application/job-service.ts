// The station only executes an explicitly authorized, bounded local Pi extract.
// Each durable row belongs to the authenticated account, not a supplied company.
import { integer, object } from '../domain/cloud.ts'
import type { Job, JobRepository, WorkspaceRef, CheckWorkspace } from '../domain/jobs.ts'
import { createHash, randomBytes } from 'node:crypto'
import type { execute } from '../../../generated/worker.mjs'

function check(
  test: unknown,
  status = 400,
  message = '请检查云端任务编号和请求内容。',
): asserts test {
  if (!test) throw Object.assign(Error(message), { name: 'CloudError', status })
}
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)
const valid = (text: unknown, max: number): text is string =>
  typeof text === 'string' &&
  text.length <= max &&
  !!text.trim() &&
  text.isWellFormed() &&
  !/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)
const single = (text: unknown, max: number): text is string =>
  valid(text, max) && !/[\r\n\t]/.test(text)
const exact = (obj: unknown, fields: string[]): obj is Record<string, unknown> =>
  object(obj) &&
  Object.keys(obj).length === fields.length &&
  fields.every((k) => Object.hasOwn(obj, k))
const day = 86400000
const leaseTime = 30000
function show(row: Job) {
  const { work, revision, body, ...summary } = row
  return {
    ...summary,
    ...(work ? { workspaceRef: { id: work, version: revision } } : {}),
    ...(body ? { body } : {}),
  }
}

function validRef(value: unknown): value is WorkspaceRef {
  return (
    exact(value, ['id', 'version']) &&
    validId(value.id) &&
    integer(value.version) &&
    value.version > 0
  )
}

interface ActiveJob {
  lease: string
  owner: string
  id: string
  controller: AbortController
}

export class JobService {
  private active: ActiveJob | null = null
  private stopped = false
  private healthy = false
  private last = 0
  private readonly store: JobRepository
  private readonly clock: () => number
  private readonly execute: typeof execute
  private readonly assertWorkspaceRef?: CheckWorkspace

  constructor(
    store: JobRepository,
    clock: () => number,
    run: typeof execute,
    validate?: CheckWorkspace,
  ) {
    this.store = store
    this.clock = clock
    this.execute = run
    this.assertWorkspaceRef = validate
  }

  private lookup(owner: string, id: string) {
    const row = this.store.detail(owner, id)
    check(row, 404, '找不到可访问的云端任务，请刷新列表。')
    return row
  }
  private create(data: Record<string, unknown>, owner: string, id: string) {
    const { title, goal, text, delay, confirmed, workspaceRef: ref } = data
    check(
      confirmed === true && typeof delay === 'number' && [0, 60, 3600, 86400].includes(delay),
      400,
      '请核对本次资料、时间和授权。',
    )
    check(
      single(title, 150) && single(goal, 300) && valid(text, 12000) && !text.includes('\ufffd'),
      400,
      '标题最多 150 字，目标最多 300 字，正文最多 12000 字。请移除控制字符。',
    )
    if (ref !== undefined) check(validRef(ref), 400, '协作工作单引用无效。')
    const signature = createHash('sha256')
      .update(JSON.stringify([title, goal, text, delay, ref?.id, ref?.version]))
      .digest('hex')
    const now = this.clock()
    return this.store.write(() => {
      const prior = this.store.prior(owner, id)
      if (prior) {
        check(signature === prior.signature, 409, '编号已使用或记录已删除，请刷新并重新确认。')
      } else {
        if (ref) {
          check(
            typeof this.assertWorkspaceRef === 'function',
            409,
            '请在支持协作的同步站重新派工。',
          )
          this.assertWorkspaceRef(owner, ref)
        }
        const quota = this.store.quota(owner, now - day)
        check(quota.pending < 8, 429, '最多同时保留 8 条未完成任务。')
        check(quota.kept < 80, 429, '最多保留 80 条云端任务，请先下载并清理旧记录。')
        check(quota.daily < 60, 429, '每个账号 24 小时内最多提交 60 条任务。')
        this.store.add({
          owner,
          id,
          signature,
          title,
          goal,
          input: text,
          ref,
          created: now,
          due: now + delay * 1000,
        })
      }
      return { job: show(this.lookup(owner, id)) }
    })
  }
  request(data: unknown, owner: string) {
    check(!this.stopped, 503, '云端任务服务已停止。')
    check(object(data) && data.action === 'jobs' && typeof owner === 'string' && owner.length)
    const keys = ['action', 'op', 'session']
    if (data.op === 'list') {
      check(exact(data, keys))
      return { items: this.store.list(owner).map(show) }
    }
    keys.push('id')
    check(validId(data.id))
    if (data.op === 'create') {
      keys.push('title', 'goal', 'text', 'delay', 'confirmed')
      if (Object.hasOwn(data, 'workspaceRef')) keys.push('workspaceRef')
      check(exact(data, keys))
      return this.create(data, owner, data.id)
    }
    check(typeof data.op === 'string' && ['get', 'stop', 'delete'].includes(data.op))
    if (data.op !== 'get') {
      keys.push('confirmed')
      check(data.confirmed === true)
    }
    check(exact(data, keys))
    const row = this.lookup(owner, data.id)
    if (data.op === 'stop') {
      if (row.status !== 'stopped') {
        check(this.store.stop(owner, data.id, this.clock()), 409, '任务已经结束，不能停止。')
        if (this.active && this.active.id === data.id && this.active.owner === owner)
          this.active.controller.abort()
      }
      return { job: show(this.lookup(owner, data.id)) }
    }
    if (data.op === 'delete') {
      // Retain just the request key and timestamps to reject stale replays.
      check(this.store.remove(owner, data.id, this.clock()), 409, '请先停止任务或核对最终状态。')
      return { deleted: true }
    }
    return { job: show(row) }
  }

  // A single atomic claim works across processes. Aborted hosts release their
  // own claim, crashed hosts leave an expiring lease. Recovered computation is
  // side-effect free; a fenced update can publish at most one final result.
  async tick() {
    if (this.stopped || this.active) return
    this.healthy = false
    this.store.purge(this.clock() - 30 * day)
    for (let i = 0; !this.stopped && i < 8; i++) {
      const now = this.clock()
      const lease = randomBytes(16).toString('hex')
      const row = this.store.claim(lease, now + leaseTime, now)
      if (!row) break
      const { owner, id, title, goal, input } = row
      const controller = new AbortController()
      this.active = { lease, owner, id, controller }
      let body: string | null = null
      try {
        const result = await this.execute(
          {
            id,
            kind: 'private',
            target: id,
            name: '同步站 Pi 摘录',
            engine: 'extract',
            scope: { company: owner, owner, task: id, source: id },
            role: '资料整理员',
            prompt: goal,
            source: { id, name: title, text: input },
          },
          AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        )
        if (valid(result?.output?.body, 30000)) body = result.output.body
      } catch {
        // Do not persist errors that might contain text from the account.
      } finally {
        if (!this.stopped) this.active = null
      }
      if (!this.stopped) this.store.finish(owner, id, lease, body, this.clock())
    }
    this.last = this.clock()
    this.healthy = !this.stopped
  }

  notifications(owner: string) {
    const rows = this.store.notifications(owner)
    return rows.map(({ id, status, updated }) => ({
      id: id + '.' + status,
      target: id,
      at: updated,
      title:
        status === 'done'
          ? '云端任务已交稿'
          : status === 'failed'
          ? '云端任务未完成'
          : '云端任务已停止',
      level: status === 'done' ? 'action' : status === 'failed' ? 'warning' : 'info',
      detail:
        '任务尾号 ' +
        id.slice(-6) +
        (status === 'done'
          ? ' · 可查看交付正文'
          : status === 'failed'
          ? ' · 请核对输入资料'
          : ' · 已清除待处理原文'),
    }))
  }
  close() {
    this.stopped = true
    if (this.active) {
      const { controller, owner, id, lease } = this.active
      controller.abort()
      this.active = null
      this.store.unclaim(owner, id, lease)
    }
  }
  health() {
    return {
      service: 'cloud-jobs',
      version: 1,
      ready: !this.stopped && ((this.healthy && this.clock() - this.last < 15000) || !!this.active),
    }
  }
}
