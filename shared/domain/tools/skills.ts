import type { Company } from '../office/model'
import { collect } from '../platform/brief'
import { profileOf } from '../employees/agent'
import { log, uid } from '../office/journal'

type Local = { id: string; name: string; about: string }
export const builtins: Local[] = [
  {
    id: 'actions',
    name: '会议行动清单',
    about: '整理待办与风险，保留原文行号。需要私聊摘录权限。',
  },
  { id: 'mask', name: '文档脱敏', about: '遮盖常见手机号、邮箱和 18 位身份证号。分享前仍需核对。' },
  { id: 'table', name: '表格排版', about: '从表格复制多列，按制表符分列，输出 Markdown 表格。' },
  { id: 'html', name: '网页正文', about: '从保存的 HTML 中提取静态文字，忽略脚本与样式。' },
]
export type LocalAdapter = 'checklist' | 'archive' | 'calendar'
export type Connector = {
  id: string
  key: string
  type: 'app' | 'web' | 'mcp'
  label: string
  origin: string
  adapter?: LocalAdapter
}

export const adapterHelp = {
  checklist: '只核查本次文字中的负责人和期限，不会保存资料。',
  archive: '确认后写入本机交付目录，同一家公司重复提交相同内容只保留一份 Markdown。',
  calendar: '生成全天日程文件，保存在本机交付目录。导入日历由你确认，不会发送邀请。',
}
export function adapterExample(adapter: LocalAdapter) {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const day = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()]
    .map((v) => String(v).padStart(2, '0'))
    .join('-')
  const example =
    adapter === 'checklist'
      ? { text: '- [x] 确认展板尺寸\n- [ ] 林夏负责周四提交首稿\n- [ ] 确认封面引语授权' }
      : adapter === 'calendar'
        ? { title: '复核开放日资料', body: '核对引语和照片授权。', day }
        : { title: '开放日复盘', body: '- 首稿已完成\n- 待确认封面引语授权' }
  return JSON.stringify(example, null, 2)
}
export type Definition =
  | (Local & { type: 'local' })
  | (Local & { type: 'skill'; body: string })
  | (Local & {
      type: Connector['type']
      connector: string
      key: string
      tool: string
      schema: string
    })
export type Spec = { name: string; description: string; inputSchema: object }
type Grant = { automatic?: string[]; item: Definition; issuer: string; owners: string[]; previous?: Definition }
type Receipt = {
  at: number
  employee: string
  skill: string
  target: string
  ok: boolean
  size: number
}
export type M14Data = { installed: Grant[]; receipts: Receipt[] }
export const localCatalog: Definition[] = builtins.map((v) => ({ ...v, type: 'local' }))
// Only these pure text operations can run without a browser document. New
// market entries need an explicit decision before entering a work order.
export const staffTextCatalog = localCatalog.filter(
  (item) => item.type === 'local' && ['actions', 'mask', 'table'].includes(item.id),
)

export function allowsTextTool(id: string, abilities: readonly string[]) {
  return staffTextCatalog.some((item) => item.id === id) &&
    (id !== 'actions' || abilities.includes('build_brief'))
}

const field = (v: unknown, size: number) =>
  typeof v === 'string' && !!v.trim() && v.length <= size && !v.includes('\0')
const key = (s: string) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s)
const exact = (v: object, list: string[]) =>
  !!v && Object.keys(v).length === list.length && list.every((k) => Object.hasOwn(v, k))

function validItem(v: Definition) {
  if (!v || typeof v.id !== 'string' || !field(v.name, 100) || !field(v.about, 360)) return false
  const base = ['id', 'type', 'name', 'about']
  if (v.type === 'local')
    return (
      exact(v, base) &&
      builtins.some((x) => x.id === v.id && x.name === v.name && x.about === v.about)
    )
  if (v.type === 'skill')
    return (
      exact(v, [...base, 'body']) && /^skill-[a-z0-9]{1,60}$/.test(v.id) && field(v.body, 12000)
    )
  return (
    exact(v, [...base, 'connector', 'key', 'tool', 'schema']) &&
    ['web', 'app', 'mcp'].includes(v.type) &&
    key(v.connector) &&
    typeof v.key === 'string' &&
    /^[0-9a-f]{64}$/.test(v.key) &&
    typeof v.tool === 'string' &&
    (v.type === 'mcp' ? /^[A-Za-z0-9_.-]{1,96}$/.test(v.tool) : v.tool === '') &&
    typeof v.schema === 'string' &&
    v.schema.length <= 6000 &&
    v.id === v.connector + '/' + v.tool + '/' + v.key
  )
}

