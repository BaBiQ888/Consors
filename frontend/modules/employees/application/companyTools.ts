import { sandboxConnector } from '../../../../shared/contracts/sandbox'
import { parseCompanyCall } from '../../../../shared/contracts/company-assistant'
import { access, abilities, chatSwitch, profileOf, validAgent, type Profile } from '../../../../shared/domain/employees/agent'
import { autonomousSwitch } from '../../../../shared/contracts/work-order'
import { busy } from '../../../../shared/domain/employees/models'
import { type Company, type Staff } from '../../../../shared/domain/office/model'
import { depart, freeSeats, reactivate, recruit, transfer } from '../../../../shared/domain/office/talent'
import { log } from '../../../../shared/domain/office/journal'
import { addDepartment } from '../../../../shared/domain/office/departments'
import { type Definition, allowsTextTool, install, setGrant, staffTextCatalog } from '../../../../shared/domain/tools/skills'
import { openPluginCenter, type PluginCenter } from '../../tools/application/plugins'
import type { Effect } from '../../../../shared/application/autonomy'

// effect is fixed by the operation that staged the row. Missing means ask.
export type Change = { text: string; effect?: Effect; preview?: string }
export type Assignment = {
  owner: string; goal: string; members?: string[]; memory?: string[]; sandbox?: string[]
  project?: string; meeting?: string; topic?: string; material?: string; limit?: number
  memories?: {owner: string; session: string; revision: string}[]
  extensions?: { owner:string; id:string }[]
  explicitOnly?: boolean
  experience?: { owner:string; session:string; id:string }[]
  requestedExperience?: { owner:string; id:string }[]
  mandate?: string; expires?: number
  follow?: { id: string; feedback?: string; version?: string; origin: import('../../../../shared/contracts/handoff').WorkOrigin }
}
export type CompanyDraft = {
  company: Company
  shelf: string | null
  changes: Change[]
  assignment?: Assignment
}
export type Args = ReturnType<typeof parseCompanyCall>['args']
export function field(args: Args, key: string) {
  const value = args[key]
  return typeof value === 'string' ? value : undefined
}
export function expiresAt(raw: string | string[] | undefined) {
  if (raw === undefined) return
  const iso = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/
  if (typeof raw !== 'string' || !iso.test(raw) || !(Date.parse(raw) > Date.now()) ||
      new Date(raw.slice(0, 10)).toISOString().slice(0, 10) !== raw.slice(0, 10))
    throw Error('期限必须是含时区的未来日期和时间。')
  return Date.parse(raw)
}

export function byName(c: Company, name?: string) {
  const people = c.staff.filter(p => p.name === name)
  if (people.length !== 1) throw Error('在岗员工姓名不存在或不唯一，请先核对名单。')
  return people[0]
}
export function capabilityId(item: Definition) {
  return item.type === 'mcp' ? 'mcp:' + item.connector + '/' + item.tool : item.type + ':' + item.id
}
function principal(s: Staff) {
  return s.pluginIdentity ?? s.id
}
function shelf(d: CompanyDraft) {
  return openPluginCenter(d.company.id, {
    getItem: () => d.shelf,
    setItem: (_, next) => { d.shelf = next },
  })
}
const basic = { ...access, chat: '模型聊天', autonomous: '自主接单' }
const activeModel = (p: Profile) => p.model === null ? '@local' : p.model || '@default'
export function directory(d: CompanyDraft) {
  const c = d.company
  const installed = c.m14?.installed ?? []
  return [
    ...Object.entries(basic).map(([id, name]) => ({ id, name, kind: 'basic' })),
    ...staffTextCatalog.map(item => ({
      id: 'local:' + item.id, name: item.name, kind: 'local',
      installed: installed.some(g => g.item.id === item.id && g.item.type === 'local'),
      depends: item.id === 'actions' ? ['build_brief'] : [],
    })),
    ...installed.flatMap(({ item, issuer }) =>
      item.type === 'skill' || (item.type === 'mcp' && item.connector !== sandboxConnector)
      ? [{ id: capabilityId(item), name: item.name, kind: item.type, requiresNewGrant: issuer !== c.id, approval: item.type === 'mcp' }]
      : []),
    ...shelf(d).entries.filter(e => e.plugin.permissions.includes('result.transfer')).map(e => ({
      id: 'plugin:' + e.plugin.id, name: e.plugin.name, kind: 'plugin',
      version: e.plugin.version, status: e.blocked ? 'blocked' : e.status,
      depends: e.plugin.api === 2 ? e.plugin.dependencies.map(x => 'plugin:' + x.id) : [],
    })),
  ]
}

