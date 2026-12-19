import { record, type RuntimeAction } from '../../../../../shared/contracts/agent-runtime.ts'
import type { Kernel, BudgetCheck } from '../ports.ts'
import type { Receipt } from '../domain/receipt.ts'
import type { ActiveRow } from '../contracts.ts'
import { createHash } from 'node:crypto'
import { check } from './validation.ts'

export const digest = (s: string) => createHash('sha256').update(s).digest('hex')

// A private digest survives ACK. Canonicalize object keys but preserve
// array order, notably delegation candidates and the order of steps.
function fingerprint(ticket: unknown) {
  const value = JSON.stringify(ticket, (_key, item: unknown) =>
    record(item)
      ? Object.fromEntries(Object.keys(item).sort().map((k) => [k, item[k]]))
      : item,
  )
  return createHash('sha256').update(value).digest('hex')
}

export const bindTicket = (binding: string, ticket: unknown) => binding + ':' + fingerprint(ticket)
export const routeBinding = (binding: string | null | undefined) => binding?.split(':', 1)[0]

export function checkReplay(binding: string | null, ticket: unknown, previous?: unknown) {
  // Legacy finished work and stop-before-submit tombstones have no input.
  // They remain terminal even when no comparison is possible.
  const expected = binding?.split(':')[1] ?? (previous && fingerprint(previous))
  if (expected) check(fingerprint(ticket) === expected, '同一编号的授权资料已更改，请核对原记录。')
}

// One model dispatch is identified by the work order and its individual
// receipt. Team retries after explicit reconciliation receive a new receipt.
interface ModelGate {
  kernel: Kernel
  space: string
  r: Receipt
  binding: string
  currentBinding(): string
  read(): ActiveRow | undefined
  preference(): string
  budgetIssue: BudgetCheck
  save(space: string, r: Receipt): void
  signal: AbortSignal
}
export function modelGate({
  kernel,
  space,
  r,
  binding,
  currentBinding,
  read,
  preference,
  budgetIssue,
  save,
  signal,
}: ModelGate) {
  const action: RuntimeAction = {
    source: 'duty',
    space,
    owner: r.owner,
    id: r.teamRun ?? r.id,
    call: r.id,
    kind: 'model',
    revision: binding,
  }
  let issue: string | undefined
  let sessionPreference = ''
  function observe() {
    signal.throwIfAborted()
    const row = read()
    const live: Receipt | undefined = row && JSON.parse(row.receipt)
    const authorized =
      live?.id === r.id &&
      live.owner === r.owner &&
      live.name === r.name &&
      live.engine === 'model' &&
      live.target === r.target &&
      live.teamRun === r.teamRun &&
      live.status === (r.teamRun ? 'queued' : 'running') &&
      live.reserved === true &&
      !live.called &&
      live.reserveUSD === r.reserveUSD
    const approved = routeBinding(row?.binding) === currentBinding()
    issue = undefined
    if (authorized && approved && row?.binding === binding) {
      sessionPreference = preference()
      issue = budgetIssue(space, r)
    }
    return { revision: row?.binding ?? '', authorized, approved, budget: !issue }
  }
  function pause() {
    // The budget projection already contains this reservation. Release it
    // before waiting for explicit resumption if a cap has since decreased.
    Object.assign(r, { status: 'budget', reserved: false, message: issue })
    save(space, r)
    throw Error(issue)
  }
  return {
    guard() {
      const state = observe()
      check(
        state.authorized && state.approved && state.revision === binding,
        '模型授权无效，请重新提交。',
      )
      if (!state.budget) pause()
    },
    begin(register: () => void) {
      let attempt: ReturnType<Kernel['begin']>
      try {
        attempt = kernel.begin(action, observe, register)
      } catch (e) {
        if (record(e) && e.code === 'RUNTIME_DENIED' && issue) pause()
        throw e
      }
      function accept() {
        signal.throwIfAborted()
        const row = read()
        const live: Receipt | undefined = row && JSON.parse(row.receipt)
        if (
          !row || live?.status !== 'calling' ||
          live.called !== r.called ||
          !attempt.accept({
            source: 'duty',
            space,
            owner: live.owner,
            id: live.teamRun ?? live.id,
            call: live.id,
            revision: row.binding,
          })
        ) {
          throw Object.assign(Error('请求已失效，请核对账单。'), { uncertain: true })
        }
      }
      return { accept, sessionPreference }
    },
  }
}
