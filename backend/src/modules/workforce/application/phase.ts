import type { Turn } from '../../../../../shared/contracts/agent-runtime.ts'
import type { EmployeeSession } from '../../employees/domain/session.ts'
import { participants, type execute, type Output, type Delivery, type Ticket } from '../../../generated/worker.js'
import type { AuthorizedTicket, PendingRow } from '../contracts.ts'
import type { Receipt } from '../domain/receipt.ts'
import { cost, type Prices } from '../domain/budget.ts'
import type { Kernel, Sessions, BudgetCheck, Generate, Settings, Ledger } from '../ports.ts'
import { preferenceOf, verifyPreference } from './session-grant.ts'
import { checkReplay, modelGate } from './runtime.ts'
import { check } from './validation.ts'
import { modelFailure } from './failure.ts'

interface PhaseOptions {
  ledger: Pick<Ledger, 'active' | 'save' | 'finish' | 'checkpoint'>
  sessions?: Sessions
  kernel: Kernel
  settings: Settings
  budgetIssue: BudgetCheck
  currentBinding(): string
  pricesFor(alias: string): Prices
  generate: Generate
  transport: typeof fetch
  worker: typeof execute
}

export const publicTicket = (ticket: Ticket) => ({
  ...ticket,
  sessionPreference: undefined,
  preferenceDigest: undefined,
})

export function phaseExecutor({
  ledger, sessions, kernel, worker, budgetIssue, currentBinding, pricesFor, generate, settings, transport,
}: PhaseOptions) {
  const { save, finish } = ledger
  // execute() supports resuming from a written checkpoint. End the author's
  // synchronous checkpoint callback here, before it can enter the cover step.
  const handoff = Symbol('article handoff')
  return async function executePhase(row: PendingRow, r: Receipt, owner: string, signal: AbortSignal) {
    const { space } = row
    const j: AuthorizedTicket = JSON.parse(row.ticket)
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
    const read = () => ledger.active(space, r.id)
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
      if (gate && !r.called) return gate.guard()
      const current = read()
      const live: Receipt | undefined = current && JSON.parse(current.receipt)
      // Delegation executes local specialist steps after the lead's one call.
      // An article checkpoint is independent of the route used by the author.
      check(
        current &&
          current.binding === row.binding &&
          live?.status === (cover ? 'designing' : r.called ? 'calling' : 'running') &&
          (cover ? live.designer : live.owner) === owner,
        '本次执行已变更或停止。',
      )
    }
    let failure: ReturnType<typeof modelFailure> | undefined
    function recordStart(context?: EmployeeSession) {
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
    async function step(member: string, type: Ticket['kind'], run: () => Promise<Output>) {
      if (type !== kind || !r.team?.includes(member) || (!started && member !== owner))
        throw Error('分工执行员工与本次授权不一致。')
      const request: Turn = { source: 'duty', space, owner: member, kind, id: r.id, signal: attempt }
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
    async function work(context?: EmployeeSession): Promise<Delivery | typeof handoff> {
      if (!phased) recordStart(context)
      try {
        return await worker(j, attempt, {
          turn: phased ? step : undefined,
          written: row.checkpoint ? JSON.parse(row.checkpoint) : undefined,
          checkpoint(written) {
            signal.throwIfAborted()
            r.status = 'designing'
            r.updated = written.at
            ledger.checkpoint(space, r, written)
            throw handoff
          },
          async generate(data) {
            signal.throwIfAborted()
            if (!gate || !r.reserved || r.called)
              throw Error('模型授权无效，请重新提交。')
            const quoted = pricesFor(j.name)
            const { accept, sessionPreference } = gate.begin(() => {
              Object.assign(r, { status: 'calling', reserved: false, called: Date.now() })
              // Commit the irreversible boundary before opening the connection.
              save(space, r)
            })
            let out: Awaited<ReturnType<Generate>>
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
              failure = modelFailure(e)
              r.usage = failure.usage
              r.estimate = cost(quoted, failure.usage)
              throw e
            } finally {
              accept()
            }
            r.usage = out.usage
            r.estimate = cost(quoted, r.usage)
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
        (cover ? j.kind === 'article' && j.designer?.owner : j.scope?.owner) === owner,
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
    } catch (error) {
      const e = modelFailure(error)
      if (!signal.aborted && r.status !== 'budget')
        finish(
          space,
          r,
          failure?.uncertain || e.uncertain ? 'uncertain' : 'failed',
          String(failure?.message || e.message || '执行中断').slice(0, 420),
        )
    }
  }
}