export function inspect(d: CompanyDraft, s: Staff, models: readonly string[]) {
  const profile = profileOf(s)
  const owner = principal(s)
  const center = shelf(d)
  const permitted = center.availableFor(owner, !s.pluginIdentity)
  const standing = center.automaticFor(owner)
  const extensions = [
    ...(d.company.m14?.installed ?? []).flatMap(g => {
      const kind = g.item.type
      if (g.issuer !== d.company.id || !g.owners.includes(s.id) ||
          (g.item.type === 'mcp' && g.item.connector === sandboxConnector) ||
          !['local', 'skill', 'mcp'].includes(kind)) return []
      return [{ id: capabilityId(g.item), automatic: !!g.automatic?.includes(s.id),
        eligible: kind !== 'local' || allowsTextTool(g.item.id, profile.tools) }]
    }),
    ...center.entries.flatMap(e => e.owners?.includes(owner) || permitted.has(e.plugin.id)
      ? [{ id: 'plugin:' + e.plugin.id, automatic: standing.has(e.plugin.id), eligible: permitted.has(e.plugin.id) }]
      : []),
  ]
  return {
    name: s.name, model: activeModel(profile), enabled: profile.tools,
    chat: chatSwitch(profile),
    autonomous: autonomousSwitch(profile),
    extensions, localOnly: profile.model === null,
    modelAvailable: profile.model !== null && (profile.model ? models.includes(profile.model) : !!models.length),
  }
}

function configure(agent: Profile, args: Args, models: readonly string[]): Profile {
  const model = field(args, 'model')
  if (model && !['@default', '@local', ...models].includes(model)) throw Error('模型未配置，请使用已有别名。')
  const next = {
    ...agent, system: field(args, 'instructions') ?? agent.system,
    model: model === '@default' ? '' : model === '@local' ? null : model ?? agent.model,
  }
  if (next.model && !models.includes(next.model)) throw Error('模型不可用，请重新选择。')
  if (!validAgent(next)) throw Error('员工配置无效。')
  return next
}

function setPlugin(c: Company, center: PluginCenter, id: string, group: Staff[], action: string) {
  const item = center.entries.find(e => 'plugin:' + e.plugin.id === id)
  if (!item) throw Error('插件未安装。')
  const roster = c.staff.map(principal)
  const targets = group.map(principal)
  const on = action === 'enable' || action === 'grant'
  if (on && item.status !== 'enabled') throw Error('插件未启用。')
  const legacy = c.staff.filter(p => !p.pluginIdentity).map(p => p.id)
  const owners = (item.owners ?? legacy).filter(k => roster.includes(k) && !targets.includes(k))
  const automatic = (item.automatic ?? []).filter(k => owners.includes(k))
  if (on) owners.push(...targets)
  if (action === 'enable') automatic.push(...targets)
  center.setOwners(item.plugin.id, owners, roster, automatic)
}

function installLocal(c: Company, id: string) {
  const item = staffTextCatalog.find(t => 'local:' + t.id === id)
  if (!item) throw Error('仅支持安装已核准的本地文字工具。')
  const prior = c.m14?.installed.find(g => g.item.id === item.id)
  if (!prior) install(c, item)
  else if (prior.item.type !== 'local' || prior.item.name !== item.name || prior.item.about !== item.about)
    throw Error('本地工具定义已变化。')
  return item.name
}

function selectTargets(c: Company, args: Args) {
  if (['names', 'department', 'role'].filter(k => args[k]).length !== 1)
    throw Error('请按姓名列表、部门或岗位中的一种选择员工。')
  const people = Array.isArray(args.names) ? args.names.map(n => byName(c, n))
    : c.staff.filter(s => args.department ? s.dept === args.department : s.role === args.role)
  if (!people.length) throw Error('当前范围没有在岗员工。')
  return people
}

