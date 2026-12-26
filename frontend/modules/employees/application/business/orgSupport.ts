import type { ManagementPorts } from '../companyAssistant'
import type { Prepared } from '../companyOrders'
import type { Effect } from '../../../../../shared/application/autonomy'
import type { Company, Save } from '../../../../../shared/domain/office/model'
import { attachCompanies } from '../../../organization/application/expansion'

export function pick<T extends string>(choices: readonly T[], value: string): T {
  const choice = choices.find(item => item === value)
  if (!choice) throw Error('可选值为 ' + choices.join('、'))
  return choice
}

export function key<T extends object>(choices: T, value: string): Extract<keyof T, string> {
  for (const id in choices) if (id === value && Object.hasOwn(choices, id)) return id
  throw Error('可选值为 ' + Object.keys(choices).join('、'))
}

export function currentWorkspace(ports: ManagementPorts, id: string) {
  const workspace = ports.workspace
  if (!workspace || !ports.current() || workspace.current().active !== id)
    throw Error('当前公司已变化或没有工作区写入权。')
  return workspace
}

export function appendCompany(ports: ManagementPorts, id: string, company: Company) {
  const workspace = currentWorkspace(ports, id)
  const next: Save = attachCompanies(workspace.current(), [company])
  workspace.save(next)
  if (!workspace.current().companies.some(c => c.id === company.id))
    throw Error('新公司保存未确认，请先核对本机存档。')
}

// effect is fixed by the caller in code. Leaving it out means the owner is asked.
export function approval(preview: string[], execute: (signal: AbortSignal) => Promise<string>, effect?: Effect): Prepared {
  let used = false
  return { preview, observation: { staged: true }, effect, execute: async signal => {
    signal.throwIfAborted()
    if (used) throw Error('已处理本次确认，请核对原回执。')
    used = true
    return execute(AbortSignal.any([signal, AbortSignal.timeout(15000)]))
  } }
}
