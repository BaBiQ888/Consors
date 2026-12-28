import { companyTools } from '../../../../../shared/contracts/company-assistant'
import { field, type Args } from '../companyTools'
import { inputFor, type BusinessContext, type BusinessModule } from './contracts'
import { projects } from './projects'
import { files } from './files'
import { browsing } from './browsing'
import { resources } from './resources'
import { organization } from './organization'
import { management } from './management'
import { workplace } from './workplace'
import { runtime } from './runtime'
import { analysis } from './analysis'
import { connections } from './connections'

// Keep existing native tools callable directly. Only the company operator has
// this registry. No name supplied by a model is used as a path or JS method.
const dedicated: Record<number, string[]> = {
  12: ['schedule_manage'], 13: ['team_plan','work_assign','organization_list','work_list'], 14: ['capability_list','capability_install','capability_set'],
  15: ['knowledge_list','knowledge_manage'], 16: ['meeting_manage','work_assign'],
  17: ['organization_list','department_create','employee_create','employee_update','employee_status','hiring_policy'],
  18: ['office_deliver','office_catalog'], 19: ['finance_entry','budget_manage','business_report'],
  26: ['work_list','work_follow'], 27: ['work_list'],
  33: ['employee_update'], 34: ['work_assign'], 35: ['schedule_manage','work_assign'],
  37: ['office_catalog','office_deliver','office_receipts'],
  39: ['work_assign','office_catalog'], 43: ['work_assign'], 45: ['office_catalog','work_assign'],
  49: ['office_catalog','work_assign'], 51: ['team_plan','work_assign'], 55: ['capability_set'],
  58: ['office_catalog','work_assign'], 63: ['project_manage'], 65: ['work_follow'],
  69: ['capability_list','capability_inspect','capability_set','work_assign','work_list'], 70: ['team_plan','work_assign','work_list'],
  71: ['work_assign','work_follow','work_list'], 72: ['work_list','work_intervene','work_follow'], 76: ['work_list','work_follow','work_intervene'],
}
const modules = new Map<string, BusinessModule>()
const entries: BusinessModule[] = [
  ...management, ...organization, ...resources, ...projects, ...workplace, ...files, ...browsing, ...runtime, ...analysis, ...connections,
  { id: 37, name: '应用交付', actions: {} },
]
for (const entry of entries.sort((a, b) => a.id - b.id)) {
  const id = String(entry.id)
  if (modules.has(id) || (!Object.keys(entry.actions).length && !dedicated[entry.id]?.length) ||
    dedicated[entry.id]?.some(name => !companyTools.some(t => t.name === name))) throw Error('业务目录重复或缺少执行器 · ' + id)
  modules.set(id, entry)
}

function find(id?: string | string[]) {
  const item = typeof id === 'string' && modules.get(id)
  if (!item) throw Error('请先用 business_catalog 核对业务编号。')
  return item
}
function summary(item: BusinessModule) {
  return { module: String(item.id), name: item.name, scope: item.scope, native: dedicated[item.id], actions: Object.keys(item.actions) }
}
export function businessDirectory(native?: string) {
  return entries.filter(item => Object.keys(item.actions).length &&
    (!native || dedicated[item.id]?.includes(native))).map(item => [
    String(item.id), [item.name, item.scope].filter(Boolean).join(' · '), Object.keys(item.actions).join(' '),
  ])
}
// Cross-module references only expand the public descriptions. Never select
// an operation, follow another hop, or grant a permission on the user's behalf.
export function relatedDirectory(source: string, directory = businessDirectory()) {
  const related = modules.get(source)?.related
  return directory.filter(([id]) => id === source || related?.includes(Number(id)))
}
export function businessCatalog(id?: string | string[]) {
  if (id === undefined) return entries.map(summary)
  const entry = find(id)
  return { ...summary(entry), actions: Object.entries(entry.actions).map(([action, { description, required, optional }]) =>
    ({ action, description, required, optional })) }
}

// Re-expose only the public declaration on rejection. A failed attempt
// never supplies a replacement value or changes the employee's permissions.
export function businessFields(args: Args) {
  if (typeof args.module !== 'string' || typeof args.action !== 'string') return
  const entry = modules.get(args.module)
  if (!entry || !Object.hasOwn(entry.actions, args.action)) return
  const { description, required, optional } = entry.actions[args.action]
  return { description, required, optional }
}

// An unknown action never reaches an executor. Keep its error until a
// registered action of this module succeeds. Real failures keep their own key.
export function unknownActionKey(args: Args) {
  if (typeof args.module !== 'string' || !modules.has(args.module)) return
  return 'unknown-action/' + args.module
}

export async function runBusiness(ctx: BusinessContext, args: Args) {
  const item = find(args.module)
  const name = field(args, 'action')
  if (!name || !Object.hasOwn(item.actions, name)) throw Error(
    item.name + ' 可用操作为 ' + (Object.keys(item.actions).join('、') || '无') + '。请查询目录核对字段。native 中的工具要直接调用。',
  )
  if (args.input !== undefined && typeof args.input !== 'string') throw Error('请提供 JSON 对象字符串。')
  const spec = item.actions[name]
  ctx.signal.throwIfAborted()
  const result = await spec.run(ctx, inputFor(spec, args.input))
  ctx.signal.throwIfAborted()
  if (result.execute && !result.preview?.length) throw Error('缺少操作预览。')
  return result
}