function capabilities(d: CompanyDraft, args: Args, models: readonly string[]) {
  const c = d.company
  const group = selectTargets(c, args)
  const action = field(args, 'action')!
  const on = action === 'enable' || action === 'grant'
  const ids = args.ids
  if (!Array.isArray(ids)) throw Error('缺少能力编号。')
  const catalog = directory(d)
  const labels: string[] = []
  let sensitive = false
  for (const id of ids) {
    const item = catalog.find(t => t.id === id)
    if (!item) throw Error('没有这项能力，请查询可用目录。')
    labels.push(item.name)
    if (item.kind === 'plugin') {
      setPlugin(c, shelf(d), id, group, action)
      sensitive ||= on
      continue
    }
    if (item.kind === 'local' && on) installLocal(c, id)
    for (const s of group) {
      const p = profileOf(s)
      if (item.kind === 'basic') {
        const next = { ...p, tools: [...p.tools] }
        if (id === 'chat' || id === 'autonomous') next[id] = on
        else {
          const key = abilities.find(k => k === id)
          if (!key) throw Error('基础能力不可用。')
          if (key === 'draft_markdown') {
            next.chat ??= p.tools.includes(key)
            next.autonomous ??= p.tools.includes(key)
          }
          next.tools = next.tools.filter(k => k !== key)
          if (on) next.tools.push(key)
        }
        if (on && p.model === null && !['build_brief', 'cite_lines', 'plan_team'].includes(id))
          throw Error('该员工仅限本地，需先通过 employee_update 选择模型。')
        s.agent = next
      } else {
        const grant = c.m14?.installed.find(g => capabilityId(g.item) === id)
        if (!grant && !on) continue
        if (!grant) throw Error('请先安装工具。')
        if (on && grant.item.type === 'local' && !allowsTextTool(grant.item.id, p.tools))
          throw Error('会议行动清单依赖私聊摘录，请核对是否允许开启。')
        if (on && item.kind !== 'local') sensitive = true
        setGrant(c, grant.item.id, s.id, on)
        const keep = (grant.automatic ?? []).filter(k => k !== s.id)
        if (action === 'enable') keep.push(s.id)
        if (keep.length) grant.automatic = keep
        else delete grant.automatic
      }
    }
  }
  for (const s of group) {
    const record = inspect(d, s, models)
    if (action === 'enable' && ids.some(id => id.startsWith('plugin:') &&
        !record.extensions.some(e => e.id === id && e.automatic)))
      throw Error('请先为同一员工持续开启插件所依赖的工具。')
    if (record.extensions.filter(g => g.automatic && g.eligible).length > 16)
      throw Error('每位员工最多持续选用 16 项扩展。')
  }
  const verb = action === 'enable' ? '开启' : action === 'grant' ? '分配' : action === 'disable' ? '关闭' : '收回'
  const change = group.map(s => s.name).join('、') + ' · ' + verb + labels.join('、')
  // Granting a non-local tool or plugin widens what the employee may do.
  d.changes.push({ text: change, effect: sensitive ? 'authority' : 'local' })
  log(c, change.slice(0, 280))
  return { change, affected: group.length }
}

