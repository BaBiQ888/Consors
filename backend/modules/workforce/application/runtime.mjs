import { createHash } from 'node:crypto'
import { check } from './validation.mjs'

// A private digest survives ACK. Canonicalize object keys but preserve
// array order, notably delegation candidates and the order of steps.
function fingerprint(ticket) {
  const value = JSON.stringify(ticket, (key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map((k) => [k, item[k]]))
      : item,
  )
  return createHash('sha256').update(value).digest('hex')
}

export const bindTicket = (binding, ticket) => binding + ':' + fingerprint(ticket)
export const routeBinding = (binding) => binding?.split(':', 1)[0]

export function checkReplay(binding, ticket, previous) {
  // Legacy finished work and stop-before-submit tombstones have no input.
  // They remain terminal even when no comparison is possible.
  const expected = binding?.split(':')[1] ?? (previous && fingerprint(previous))
  if (expected) check(fingerprint(ticket) === expected, '同一编号的授权资料已更改，请核对原记录。')
}

// One model dispatch is identified by the work order and its individual
// receipt. Team retries after explicit reconciliation receive a new receipt.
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
}) {
  const action = {
    source: 'duty',
    space,
    owner: r.owner,
    id: r.teamRun ?? r.id,
    call: r.id,
    kind: 'model',
    revision: binding,
  }
  let issue, sessionPreference
  function observe() {
    signal.throwIfAborted()
    const row = read()
    const live = row && JSON.parse(row.receipt)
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
    if (authorized && approved && row.binding === binding) {
      sessionPreference = preference()
      issue = budgetIssue(space, r)
    }
    return { revision: row?.binding, authorized, approved, budget: !issue }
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
    begin(register) {
      let attempt
      try {
        attempt = kernel.begin(action, observe, register)
      } catch (e) {
        if (e.code === 'RUNTIME_DENIED' && issue) pause()
        throw e
      }
      function accept() {
        signal.throwIfAborted()
        const row = read()
        const live = row && JSON.parse(row.receipt)
        if (
          live?.status !== 'calling' ||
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