// A file import creates a new Skill id. An MCP server can change a schema
// without changing its connection key. Neither id alone identifies an update.
export function sameTool(a: Definition, b: Definition) {
  if (a.type === 'skill' && b.type === 'skill') return a.name === b.name
  if (a.type === 'mcp' && b.type === 'mcp')
    return a.connector === b.connector && a.tool === b.tool
  return a.type === b.type && a.id === b.id
}

export function revisionChanges(a: Definition, b: Definition) {
  const changes: string[] = []
  if (a.about !== b.about) changes.push('说明')
  if (a.type === 'skill' && b.type === 'skill' && a.body !== b.body) changes.push('指令正文')
  if (a.type === 'mcp' && b.type === 'mcp') {
    if (a.key !== b.key) changes.push('连接配置')
    if (a.schema !== b.schema) changes.push('参数格式')
  }
  return changes
}

function revisionItem(item: Definition) {
  if (!validItem(item)) return false
  if (item.type === 'skill') return true
  if (item.type !== 'mcp' || item.name !== item.tool) return false
  try {
    return JSON.parse(item.schema)?.type === 'object'
  } catch {
    return false
  }
}

function validPair(a: Definition, b: Definition) {
  return revisionItem(a) && revisionItem(b) && sameTool(a, b) && revisionChanges(a, b).length > 0
}

export function validM14(data: unknown, _c: Company): boolean {
  const d = data as M14Data
  return (
    exact(d, ['installed', 'receipts']) &&
    Array.isArray(d.installed) &&
    d.installed.length <= 32 &&
    d.installed.every(
      (g) =>
        (exact(g, ['item', 'issuer', 'owners', ...(g?.automatic ? ['automatic'] : [])]) ||
          (exact(g, ['item', 'issuer', 'owners', 'previous', ...(g?.automatic ? ['automatic'] : [])]) &&
            !!g.previous &&
            validPair(g.item, g.previous))) &&
        validItem(g.item) &&
        key(g.issuer) &&
        Array.isArray(g.owners) &&
        g.owners.length <= 64 &&
        g.owners.every(key) &&
        (g.automatic === undefined || (Array.isArray(g.automatic) && g.automatic.length <= 64 &&
          g.automatic.every(id => g.owners.includes(id)) && new Set(g.automatic).size === g.automatic.length)) &&
        new Set(g.owners).size === g.owners.length,
    ) &&
    new Set(d.installed.map((g) => g.item.id)).size === d.installed.length &&
    Array.isArray(d.receipts) &&
    d.receipts.length <= 24 &&
    d.receipts.every(
      (r) =>
        exact(r, ['at', 'employee', 'skill', 'target', 'ok', 'size']) &&
        Number.isSafeInteger(r.at) &&
        r.at > 0 &&
        r.at < 8640000000000000 &&
        field(r.employee, 20) &&
        field(r.skill, 100) &&
        field(r.target, 320) &&
        typeof r.ok === 'boolean' &&
        Number.isSafeInteger(r.size) &&
        r.size >= 0 &&
        r.size <= 1000000,
    )
  )
}