function perform(d: CompanyDraft, call: ReturnType<typeof parseCompanyCall>, models: readonly string[]) {
  const { name: tool, args } = call
  const c = d.company
  const name = field(args, 'name') ?? ''
  const dept = field(args, 'department')
  const role = field(args, 'role')
  const manager = field(args, 'manager')
  const boss = manager ? byName(c, manager).id : manager
  switch (tool) {
    case 'organization_list':
      return {
        departments: c.depts.slice(0, 100), departmentCount: c.depts.length,
        people: c.staff.filter(s => (!name || s.name === name) && (!dept || s.dept === dept) && (!role || s.role === role))
          .map(s => ({ name: s.name, department: s.dept, role: s.role, manager: c.staff.find(m => m.id === s.boss)?.name })),
        suspended: c.m17?.departed.filter(s => c.m17?.suspended.includes(s.id) && (!name || s.name === name))
          .map(s => s.name).slice(0, 64),
      }
    case 'department_create':
      if (!dept) throw Error('请提供部门名称。')
      addDepartment(c, dept)
      d.changes.push({ text: '创建部门 · ' + dept, effect: 'local' })
      return { department: dept }
    case 'employee_create': {
      const copy = field(args, 'copyFrom')
      const source = copy ? byName(c, copy) : undefined
      const position = role ?? source?.role
      if (!position) throw Error('请提供岗位。')
      const agent = configure(source ? { ...profileOf(source), system: '' }
        : { model: '', system: '', tools: ['build_brief', 'cite_lines'], chat: true, autonomous: true }, args, models)
      const department = dept ?? source?.dept ?? c.depts[0] ?? '总经办'
      recruit(c, name, { dept: department, role: position, boss: boss ?? '' }, agent)
      d.changes.push({ text: '招聘 ' + name + ' · ' + department + ' / ' + position +
        (manager ? ' · 上级 ' + manager : '') + (agent.model ? ' · 模型 ' + agent.model : '') +
        (copy ? ' · 复制 ' + copy + ' 的基础权限' : ''),
        // Copying another employee's permissions grants tools.
        effect: source ? 'authority' : 'local' })
      return inspect(d, byName(c, name), models)
    }
    case 'employee_update': {
      const person = byName(c, name)
      if (busy(c, person.id)) throw Error('员工有后台工作尚未结束。')
      if (Object.keys(args).length < 2) throw Error('缺少更新项。')
      if (dept || role || boss !== undefined)
        transfer(c, person.id, { dept: dept ?? person.dept, role: role ?? person.role, boss: boss ?? person.boss })
      const old = profileOf(person)
      person.agent = configure(old, args, models)
      const change = '更新 ' + name + ' · ' + [dept, role, manager === '' ? '直属用户' : manager,
        field(args, 'model'), args.instructions !== undefined ? '工作说明' : ''].filter(Boolean).join(' / ')
      log(c, change)
      // A model choice is checked for consent when work is sent. Standing
      // instructions are company records like preferences and memory; any
      // outside send they lead to is still asked when it happens.
      d.changes.push({ text: change, effect: 'local',
        preview: args.instructions !== undefined ? person.agent.system || '清除原工作说明' : undefined })
      return inspect(d, person, models)
    }
    case 'employee_status': {
      const action = field(args, 'action')
      const successor = field(args, 'successor')
      if (action === 'resume') {
        const old = c.m17?.departed.filter(s => s.name === name && c.m17?.suspended.includes(s.id))
        if (old?.length !== 1 || successor) throw Error('请核对停用员工姓名。')
        reactivate(c, old[0].id, freeSeats(c)[0]?.id ?? '')
      } else {
        depart(c, byName(c, name).id, action === 'dismiss' ? 'resign' : 'suspend',
          successor ? byName(c, successor).id : '')
      }
      const change = (action === 'resume' ? '复职' : action === 'dismiss' ? '离职' : '停用') + ' · ' + name +
        (successor ? '，交接给' + successor : '')
      // A dismissed employee cannot be reinstated. Suspend and resume can be undone.
      d.changes.push({ text: change, effect: action === 'dismiss' ? 'delete' : 'local' })
      return { change }
    }
    case 'capability_list': {
      const query = field(args, 'query')?.toLowerCase() ?? ''
      return directory(d).filter(t => (t.id + t.name).toLowerCase().includes(query))
    }
    case 'capability_inspect':
      return inspect(d, byName(c, name), models)
    case 'capability_set':
      return capabilities(d, args, models)
    case 'capability_install': {
      const label = installLocal(c, field(args, 'id')!)
      d.changes.push({ text: '安装 · ' + label, effect: 'local' })
      return { installed: label }
    }
    case 'work_assign': {
      if (d.assignment) throw Error('一次管理请求只能提交一份工作。')
      const s = byName(c, name)
      const info = inspect(d, s, models)
      if (!info.modelAvailable || !info.autonomous) throw Error('需先配置模型并开通自主接单。')
      const group = (key: string) => Array.isArray(args[key]) ? args[key].map(n => byName(c, n).id) : []
      const members = group('members').filter(id => id !== s.id)
      function selected(key: string) {
        const values = args[key]
        if (!Array.isArray(values)) return
        return values.map(value => {
          const candidates = [s.id,...members].map(id => c.staff.find(p => p.id === id)!)
            .filter(p => value.startsWith(p.name + '='))
          if (candidates.length !== 1) throw Error('扩展或经验只能授予本单指定成员，按姓名=编号选择。')
          const [person] = candidates
          const id = value.slice(person.name.length+1)
          if (!id) throw Error('缺少工具或经验编号。')
          // Bind the public connector/tool name to one installed revision.
          // Never send the connector fingerprint to the model to construct a grant.
          if (key === 'extensions' && id.startsWith('mcp:')) {
            const matches = c.m14?.installed.filter(g => g.issuer === c.id && g.owners.includes(person.id) &&
              g.item.type === 'mcp' && g.item.connector !== sandboxConnector && capabilityId(g.item) === id)
            if (matches?.length !== 1) throw Error('请从工具授权目录 available 选择当前员工唯一可用的 MCP 编号。')
            return { owner:person.id, id:'mcp:' + matches[0].item.id }
          }
          return { owner:person.id, id }
        })
      }
      const memory = group('memory')
      const limit = Number(field(args, 'limit') ?? 24)
      if (!Number.isInteger(limit) || limit < 1 || limit > 24) throw Error('本单决策次数应在 1 到 24 之间。')
      if (memory.some(id => id !== s.id && !members.includes(id))) throw Error('只能授权本次参与者的本人记忆。')
      if ((args.project && args.meeting) || !!args.meeting !== !!args.topic) throw Error('每单只关联一个项目或会议议题。')
      d.assignment = { owner: s.id, goal: field(args, 'goal')!, members, memory, limit,
        extensions: selected('extensions'), explicitOnly: args.extensionsMode === 'only', requestedExperience: selected('experience'),
        project: field(args, 'project'), meeting: field(args, 'meeting'), topic: field(args, 'topic'),
        material: field(args, 'material'), sandbox: Array.isArray(args.sandbox) ? args.sandbox : [] }
      return { staged: true, owner: name }
    }
    default: throw Error('不支持该操作。')
  }
}

// Failed calls discard their entire batch, including plugin writes and new desks.
export function stageTool(draft: CompanyDraft, call: ReturnType<typeof parseCompanyCall>, models: readonly string[]) {
  const next = structuredClone(draft)
  const observation = perform(next, call, models)
  return { draft: next, observation }
}
