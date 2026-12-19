import { defaultLimit, type Prices } from '../domain/budget.ts'
import type { Receipt, Cancellation } from '../domain/receipt.ts'
import type { DeliveredReceipt } from '../contracts.ts'
import type { Ledger, Changes } from '../ports.ts'
import { check, terminal } from './validation.ts'
import { openHistory } from './history.ts'
import type { openTeams, TeamCommand } from './teams.ts'
import type { openDispatch } from './dispatch.ts'
import type { openSchedule } from './schedule.ts'

import { digest } from './runtime.ts'
import type { ScheduleCommand } from './schedule-ports.ts'

interface CommandOptions {
  ledger: Ledger
  changes: Changes
  prices: Prices
  teams: Pick<ReturnType<typeof openTeams>, 'command' | 'snapshot'>
  schedule: Pick<ReturnType<typeof openSchedule>, 'command' | 'snapshot'>
  dispatch: Pick<ReturnType<typeof openDispatch>, 'cancel'>
  enqueue(space: string, company: string, ticket: unknown): void
  queue(space: string, r: Receipt): void
}

type Action =
  | { action: 'sync' }
  | { action: 'limit'; target: string; calls: number; usd: number | null }
  | { action: 'bill'; id: string; usd: number }
  | { action: 'resume' | 'stop'; id: string }
  | { action: 'submit'; ticket: unknown }
  | { action: 'schedule'; schedule: ScheduleCommand }
  | { action: 'team'; team: TeamCommand }

interface Sync {
  space: string
  company: string
  single: boolean
  pending: string[]
  ack: string[]
  since?: string
  delta: boolean
}

const incremental = new Set(['sync', 'limit', 'bill', 'resume', 'stop', 'submit', 'schedule'])

export class DutyCommands {
  readonly history: ReturnType<typeof openHistory>

  constructor(private readonly options: CommandOptions) {
    this.history = openHistory(options.ledger)
  }

  execute(data: Action, { space, company, single, pending, ack, since, delta }: Sync) {
    const { ledger, teams, schedule, changes, prices, enqueue, queue, dispatch } = this.options
    const { one, list, limits, finish } = ledger
    const { action } = data
    // A version is only valid for this connection, workspace and delivery filter.
    const conditional = typeof since === 'string'
    const version = (n: number) => n + '.' + digest(JSON.stringify([changes.generation, n, space, pending]))
    let after: number | undefined
    if (!single && incremental.has(action) && !ack.length && conditional && since) {
      const previous = Number(since.split('.', 1)[0])
      if (Number.isSafeInteger(previous) && previous >= 0 && since === version(previous)) {
        // A matching version may skip a read, never an authorized command.
        if (action === 'sync' && previous === changes.revision(space))
          return { unchanged: true, version: since }
        if (delta) after = previous
      }
    }
    if (action === 'submit') enqueue(space, company, data.ticket)
    else if (action === 'schedule') schedule.command(space, company, data.schedule)
    else if (action === 'team') teams.command(space, company, data.team)
    else if (action === 'limit') ledger.limit(space, data.target, data.calls, data.usd)
    else if (action !== 'sync') {
      const { id } = data
      const row = one(space, id)
      if (!row && action === 'stop') {
        // Even if stop races ahead of submit, this id cannot be admitted later.
        const tombstone: Cancellation = { id, status: 'cancelled', updated: Date.now() }
        ledger.record(space, tombstone)
      } else {
        check(row, '没有找到本次执行')
        const r: Receipt = JSON.parse(row.receipt)
        if (action === 'stop' && r.harness) check(false, '请到员工后台停止整个自主任务。')
        if (action === 'resume' && r.status === 'budget') {
          if (r.teamRun) teams.command(space, company, { operation: 'resume', id: r.teamRun })
          else queue(space, r)
        }
        if (action === 'bill') {
          check(
            terminal.has(r.status) && r.called,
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
    }
    for (const id of ack) ledger.acknowledge(space, id)
    if (single) {
      const row = pending.length ? ledger.receipt(space, pending[0]!) : undefined
      if (!row) return { jobs: [] }
      const job: DeliveredReceipt = JSON.parse(row.receipt)
      if (terminal.has(job.status)) {
        job.result = row.result ? JSON.parse(row.result) : undefined
        job.written = row.checkpoint ? JSON.parse(row.checkpoint) : undefined
      }
      return { jobs: [job] }
    }
    const team = teams.snapshot(space, ack)
    const requested = new Set<string>(pending)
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
      check(row, '没有找到本次执行')
      r.result = row.result ? JSON.parse(row.result) : undefined
      r.written = row.checkpoint ? JSON.parse(row.checkpoint) : undefined
    }
    return {
      jobs,
      limits: { '': defaultLimit, ...limits(space) },
      totals: ledger.totals(space),
      prices,
      schedules: schedule.snapshot(space),
      ...team,
      ...(conditional ? { version: version(current) } : {}),
      ...(patch ? { deltaFrom: since } : {}),
    }
  }
}
