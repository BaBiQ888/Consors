import { openSchedule } from './schedule.ts'
import { openTeams } from './teams.ts'
import { openDispatch } from './dispatch.ts'
import { openWorkStatus } from './work-status.ts'
import { DutyCommands } from './commands.ts'
import { publicTicket, phaseExecutor } from './phase.ts'
import { preferenceOf, preferenceDigest } from './session-grant.ts'
import { bindTicket, checkReplay, digest, routeBinding } from './runtime.ts'
import { workspaceKey } from '../../runtime/bindings.ts'
import { participants, type execute, type Ticket } from '../../../generated/worker.js'
import { budgetIssue as overLimit, cost, defaultLimit, type Prices } from '../domain/budget.ts'
import type { Cycle, Receipt, Usage } from '../domain/receipt.ts'
import type { TurnCharge } from '../contracts.ts'
import type { Generate, Kernel, Ledger, ResolveRoute, Sessions, Settings, Changes } from '../ports.ts'
import { validId, terminal, check, validate, allocation } from './validation.ts'

interface DutyOptions {
  ledger: Ledger
  settings: Settings
  prices: Prices
  transport: typeof fetch
  sessions?: Sessions
  kernel: Kernel
  worker: typeof execute
  clock(): number
  routeFor: ResolveRoute
  generate: Generate
}

export function createDutyService({
  ledger, settings, prices, transport, sessions, kernel, worker, clock, routeFor, generate,
}: DutyOptions) {
  const { one, list, save, finish } = ledger
  function defaultPrice() {
    const found = settings.routes?.find(item => item.alias === settings.model)
    return found ? found.prices : prices
  }
  const pricesFor = (name: string) => (name === settings.model ? defaultPrice() : routeFor(settings, name).prices)
  const currentBinding = () =>
    digest(
      JSON.stringify([
        settings.model,
        settings.endpoint,
        ...(settings.protocol ? [settings.protocol] : []),
        defaultPrice(),
        ...(settings.models.length > 1 ? [settings.models, settings.extraRates] : []),
        // Bind queued calls and team checkpoints to the original provider, remote
        // model, price and credentials. Only this digest is persisted.
        ...(settings.routes?.length ? [settings.routes, settings.key] : []),
      ]),
    )

  function budgetIssue(space: string, r: Receipt) {
    for (const target of ['', r.target]) {
      const cap = ledger.limitFor(space, target) ?? (target ? null : defaultLimit)
      if (!cap) continue
      const issue = overLimit(target, r, cap, ledger.totals(space, target))
      if (issue) return issue
    }
  }
  function reserve(space: string, r: Receipt) {
    const issue = budgetIssue(space, r)
    if (!issue) r.reserved = true
    return issue
  }
  let closed = false
  const dispatch = openDispatch(
    ledger,
    phaseExecutor({
      ledger, sessions, kernel, worker, budgetIssue, currentBinding, pricesFor, generate, settings, transport,
    }),
    () => {
      console.error('后台读写失败，请检查磁盘后重启服务。')
      close()
    },
    sessions,
  )
  function queue(space: string, r: Receipt) {
    r.message = r.engine === 'model' ? reserve(space, r) : undefined
    r.status = r.message ? 'budget' : 'queued'
    save(space, r)
    dispatch.wake()
  }
  function enqueue(space: string, company: string, ticket: unknown, cycle?: Cycle) {
    validate(ticket, company, settings)
    const previous = ledger.grant(space, ticket.id)
    if (previous) {
      const existing: Receipt = JSON.parse(previous.receipt)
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
      const created = Date.now()
      const r: Receipt = {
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
        designer: ticket.kind === 'article' ? ticket.designer?.owner : undefined,
        name,
        engine,
        created,
        updated: created,
        status: 'queued',
        reserveUSD: engine === 'model' ? allocation(pricesFor(name), ticket, preference) : 0,
      }
      // No await between checking the remaining budget and committing the reservation.
      if (engine === 'model') r.message = reserve(space, r)
      r.status = r.message ? 'budget' : 'queued'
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
  function close() {
    if (closed) return
    closed = true
    clearInterval(timer)
    dispatch.close()
    schedule?.close()
    teams?.close()
    ledger.close()
  }
  function beginTurn({ client, company, root, target = root, owner, alias, call, bytes }: TurnCharge) {
    check(/^[a-f0-9]{48}$/.test(client) && [company, owner, root, target].every(validId))
    const space = workspaceKey(client, company)
    schedule.checkTurn(space, root, owner, target)
    const id = 'h' + digest(JSON.stringify([root, owner, call])).slice(0, 47)
    check(!one(space, id), '该轮模型请求已登记，请核对账单。')
    const price = pricesFor(alias)
    const now = Date.now()
    const r: Receipt = {
      id,
      owner,
      target,
      name: alias,
      kind: 'agent',
      harness: true,
      status: 'calling',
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
    return (usage: Usage | undefined, success: boolean) => {
      if (closed || r.status !== 'calling') return
      const row = one(space, id)
      check(row, '没有找到本次执行')
      const latest: Receipt = JSON.parse(row.receipt)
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
  let schedule: ReturnType<typeof openSchedule>
  let teams: ReturnType<typeof openTeams>
  let changes: Changes
  let timer: NodeJS.Timeout
  try {
    for (const row of ledger.pending()) {
      const r: Receipt = JSON.parse(row.receipt)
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
          const stored = one(row.space, r.id)
          check(stored?.ticket, '原始授权缺少执行员工，请重新提交。')
          const ticket: Ticket = JSON.parse(stored.ticket)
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
      repository: ledger.schedules(),
      routeFor,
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
      repository: ledger.teams(),
      generate,
      settings,
      currentBinding,
      budgetIssue,
      transport,
      pricesFor,
      cost,
      allocation,
      reserve,
      one,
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
  const commands = new DutyCommands({
    ledger, changes, get prices() { return defaultPrice() }, teams, schedule, dispatch, enqueue, queue,
  })
  return {
    commands,
    close,
    tick: schedule.tick,
    connectSchedule: schedule.connect,
    restrictSchedules: schedule.restrict,
    beginTurn,
    ...openWorkStatus(ledger, changes, digest),
  }
}
