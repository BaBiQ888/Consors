import { load } from './load.mjs'
const { makeCompany } = await load('shared/domain/office/model.ts')
const { parseCompanyCall } = await load('shared/contracts/company-assistant.ts')
const { stageTool } = await load('frontend/modules/employees/application/companyTools.ts')
export function management(initial = makeCompany('测试公司', false), plugins = null) {
  let draft = { company: initial, changes: [], shelf: plugins }
  function tool(name, args = {}) {
    const next = stageTool(draft, parseCompanyCall({ name, arguments: args }), ['test'])
    draft = next.draft
    return next.observation
  }
  return {
    tool, read: () => draft.company, plugins: () => draft.shelf,
    hire: (name, role = '质检员', args = {}) => tool('employee_create', { name, role, ...args }),
    set: (selector, ids, action = 'enable') => tool('capability_set', { ...selector, ids, action }),
  }
}
