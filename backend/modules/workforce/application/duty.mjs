import { openSchedule } from './schedule.mjs'
import { openTeams } from './teams.mjs'
import { openDispatch } from './dispatch.mjs'
import { openHistory } from './history.mjs'
import { openWorkStatus } from './work-status.mjs'
import { preferenceOf, preferenceDigest, verifyPreference } from './session-grant.mjs'
import { bindTicket, checkReplay, modelGate, routeBinding } from './runtime.mjs'
import { createKernel } from '../../runtime/kernel.mjs'
import { createHash } from 'node:crypto'
import { generate } from '../../../application/generation.mjs'
import { routeFor } from '../../../providers/model-routes.mjs'
export { rates } from '../../../providers/model-routes.mjs'
import { execute, participants } from '../../../generated/worker.mjs'
import { openLedger } from '../persistence/ledger.mjs'
import { cost, defaultLimit } from '../domain/budget.mjs'
import { validId, terminal, check, validate, allocation } from './validation.mjs'
const digest = (s) => createHash('sha256').update(s).digest('hex')
const publicTicket = (ticket) => ({
  ...ticket,
  sessionPreference: undefined,
  preferenceDigest: undefined,
})
const incremental = new Set(['sync', 'limit', 'bill', 'resume', 'stop', 'submit', 'schedule'])
export function openDuty({
  path,
  database,
  settings,
  prices = settings.prices ?? null,
  transport = fetch,
  sessions,
  kernel = createKernel(sessions),
  worker = execute,
  clock = Date.now,
}) {
  const ledger = openLedger(path, database)
  const history = openHistory(ledger)
  const { db, one, list, limits, save, finish } = ledger
  const pricesFor = (name) => (name === settings.model ? prices : routeFor(settings, name).prices)
  const active = db.prepare(
    'SELECT receipt,binding FROM runs WHERE space=? AND id=? AND ticket IS NOT NULL',
  )
  const existingGrant = db.prepare(`SELECT receipt,binding,
    CASE WHEN binding LIKE '%:%' THEN NULL ELSE ticket END AS ticket
    FROM runs WHERE space=? AND id=?`)
  const currentBinding = () =>
    digest(
      JSON.stringify([
        settings.model,
        settings.endpoint,
        prices,
        ...(settings.models.length > 1 ? [settings.models, settings.extraRates] : []),
        // Bind queued calls and team checkpoints to the original provider, remote
        // model, price and credentials. Only this digest is persisted.
        ...(settings.routes?.length ? [settings.routes, settings.key] : []),
      ]),
    )

  function budgetIssue(space, r) {
    for (const target of ['', r.target]) {
      const cap = ledger.limitFor(space, target) ?? (target ? null : defaultLimit)
      if (!cap) continue
      const t = ledger.totals(space, target)
      if (t.used + t.held + (r.reserved ? 0 : 1) > cap.calls)
        return (target ? '项目' : '公司') + '调用额度已用完，尚未发送资料。'
      if (cap.usd !== null) {
        if (r.reserveUSD == null || t.unknown) return '有未知费用或单价未配置，无法预估本次金额。'
        if (t.amount + (r.reserved ? 0 : r.reserveUSD) > cap.usd)
          return (target ? '项目' : '公司') + '剩余预算不足以预留本次费用。'
      }
    }
  }
  function reserve(space, r) {
    const issue = budgetIssue(space, r)
    if (!issue) r.reserved = true
    return issue
  }
  let closed = false
  const dispatch = openDispatch(
    ledger,
    executePhase,
    () => {
      console.error('后台读写失败，请检查磁盘后重启服务。')
      close()
    },
    sessions,
  )
  function queue(space, r) {
    r.message = r.engine === 'model' ? reserve(space, r) : undefined
    r.status = r.message ? 'budget' : 'queued'
    save(space, r)
    dispatch.wake()
  }
  // execute() supports resuming from a written checkpoint. End the author's
  // synchronous checkpoint callback here, before it can enter the cover step.
  const handoff = Symbol('article handoff')
  async function executePhase(row, r, owner, signal) {
    const { space } = row
    const j = JSON.parse(row.ticket)
    const cover = !!row.checkpoint
    const kind = cover ? 'cover' : j.kind
    const model = !cover && j.engine === 'model'
    const phased = kind === 'mission' || kind === 'delegate'
    const siblings = phased ? new AbortController() : undefined
    const attempt = siblings ? AbortSignal.any([signal, siblings.signal]) : signal
    const approvedPreference = () => {
      const text = j.omitPreference === true ? '' : preferenceOf(sessions, space, owner)
      verifyPreference(j.preferenceDigest, text)
      return text
    }
    const read = () => active.get(space, r.id)
    const gate =
      model &&
      modelGate({
        kernel,
        space,
        r,
        binding: row.binding,
        currentBinding,
        read,
        preference: approvedPreference,
        budgetIssue,
        save,
        signal,
      })
    function guard() {
      attempt.throwIfAborted()
      if (model && !r.called) return gate.guard()
      const current = read()
      const live = current && JSON.parse(current.receipt)
      // Delegation executes local specialist steps after the lead's one call.
      // An article checkpoint is independent of the route used by the author.
      check(
        current &&
          current.binding === row.binding &&
          live.status === (cover ? 'designing' : r.called ? 'calling' : 'running') &&
          (cover ? live.designer : live.owner) === owner,
        '本次执行已变更或停止。',
      )
    }
    let failure
    function recordStart(context) {
      signal.throwIfAborted()
      if (model)
        verifyPreference(j.preferenceDigest, j.omitPreference === true ? '' : context?.preference)
      if (context) {
        if (cover) {
          r.designerSessionId = context.id
          r.designerSessionTurn = context.turns
        } else {
          r.sessionId = context.id
          r.sessionTurn = context.turns
        }
        save(space, r)
      }
    }
    // Team work enters a lane once per actual step. Never hold the lead's
    // decision lane while waiting for a specialist or re-enter it recursively.
    let started = false
    function step(member, type, run) {
      if (type !== kind || !r.team?.includes(member) || (!started && member !== owner))
        throw Error('分工执行员工与本次授权不一致。')
      const request = { source: 'duty', space, owner: member, kind, id: r.id, signal: attempt }
      return kernel.turn(
        request,
        (context) => {
          attempt.throwIfAborted()
          if (!started) {
            recordStart(context)
            started = true
          }
          return run()
        },
        guard,
      )
    }
    async function work(context) {
      if (!phased) recordStart(context)
      try {
        return await worker(j, attempt, {
          turn: phased ? step : undefined,
          written: JSON.parse(row.checkpoint) || undefined,
          checkpoint(written) {
            signal.throwIfAborted()
            r.status = 'designing'
            r.updated = written.at
            ledger.checkpoint(space, r, written)
            throw handoff
          },
          async generate(data) {
            signal.throwIfAborted()
            if (!model || !r.reserved || r.called)
              throw Error('模型授权无效，请重新提交。')
            const { accept, sessionPreference } = gate.begin(() => {
              Object.assign(r, { status: 'calling', reserved: false, called: Date.now() })
              // Commit the irreversible boundary before opening the connection.
              save(space, r)
            })
            let out
            try {
              out = await generate(
                settings,
                {
                  ...data,
                  sessionPreference,
                  profile: j.profile,
                  planning: j.kind === 'delegate',
                  auto: j.kind === 'agent',
                  audit: j.kind === 'audit',
                  reply: j.kind === 'reply',
                },
                signal,
                transport,
              )
            } catch (e) {
              failure = e
              r.usage = e.usage
              r.estimate = cost(pricesFor(j.name), e.usage)
              throw e
            } finally {
              accept()
            }
            r.usage = out.usage
            r.estimate = cost(pricesFor(j.name), r.usage)
            return out
          },
        })
      } catch (error) {
        // Promise.all stops on the first failing part. Dequeue its siblings
        // immediately so a later lane release cannot start a failed ticket.
        siblings?.abort()
        if (error !== handoff) throw error
        return handoff
      }
    }
    try {
      checkReplay(row.binding, publicTicket(j))
      check(
        (cover ? j.designer?.owner : j.scope?.owner) === owner,
        '执行员工与本次授权不一致。',
      )
      const result = phased
        ? await work()
        : await kernel.turn({ source: 'duty', space, owner, kind, id: r.id, signal }, work, guard)
      if (signal.aborted) return
      if (result === handoff) {
        // Release the author before competing for the designer. A restart
        // after the checkpoint takes this same path through ledger.next().
        r.status = 'queued'
        save(space, r)
        return
      }
      if (j.kind === 'delegate' && result.output.plan)
        r.team = participants(result.output.plan).map((m) => m.id)
      finish(
        space,
        r,
        result.output.need ? 'needsInput' : 'done',
        result.output.need ? result.output.body : undefined,
        result,
      )
    } catch (e) {
      if (!signal.aborted && r.status !== 'budget')
        finish(
          space,
          r,
          failure?.uncertain || e.uncertain ? 'uncertain' : 'failed',
          String(failure?.message || e.message || '执行中断').slice(0, 420),
        )
    }
  }
  function enqueue(space, company, ticket, cycle) {
    validate(ticket, company, settings)
    const previous = existingGrant.get(space, ticket.id)
    if (previous) {
      const existing = JSON.parse(previous.receipt)
      // Repeated previews of the same immutable plan/run keep their original
      // activity snapshot even after new ledger entries have been recorded.
      if (cycle && existing.cycle?.id === cycle.id) return
      check(!existing.teamRun && !existing.harness, '该编号已登记其他工作。')
      checkReplay(
        previous.binding,
        publicTicket(ticket),
        previous.ticket && publicTicket(JSON.parse(previous.ticket)),
      )
    } else {
      check(!teams.has(space, ticket.id), '该编号已登记团队协作。')
      const { id, kind, scope, target, name, engine } = ticket
      const preference =
        engine === 'model' && ticket.omitPreference !== true
          ? preferenceOf(sessions, space, scope.owner)
          : ''
      const r = {
        id,
        kind,
        target,
        owner: scope.owner,
        cycle,
        team:
          kind === 'delegate'
            ? [scope.owner, ...ticket.delegation.pool.map((p) => p.member.id)]
            : kind === 'mission'
              ? participants(ticket.plan).map((m) => m.id)
              : undefined,
        designer: ticket.designer?.owner,
        name,
        engine,
        created: Date.now(),
        reserveUSD: engine === 'model' ? allocation(pricesFor(name), ticket, preference) : 0,
      }
      // No await between checking the remaining budget and committing the reservation.
      if (engine === 'model') r.message = reserve(space, r)
      r.status = r.message ? 'budget' : 'queued'
      r.updated = r.created
      ledger.store(
        space,
        r,
        {
          ...ticket,
          sessionPreference: undefined,
          preferenceDigest: preferenceDigest(preference),
        },
        bindTicket(currentBinding(), publicTicket(ticket)),
      )
      dispatch.wake()
    }
  }
  function request(data) {
    const { client, company, action, id, target, ticket, pending = [], ack = [] } = data || {}
    check(typeof client === 'string' && /^[a-f0-9]{48}$/.test(client) && validId(company))
    const space = digest(client + '|' + company)
    // History is read-only and never participates in delivery or company sync.
    if (data.view === 'history') return history(space, data)
    check(
      Array.isArray(pending) && pending.every(validId) && Array.isArray(ack) && ack.every(validId),
    )
    // Interactive calls poll one receipt and never replace the company ledger.
    // Validate the target before processing a submit, cancellation or acknowledgement.
    const single = data.view === 'receipt'
    if (single)
      check(
        pending.length + ack.length === 1 &&
          (action === 'sync' ||
            (action === 'submit' && pending[0] === ticket?.id && pending.length === 1) ||
            (action === 'stop' && ack[0] === id && ack.length === 1)),
      )
    // A version is only valid for this connection, workspace and delivery filter.
    const conditional = typeof data.since === 'string'
    const version = (n) => n + '.' + digest(JSON.stringify([changes.generation, n, space, pending]))
    let after
    if (!single && incremental.has(action) && !ack.length && conditional && data.since) {
      const previous = Number(data.since.split('.', 1)[0])
      if (Number.isSafeInteger(previous) && previous >= 0 && data.since === version(previous)) {
        // A matching version may skip a read, never an authorized command.
        if (action === 'sync' && previous === changes.revision(space))
          return { unchanged: true, version: data.since }
        if (data.delta === true) after = previous
      }
    }
    if (action === 'submit') enqueue(space, company, ticket)
    else if (action === 'schedule') schedule.command(space, company, data)
    else if (action === 'team') teams.command(space, company, data)
    else if (action === 'limit') {
      check(target === '' || validId(target))
      const { calls, usd } = data
      check(
        Number.isInteger(calls) &&
          calls >= 0 &&
          calls <= 100000 &&
          (usd === null || (Number.isSafeInteger(usd) && usd >= 0 && usd <= 1e12)),
        '请检查预算上限',
      )
      ledger.limit(space, target, calls, usd)
    } else if (['resume', 'stop', 'bill'].includes(action)) {
      check(validId(id))
      const row = one(space, id)
      if (!row && action === 'stop') {
        // Even if stop races ahead of submit, this id cannot be admitted later.
        const tombstone = { id, status: 'cancelled', updated: Date.now() }
        ledger.record(space, tombstone)
      } else {
        check(row, '没有找到本次执行')
        const r = JSON.parse(row.receipt)
        if (action === 'stop' && r.harness) check(false, '请到员工后台停止整个自主任务。')
        if (action === 'resume' && r.status === 'budget') {
          if (r.teamRun) teams.command(space, company, { operation: 'resume', id: r.teamRun })
          else queue(space, r)
        }
        if (action === 'bill') {
          check(
            terminal.has(r.status) &&
              r.called &&
              Number.isSafeInteger(data.usd) &&
              data.usd >= 0 &&
              data.usd <= 1e12,
            '请按实际账单填写金额',
          )
          r.actual = data.usd
          ledger.update(space, r)
        }
        if (action === 'stop' && r.teamRun && !terminal.has(r.status))
          teams.command(space, company, { operation: 'stop', id: r.teamRun })
        else if (action === 'stop' && !terminal.has(r.status)) {
          dispatch.cancel(space, id)
          finish(
            space,
            r,
            'cancelled',
            r.called ? '请求已发出，请核对模型账单。' : '已停止，未调用模型。',
          )
        }
      }
    } else check(action === 'sync')
    for (const id of ack) ledger.acknowledge(space, id)
    if (single) {
      const row = pending.length ? ledger.receipt(space, pending[0]) : undefined
      if (!row) return { jobs: [] }
      const job = JSON.parse(row.receipt)
      if (terminal.has(job.status)) {
        job.result = JSON.parse(row.result) || undefined
        job.written = JSON.parse(row.checkpoint) || undefined
      }
      return { jobs: [job] }
    }
    const team = teams.snapshot(space, ack)
    const requested = new Set(pending)
    const deliveries = ledger.deliveries(space)
    const current = changes.revision(space)
    const patch =
      after === undefined
        ? undefined
        : changes.changed(space, after, current, requested, deliveries)
    const jobs = patch ?? list(space).sort((a, b) => b.updated - a.updated)
    for (const r of jobs) {
      if (!terminal.has(r.status) || !(requested.has(r.id) || (r.cycle && deliveries.has(r.id))))
        continue
      const row = one(space, r.id)
      r.result = JSON.parse(row.result) || undefined
      r.written = JSON.parse(row.checkpoint) || undefined
    }
    return {
      jobs,
      limits: { '': defaultLimit, ...limits(space) },
      totals: ledger.totals(space),
      prices,
      schedules: schedule.snapshot(space),
      ...team,
      ...(conditional ? { version: version(current) } : {}),
      ...(patch ? { deltaFrom: data.since } : {}),
    }
  }
  function close() {
    if (closed) return
    closed = true
    clearInterval(timer)
    dispatch.close()
    schedule?.close()
    teams?.close()
    ledger.close()
  }
  function beginTurn({ client, company, root, target = root, owner, alias, call, bytes }) {
    check(/^[a-f0-9]{48}$/.test(client) && [company, owner, root, target].every(validId))
    const space = digest(client + '|' + company)
    schedule.checkTurn(space, root, owner, target)
    const id = 'h' + digest(JSON.stringify([root, owner, call])).slice(0, 47)
    check(!one(space, id), '该轮模型请求已登记，请核对账单。')
    const price = pricesFor(alias)
    const now = Date.now()
    const r = {
      id,
      owner,
      target,
      name: alias,
      kind: 'agent',
      harness: true,
      engine: 'model',
      created: now,
      updated: now,
      started: now,
      reserveUSD: cost(price, { input: bytes + 1024, output: 4096 }),
    }
    const issue = reserve(space, r)
    check(!issue, issue)
    Object.assign(r, {
      reserved: false,
      called: now,
      status: 'calling',
      message: '自主任务 · 模型决策中',
    })
    ledger.record(space, r)
    return (usage, success) => {
      if (closed || r.status !== 'calling') return
      const latest = JSON.parse(one(space, id).receipt)
      if (latest.status !== 'calling') return
      r.usage = usage
      r.estimate = cost(price, usage)
      finish(
        space,
        r,
        success ? 'done' : usage ? 'failed' : 'uncertain',
        success ? '自主任务 · 模型已返回决策' : '请核对此轮模型用量，未自动重发。',
      )
    }
  }
  // A failed migration or recovery must leave no pending dispatch, timer or
  // session release callback behind, even when the worker never became ready.
  let schedule, teams, changes, timer
  try {
    for (const row of ledger.pending()) {
      const r = JSON.parse(row.receipt)
      const recovery = kernel.recover({
        sent: (!!r.called || r.status === 'calling') && !row.checkpoint,
        settled: terminal.has(r.status),
        approved:
          !!row.checkpoint || r.engine !== 'model' || routeBinding(row.binding) === currentBinding(),
      })
      if (recovery === 'reconcile')
        finish(row.space, r, 'uncertain', '服务中断，模型请求结果待核对。请先检查账单，未自动重发。')
      else if (recovery === 'block')
        finish(row.space, r, 'failed', '模型、接口或单价发生变化，请重新授权。')
      else if (recovery === 'resume') {
        // Some pre-session receipts only name the employee on the ticket.
        // Restore that identity before dispatch excludes occupied employees.
        const missing = !r.owner || (r.kind === 'article' && !r.designer)
        if (missing) {
          const ticket = JSON.parse(one(row.space, r.id).ticket)
          r.owner ||= ticket.scope?.owner
          if (ticket.kind === 'article') r.designer ||= ticket.designer?.owner
          if (!validId(r.owner) || (row.checkpoint && !validId(r.designer))) {
            finish(row.space, r, 'failed', '原始授权缺少执行员工，请重新提交。')
            continue
          }
        }
        if (r.status === 'budget' && !missing) continue
        if (r.status !== 'budget') r.status = 'queued'
        save(row.space, r)
      }
    }
    schedule = openSchedule({
      db,
      settings,
      sessions,
      isClosed: () => closed,
      enqueue,
      list,
      clock,
      cancel(space, id) {
        for (const r of list(space)) {
          if (r.cycle?.id !== id || terminal.has(r.status)) continue
          dispatch.cancel(space, r.id)
          finish(space, r, 'cancelled', '周期计划已暂停或撤销')
        }
      },
    })
    teams = openTeams({
      sessions,
      kernel,
      db,
      settings,
      currentBinding,
      budgetIssue,
      transport,
      pricesFor,
      cost,
      allocation,
      reserve,
      one,
      check,
      fatal() {
        console.error('后台协作读写失败，请检查磁盘后重启服务。')
        close()
      },
    })
    changes = ledger.observe()
    // Native tool-calling model turns share the company ledger with the older jobs.
    // Persist the call before transport. A crashed process may have been charged.
    for (const row of ledger.interrupted()) {
      finish(row.space, JSON.parse(row.receipt), 'uncertain', '员工会话中断，模型用量待核对。')
    }
    schedule.tick()
    timer = setInterval(() => {
      try {
        schedule.tick()
      } catch {
        console.error('无法处理周期任务，请检查本机数据库后重新启动服务。')
        close()
      }
    }, 5000)
    timer.unref()
    dispatch.wake()
  } catch (error) {
    close()
    throw error
  }
  return {
    request,
    close,
    tick: schedule.tick,
    connectSchedule: schedule.connect,
    restrictSchedules: schedule.restrict,
    beginTurn,
    ...openWorkStatus(ledger, changes, digest),
  }
}
