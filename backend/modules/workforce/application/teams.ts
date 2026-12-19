// Durable team coordinator. The browser sends one authorized snapshot. The
// planner, draft, tool follow-up and review slots have stable names independent
// of completion order. Replay uses the committed responses, not another call.
import { createHash, randomBytes } from 'node:crypto'
import { chosenModel } from '../../../application/generation-policy.ts'
import * as runner from '../../../generated/worker.mjs'
import type { TeamTicket, TeamDelivery, TeamStatus } from '../../../generated/worker.mjs'
import type { Team, TeamGrant, TeamRow } from '../contracts.ts'
import type { Receipt } from '../domain/receipt.ts'
import type { Prices, cost } from '../domain/budget.ts'
import type { Generate, Settings, Kernel, Ledger, TeamRepository, BudgetCheck, Sessions } from '../ports.ts'
import { check, type allocation } from './validation.ts'
import { modelFailure } from './failure.ts'
import { openPool } from './dispatch.ts'
import { preferenceOf, preferenceDigest, verifyPreference } from './session-grant.ts'
import { bindTicket, checkReplay, modelGate, routeBinding } from './runtime.ts'

const uid = () => randomBytes(16).toString('hex')
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Legacy rows contain the validated ticket directly, with no preference grant.
function unpack(input: string): TeamGrant {
  const value: TeamTicket | TeamGrant = JSON.parse(input)
  return 'order' in value ? { ticket: value } : value
}

interface TeamOptions {
  sessions?: Sessions
  kernel: Kernel
  repository: TeamRepository
  settings: Settings
  currentBinding(): string
  budgetIssue: BudgetCheck
  generate: Generate
  transport: typeof fetch
  pricesFor(name: string): Prices
  cost: typeof cost
  allocation: typeof allocation
  reserve: BudgetCheck
  one: Ledger['one']
  fatal(): void
}
export interface TeamCommand {
  operation?: unknown
  ticket?: unknown
  id?: unknown
  confirmation?: unknown
}
function validateTeam(ticket: unknown, company: string): asserts ticket is TeamTicket {
  runner.prepareTeam(ticket, company)
}

