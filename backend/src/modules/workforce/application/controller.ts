import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { check, validId } from './validation.ts'
import { workspaceKey } from '../../runtime/bindings.ts'
import type { DutyCommands } from './commands.ts'

const amount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1e12
const ids = (value: unknown): value is string[] => Array.isArray(value) && value.every(validId)

// Normalize incoming command fields before the service reads or mutates a
// ledger. A history request and a single receipt never replace company state.
export class DutyController {
  constructor(private readonly commands: Pick<DutyCommands, 'history' | 'execute'>) {}

  readonly request = (data: unknown) => {
    check(record(data))
    const { client, company, action, id, target, ticket, pending = [], ack = [] } = data
    check(typeof client === 'string' && /^[a-f0-9]{48}$/.test(client) && validId(company))
    const space = workspaceKey(client, company)
    // History is read-only and never participates in delivery or company sync.
    if (data.view === 'history') return this.commands.history(space, data)
    check(ids(pending) && ids(ack))
    // Interactive calls poll one receipt and never replace the company ledger.
    // Validate the target before processing a submit, cancellation or acknowledgement.
    const single = data.view === 'receipt'
    if (single)
      check(
        pending.length + ack.length === 1 &&
          (action === 'sync' ||
            (action === 'submit' && record(ticket) && pending[0] === ticket.id && pending.length === 1) ||
            (action === 'stop' && ack[0] === id && ack.length === 1)),
      )
    const sync = {
      space, company, single, pending, ack,
      since: typeof data.since === 'string' ? data.since : undefined,
      delta: data.delta === true,
    }
    switch (action) {
      case 'submit':
        return this.commands.execute({ action, ticket }, sync)
      case 'schedule':
        return this.commands.execute({ action, schedule: { ...data, client, company } }, sync)
      case 'team':
        return this.commands.execute({ action, team: data }, sync)
      case 'limit': {
        check(target === '' || validId(target))
        const { calls, usd } = data
        check(
          typeof calls === 'number' && Number.isInteger(calls) && calls >= 0 && calls <= 100000 &&
            (usd === null || amount(usd)),
          '请检查预算上限',
        )
        return this.commands.execute({ action, target, calls, usd }, sync)
      }
      case 'bill':
        check(validId(id))
        check(amount(data.usd), '请按实际账单填写金额')
        return this.commands.execute({ action, id, usd: data.usd }, sync)
      case 'resume':
      case 'stop':
        check(validId(id))
        return this.commands.execute({ action, id }, sync)
      default:
        check(action === 'sync')
        return this.commands.execute({ action }, sync)
    }
  }
}