export function parseSkill(raw: string): Definition {
  const source = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(source)
  const header = (k: string) =>
    match?.[1]
      .split('\n')
      .find((s) => s.startsWith(k + ':'))
      ?.slice(k.length + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
      .trim() || ''
  const name = header('name')
  const about = header('description')
  if (
    !match ||
    raw.length > 16000 ||
    !field(name, 60) ||
    !field(about, 360) ||
    !field(match[2], 12000) ||
    /^[|>]/.test(about)
  )
    throw Error('请用 SKILL.md，文件头需有单行 name 和 description，正文限 12,000 字。')
  return { type: 'skill', id: 'skill-' + uid(), name, about, body: match[2].trim() }
}

export function connectorItem(v: Connector, spec?: Spec): Definition {
  const tool = spec?.name || ''
  const item: Definition = {
    type: v.type,
    connector: v.id,
    key: v.key,
    tool,
    id: v.id + '/' + tool + '/' + v.key,
    name: tool || v.label,
    about: (
      spec?.description ||
      (v.type === 'web' ? '读取指定页面的静态正文' : '向指定应用发送 JSON 请求')
    ).slice(0, 360),
    schema: spec ? JSON.stringify(spec.inputSchema, null, 2) : '',
  }
  if (!validItem(item)) throw Error('工具定义无效或参数说明超过 6,000 字')
  return item
}

export function install(c: Company, item: Definition) {
  const data = (c.m14 ??= { installed: [], receipts: [] } as M14Data)
  if (!validItem(item) || data.installed.length >= 32) throw Error('工具无效或已安装 32 项')
  if (data.installed.some((v) => v.item.id === item.id || sameTool(v.item, item)))
    throw Error('已安装同一工具，请核对当前版本')
  data.installed.unshift({ item, issuer: c.id, owners: [] })
  log(c, '安装了「' + item.name + '」，等待分配使用权限')
}

// Keep only one prior definition, never its owners, parameters or approvals.
// Capture flat values so edits to the input or the live company cannot change
// what the administrator reviewed. Rollback consumes the saved definition.
export function inspectRevision(c: Company, id: string, incoming?: Definition) {
  const source = c.m14?.installed.find((g) => g.item.id === id)
  const target = incoming === undefined ? source?.previous : incoming
  if (!source || !target || !validPair(source.item, target))
    throw Error('没有可替换的同一工具版本，请检查名称、连接和内容。')
  const company = c.id
  const snapshot = JSON.stringify(source)
  const before = Object.freeze({ ...source.item })
  const after = Object.freeze({ ...target })
  const action = incoming ? '更新' : '回退'
  let used = false
  return Object.freeze({
    action,
    before,
    after,
    changes: Object.freeze(revisionChanges(before, after)),
    confirm(live: Company, approved: boolean) {
      if (approved !== true) throw Error('请先确认变更并收回原授权。')
      const list = live.m14?.installed
      const grant = list?.find((g) => g.item.id === id)
      if (
        used ||
        company !== live.id ||
        !list ||
        !grant ||
        JSON.stringify(grant) !== snapshot ||
        list.some((g) => g !== grant && (g.item.id === after.id || sameTool(g.item, after)))
      )
        throw Error('工具或授权已变化，请重新核对版本与员工名单。')
      used = true
      if (incoming) grant.previous = { ...before }
      else delete grant.previous
      grant.item = { ...after }
      grant.issuer = company
      grant.owners = []
      delete grant.automatic
      log(live, action + '了「' + after.name + '」并清空原授权名单')
    },
  })
}

export function uninstall(c: Company, id: string) {
  const g = c.m14?.installed.find((x) => x.item.id === id)
  if (!g || !c.m14) throw Error('工具已移除')
  c.m14.installed = c.m14.installed.filter((x) => x.item.id !== id)
  log(c, '卸载了「' + g.item.name + '」并收回使用权限')
}
export function setGrant(c: Company, id: string, owner: string, allowed: boolean) {
  const g = c.m14?.installed.find((x) => x.item.id === id)
  const s = c.staff.find((x) => x.id === owner)
  if (!g || !s) throw Error('请重新选择员工与工具')
  // A restored company has a new id. Its imported owner list is never effective.
  if (g.issuer !== c.id) {
    g.issuer = c.id
    g.owners = []
    delete g.automatic
  }
  if (!allowed && g.automatic) g.automatic = g.automatic.filter(id => id !== owner)
  g.owners = g.owners.filter((x) => x !== owner)
  if (allowed) g.owners.push(owner)
  log(c, (allowed ? '授权' : '收回') + s.name + '使用「' + g.item.name + '」的权限')
}
export function authorize(c: Company, owner: string, id: string) {
  const s = c.staff.find((x) => x.id === owner)
  const g = c.m14?.installed.find((x) => x.item.id === id)
  if (!s || !g || g.issuer !== c.id || !g.owners.includes(owner))
    throw Error('请先为员工授权该工具')
  const p = profileOf(s)
  if (id === 'actions' && !p.tools.includes('build_brief'))
    throw Error('请先在 AI 设置开启私聊摘录')
  return g.item
}
export function authorizedLocalTools(c: Company, owner: string): Local[] {
  return builtins.filter(({ id }) => {
    if (!staffTextCatalog.some((item) => item.id === id)) return false
    try {
      return authorize(c, owner, id).type === 'local'
    } catch {
      return false
    }
  })
}

// Browsers provide this small DOM port. Node workers never load a document.
interface TemplateDocument {
  createElement(tag: 'template'): {
    innerHTML: string
    content: {
      textContent: string | null
      querySelectorAll(selector: string): {
        forEach(visit: (element: { remove(): void; after(text: string): void }) => void): void
      }
    }
  }
}
export function plainPage(source: string, doc?: TemplateDocument) {
  if (!doc) throw Error('静态网页正文提取需要浏览器文档环境。')
  // Template contents stay inert. Never insert foreign nodes into the live document.
  const el = doc.createElement('template')
  el.innerHTML = source
  const tree = el.content
  tree
    .querySelectorAll('script,style,template,svg,iframe,noscript,object,embed,[hidden],form,nav')
    .forEach((e) => e.remove())
  tree
    .querySelectorAll('br,p,div,li,h1,h2,h3,h4,h5,h6,tr,section,article,title,footer,header')
    .forEach((e) => e.after('\n'))
  const result = (tree.textContent || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n')
  if (!result) throw Error('网页没有可提取的静态正文，动态页面可手动复制后使用')
  return result
}
export function runLocalTool(
  c: Company,
  owner: string,
  id: string,
  input: string,
  doc?: TemplateDocument,
): string {
  if (authorize(c, owner, id).type !== 'local') throw Error('仅支持已授权的内置工具')
  if (id === 'html') {
    if (!field(input, 30000)) throw Error('请输入 1 至 30,000 字')
    return plainPage(input, doc)
  }
  return transformText(id, input)
}

// No company state, file handles or network access. Both the market and
// the service validate the selected owner before entering this function.
export function transformText(id: string, input: string): string {
  if (!field(input, 30000)) throw Error('请输入 1 至 30,000 字')
  if (id === 'mask')
    return input
      .replace(/(?<!\d)\d{17}[\dXx](?!\d)/g, '〔身份证号〕')
      .replace(/(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/g, '〔手机号〕')
      .replace(/[\w.+%-]{1,128}@[\w.-]{1,255}\.[a-z]{2,63}/gi, '〔邮箱〕')
  if (id === 'table') {
    const rows = input
      .replace(/[\r\n]+$/, '')
      .split(/\r\n?|\n/)
      .map((s) => s.split('\t'))
    const cols = rows[0].length
    if (cols < 2 || cols > 32 || rows.length > 500 || rows.some((r) => r.length !== cols))
      throw Error('请复制列数相同的表格区域，最多 500 行、2 至 32 列')
    rows.splice(1, 0, Array(cols).fill('---'))
    return rows
      .map((r) => '| ' + r.map((v) => v.trim().replace(/\|/g, '\\|')).join(' | ') + ' |')
      .join('\n')
  }
  if (id === 'actions') {
    const { actions, risks } = collect('', { id, name: '会议记录', text: input }, true, undefined, 'actions')
    if (!actions.length && !risks.length) throw Error('没有识别出待办或风险，请检查会议原文')
    return [
      '## 待办',
      ...actions.map((v) => '- [ ] ' + v.value + '〔第 ' + v.line + ' 行〕'),
      '## 风险',
      ...risks.map((v) => '- ' + v.value + '〔第 ' + v.line + ' 行〕'),
    ].join('\n')
  }
  throw Error('未知工具')
}

export function fillSkill(body: string, input: string) {
  if (!field(input, 16000)) throw Error('请输入 1 至 16,000 字资料')
  if (body.split('{{input}}').length > 2) throw Error('技能模板只能包含一个 {{input}} 位置')
  return body.includes('{{input}}') ? body.replace('{{input}}', () => input) : body + '\n\n' + input
}

export function recordTool(
  c: Company,
  owner: string,
  item: Definition,
  target: string,
  ok: boolean,
  size: number,
) {
  const employee = c.staff.find((s) => s.id === owner)
  if (!employee || !c.m14) return
  c.m14.receipts.unshift({
    at: Date.now(),
    employee: employee.name,
    skill: item.name,
    target,
    ok,
    size,
  })
  c.m14.receipts.length = Math.min(c.m14.receipts.length, 24)
}