export function openTeams({
  sessions,
  kernel,
  repository,
  settings,
  currentBinding,
  budgetIssue,
  generate,
  transport,
  pricesFor,
  cost,
  allocation,
  reserve,
  one,
  fatal,
}: TeamOptions) {
  const {
    summaries, delivered, next, atomic, persist, saveCall, active, getTeam,
    existingGrant, batch, insert, finish, receive, stop, has,
  } = repository
  function restore(row?: TeamRow): Team | undefined {
    if (!row) return
    return {
      id: row.id,
      space: row.space,
      binding: row.binding,
      summary: JSON.parse(row.summary),
      slots: JSON.parse(row.slots),
      ...unpack(row.input),
    }
  }
  const pool = openPool<Team>(
    (active) => restore(next(active.map(({ space, id }) => space + ':' + id))),
    executeTeam,
    fatal,
  )
  function receipt(space: string, id: string): Receipt {
    const row = one(space, id)
    check(row, '协作步骤回执不存在，请核对原记录。')
    return JSON.parse(row.receipt)
  }
  function terminal(team: Team, status: TeamDelivery['run']['status'], message: string, delivery?: TeamDelivery) {
    const { space, summary: s, ticket, slots } = team
    pool.cancel(space, s.id)
    const result = delivery || {
      company: ticket.company,
      run: {
        id: s.id,
        goal: s.goal,
        lead: s.lead,
        source: s.source,
        size: s.size,
        created: s.created,
        ended: Math.max(Date.now(), s.created),
        calls: s.calls,
        steps: s.steps,
        status,
        engine: s.engine,
        message,
      },
    }
    result.run.calls = s.calls
    atomic(() => {
      for (const slot of Object.values(slots)) {
        const r = receipt(space, slot.id)
        if (['budget', 'calling', 'queued'].includes(r.status)) {
          r.reserved = false
          r.status = r.called ? 'uncertain' : 'cancelled'
          r.message = r.called ? '执行已停止，已发出的请求需核对账单。' : '协作已停止，未发送此项。'
          saveCall(space, r)
        }
      }
      // Erase the grant, raw source, role prompts and intermediate model
      // responses. Only the domain result survives until the browser ACK.
      finish(space, s.id, result)
    })
  }

  function pause(team: Team) {
    const s = team.summary
    // A queued decision holds budget but has not contacted the provider.
    const outstanding = Object.values(team.slots).filter(
      (x) => x.body === undefined && receipt(team.space, x.id).status !== 'queued',
    )
    if (!outstanding.length) return false
    const uncertain = outstanding.some((x) => receipt(team.space, x.id).status !== 'budget')
    s.status = uncertain ? 'interrupted' : 'budget'
    s.phase = uncertain ? '请求中断，待核对' : '等待额度'
    s.message = uncertain
      ? '失败或中断的请求可能已计费。请先核对账单，确认后才会重新请求未完成的步骤。'
      : '请在秘书简报调整预算，再继续本次授权。已完成的步骤不会重复请求。'
    s.confirmation = uid()
    persist(team)
    return true
  }

  async function ask(
    team: Team, owner: string, prompt: string, source: string, signal: AbortSignal,
    kind: 'private', target: string, slot: string,
  ) {
    signal.throwIfAborted()
    const { ticket, summary: s, slots, space } = team
    const person = ticket.profiles.find((p) => p.id === owner)
    check(person && kind === 'private' && target === s.id, '协作范围已更改。')
    const { profile, role } = person
    const name = chosenModel(settings, profile, kind)
    const fingerprint = hash([owner, name, role, prompt, source])
    const saved = slots[slot]
    if (saved) {
      check(saved.fingerprint === fingerprint, '工作步骤与检查点不匹配，请重新授权。')
      if (saved.body !== undefined) return saved.body
    }
    check(s.calls < 15, '本次协作已到 15 次请求上限。')
    function approvedPreference() {
      const preference = preferenceOf(sessions, space, owner)
      try {
        verifyPreference(team.preferences?.[owner], preference)
      } catch (error) {
        terminal(team, 'failed', error instanceof Error ? error.message : '协作授权无效。')
        throw error
      }
      return preference
    }
    const preference = approvedPreference()
    const previous = saved && receipt(space, saved.id)
    check(previous?.status !== 'done', '已完成的协作步骤缺少检查点，请核对原记录。')
    const now = Date.now()
    const r: Receipt =
      previous?.status === 'budget' || previous?.status === 'queued'
        ? previous
        : {
            id: uid(),
            kind,
            owner,
            target,
            name,
            engine: 'model',
            created: now,
            updated: now,
            status: 'queued',
            teamRun: s.id,
            reserveUSD: allocation(
              pricesFor(name),
              {
                profile,
                role,
                prompt,
                source: { text: source },
                kind,
              },
              preference,
            ),
          }
    const checkpoint: Team['slots'][string] = slots[slot] = { id: r.id, fingerprint }
    // Reserve before queueing. A cached or budget-blocked step consumes no
    // employee turn. A queued grant survives restart without reserving twice.
    if (!r.reserved) {
      r.message = reserve(space, r)
      r.status = r.message ? 'budget' : 'queued'
      atomic(() => {
        saveCall(space, r)
        persist(team)
      })
      if (r.message) throw Error(r.message)
    }
    const gate = modelGate({
      kernel,
      space,
      r,
      binding: team.binding,
      currentBinding,
      read: () => active(s.id, space, r.id),
      preference: approvedPreference,
      budgetIssue,
      save: saveCall,
      signal,
    })
    return kernel.turn(
      { source: 'duty', space, owner, kind: 'team', id: r.id, signal },
      async (context) => {
        signal.throwIfAborted()
        check(s.calls < 15, '本次协作已到 15 次请求上限。')
        if (context) {
          r.sessionId = context.id
          r.sessionTurn = context.turns
        }
        const { accept, sessionPreference } = gate.begin(() => {
          r.reserved = false
          r.status = 'calling'
          r.called = Date.now()
          r.started = r.called
          s.calls++
          atomic(() => {
            saveCall(space, r)
            persist(team)
          })
        })
        let response: Awaited<ReturnType<Generate>>
        try {
          response = await generate(
            settings,
            { role, prompt, source, profile, sessionPreference },
            signal,
            transport,
          )
        } catch (error) {
          accept()
          const e = modelFailure(error)
          r.usage = e.usage
          r.estimate = cost(pricesFor(name), e.usage)
          r.status = e.uncertain ? 'uncertain' : 'failed'
          r.message = String(e.message || '模型请求未完成').slice(0, 420)
          saveCall(space, r)
          throw error
        }
        accept()
        r.usage = response.usage
        r.estimate = cost(pricesFor(name), r.usage)
        r.status = 'done'
        checkpoint.body = response.body
        s.cached++
        atomic(() => {
          saveCall(space, r)
          persist(team)
        })
        return response.body
      },
      gate.guard,
    )
  }
  async function executeTeam(team: Team, signal: AbortSignal) {
    const { ticket, summary: s } = team
    try {
      checkReplay(team.binding, ticket)
    } catch (error) {
      return terminal(team, 'failed', error instanceof Error ? error.message : '协作授权无效。')
    }
    const out = await runner
      .runTeam(
        ticket,
        s.created,
        signal,
        (...args) => ask(team, ...args),
        (steps, phase) => {
          signal.throwIfAborted()
          s.steps = steps
          s.phase = phase
          persist(team)
        },
      )
      .catch((error: unknown) => {
        if (!signal.aborted) throw error
      })
    if (signal.aborted || !out) return
    if (out.run.status === 'failed' && s.calls < 15 && pause(team)) return
    terminal(team, out.run.status, out.run.message, out)
  }
  function admit(space: string, company: string, ticket: unknown) {
    try {
      validateTeam(ticket, company)
      if (ticket.order.engine === 'model') {
        for (const p of ticket.profiles) chosenModel(settings, p.profile, 'private')
      }
    } catch (e) {
      check(false, e instanceof Error && !(e instanceof TypeError) ? e.message : '请核对后台协作授权。')
    }
    const { id, order, profiles } = ticket
    const existing = existingGrant(space, id)
    if (existing) {
      checkReplay(existing.binding, ticket, existing.input && unpack(existing.input).ticket)
      return
    }
    // The compatibility API acknowledges both deliveries with a single id.
    check(!one(space, id), '该编号已登记值班任务。')
    const members = profiles.map((p) => p.id)
    for (const row of summaries(space)) {
      check(
        !row.members.some((id) => members.includes(id)),
        '选中成员正在参与后台协作。',
      )
    }
    const summary: TeamStatus = {
      id,
      goal: order.goal,
      lead: order.lead,
      source: order.source.name,
      size: order.source.text.length,
      engine: order.engine,
      created: Date.now(),
      members,
      steps: [],
      calls: 0,
      cached: 0,
      status: 'running',
      phase: '准备分工',
    }
    const preferences =
      order.engine === 'model'
        ? Object.fromEntries(
            members.map((owner) => [owner, preferenceDigest(preferenceOf(sessions, space, owner))]),
          )
        : undefined
    const input = { ticket, preferences }
    insert(space, id, input, summary, bindTicket(currentBinding(), ticket))
    pool.wake()
  }
  function command(space: string, company: string, data: TeamCommand) {
    if (data.operation === 'create') return admit(space, company, data.ticket)
    check(typeof data.id === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(data.id))
    const team = restore(getTeam(space, data.id))
    if (data.operation === 'stop') {
      if (team) terminal(team, 'stopped', '已停止本次后台协作。已发出的模型请求可能计费。')
      else stop(space, data.id)
      return
    }
    check(team && data.operation === 'resume', '协作已结束，请同步查看。')
    const s = team.summary
    check(
      s.status === 'budget' || (s.status === 'interrupted' && data.confirmation === s.confirmation),
      '请核对中断记录后重新确认。',
    )
    s.status = 'running'
    s.phase = s.cached ? '从已完成步骤继续' : '准备分工'
    delete s.message
    delete s.confirmation
    persist(team)
    pool.wake()
  }

  // Restart from a bounded page of identifiers. Paused teams retain only
  // their database records, including drafts and grants required for replay.
  let cursor = 0
  for (;;) {
    const rows = batch(cursor)
    if (!rows.length) break
    for (const { space, id } of rows) {
      const row = getTeam(space, id)
      const team = restore(row)
      check(team, '团队检查点已失效。')
      if (team.summary.engine === 'model' && routeBinding(team.binding) !== currentBinding()) {
        terminal(team, 'failed', '模型、接口或单价已更改，请重新授权。')
        continue
      }
      for (const slot of Object.values(team.slots)) {
        const r = receipt(space, slot.id)
        const recovery = kernel.recover({
          sent: !!r.called || r.status === 'calling',
          settled: !['budget', 'queued', 'calling'].includes(r.status),
          approved: r.reserved === true,
        })
        if (recovery === 'reconcile') {
          r.status = 'uncertain'
          r.message = '服务中断，未自动重发。请核对账单后在团队协作中决定是否重试。'
          saveCall(space, r)
        } else if (recovery === 'block' && r.status === 'queued') {
          r.status = 'budget'
          r.message = '预留额度失效，请核对预算后继续。'
          saveCall(space, r)
        }
      }
      pause(team)
    }
    cursor = rows.at(-1)!.rowid
  }
  pool.wake()
  return {
    command,
    has,
    snapshot(space: string, ack: readonly string[]) {
      for (const id of ack) receive(space, id)
      const teams = Array.from(summaries(space))
      const teamDeliveries = delivered(space)
      return {
        ...(teams.length ? { teams } : {}),
        ...(teamDeliveries.length ? { teamDeliveries } : {}),
      }
    },
    close: pool.close,
  }
}
