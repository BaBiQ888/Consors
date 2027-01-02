import {
  type Connector, type Definition, type Spec, authorize, connectorItem, fillSkill, inspectRevision,
  install, localCatalog, parseSkill, recordTool, runLocalTool, setGrant, uninstall,
} from '../../../../../shared/domain/tools/skills'
import { sandboxConnector } from '../../../../../shared/contracts/sandbox'
import { callTools } from '../../../platform/application/workspace'
import {
  connectorInput, connectorRequest, deliveryPath, prepareConnector, runConnector, skillPrompt, writesDelivery,
  type ToolDelivery,
} from '../../../tools/application/toolRun'
import { byName } from '../companyTools'
import { currentModel, gateway } from '../pi'
import { action, change, type BusinessContext, type BusinessModule } from './contracts'
import { download } from './projectSupport'
import { copy, live, material, page, sourceHint, type Fields } from './resourceSupport'
import type { Prepared } from '../companyOrders'
import type { Effect } from '../../../../../shared/application/autonomy'

function idOf(c: BusinessContext['c'], item: Definition) {
  if (!('connector' in item)) return item.id
  const base = item.type + ':' + item.connector + '/' + item.tool
  const same = c.m14?.installed.filter(({ item: row }) => 'connector' in row &&
    row.type === item.type && row.connector === item.connector && row.tool === item.tool)
  // Older installs can carry a second web/app configuration under the same
  // display name. Distinguish them without exposing connector fingerprints.
  if (!same || same.length < 2) return base
  return base + '#' + (same.findIndex(row => row.item.id === item.id) + 1)
}
function lookup(ctx: BusinessContext, id: string) {
  const found = ctx.c.m14?.installed.filter(g => idOf(ctx.c, g.item) === id)
  if (!found || found.length !== 1) throw Error('请先按本公司的安装目录核对技能编号。')
  const item = found[0].item
  if ('connector' in item && item.connector === sandboxConnector) throw Error('沙箱工具由派工单独授权。')
  return item
}
function installItem(ctx: BusinessContext, item: Definition, previous?: string) {
  if (previous) {
    const review = inspectRevision(ctx.c, lookup(ctx, previous).id, item)
    review.confirm(ctx.c, true)
  } else install(ctx.c, item)
  const extra = item.type === 'skill' ? item.body : 'schema' in item ? item.schema : ''
  // Installing a skill, connector or MCP tool widens what employees can be granted.
  return change(ctx.draft, (previous ? '更新技能并清空原授权 · ' : '安装技能 · ') + item.name,
    [idOf(ctx.c, item), item.about, extra], { id: idOf(ctx.c, item), staged: true }, 'authority')
}

// Only retain the last MCP listing obtained after a separate, user-authorized
// discovery call. Connector fingerprints and raw schemas stay in the browser.
type Listing = { at: number; company: string; key: string; definitions: Definition[] }
const listings = new WeakMap<object, Listing>()
async function connectors(ctx: BusinessContext) {
  const { connectors } = await callTools({ action: 'catalog' }, AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]))
  const list: Connector[] = connectors
  if (!Array.isArray(list)) throw Error('没有收到本机工具目录。')
  return list.filter(row => row.id !== sandboxConnector)
}
function fresh(ctx: BusinessContext, target: Connector) {
  const old = listings.get(ctx.ports.session ?? ctx.ports.storage)
  if (!old || old.company !== ctx.c.id || old.key !== target.key ||
    old.at > Date.now() || Date.now() - old.at >= 120000) return []
  return old.definitions
}

type Delivery = ToolDelivery
type Result = { company: string; owner: string; at: number; item: Definition; text: string; file?: Delivery }
const results = new WeakMap<object, Result>()
function recent(ctx: BusinessContext, a: Fields) {
  const item = lookup(ctx, a.id)
  const owner = byName(ctx.c, a.owner).id
  const row = results.get(ctx.ports.session ?? ctx.ports.storage)
  const now = Date.now()
  if (!row || row.company !== ctx.c.id || row.owner !== owner || row.at > now || now - row.at >= 600000 ||
    JSON.stringify(authorize(ctx.c, owner, item.id)) !== JSON.stringify(row.item))
    throw Error('没有该员工和技能在本次对话十分钟内可用的结果。')
  return row
}

async function prepareRun(ctx: BusinessContext, a: Fields, archive = false) {
  const staff = byName(ctx.c, a.owner)
  const item = authorize(ctx.c, staff.id, lookup(ctx, a.id).id)
  if (a.model && (a.model !== 'yes' || item.type !== 'skill')) throw Error('只有指令技能支持 model=yes。')
  if (item.type === 'web' && (a.body || a.file)) throw Error('该网页工具无需原文。')
  const text = item.type === 'web' ? '' : await material(ctx, a)
  const review = [staff.name + ' · ' + item.name]
  let target = '本机'
  let file: Delivery | undefined
  let invoke: (signal: AbortSignal) => Promise<string>
  // Local tools, local skill assembly and the local adapters (checklist, archive,
  // calendar into the delivery folder) are local. A web tool only GETs a page.
  // An MCP tool or an app without a local adapter may do anything, so it asks.
  let effect: Effect | undefined = 'local'
  let spend: Prepared['spend']
  if (item.type === 'local') {
    review.push(text)
    invoke = async () => runLocalTool(ctx.c, staff.id, item.id, text, typeof document === 'undefined' ? undefined : document)
  } else if (item.type === 'skill') {
    const prepared = fillSkill(item.body, text)
    if (a.model) {
      const route = gateway(staff, 'draft_markdown')
      if (!route) throw Error('请核对员工写稿权限和模型。')
      const prompt = skillPrompt(item)
      target = route.destination
      effect = 'spend'
      spend = { route: route.model, turns: 1 }
      review.push('一次计费调用 · ' + route.model + ' · ' + target, staff.role, route.system || '默认系统指令', prompt, text)
      invoke = signal => {
        if (!currentModel(route)) throw Error('模型连接已变化。')
        return ctx.ports.decide(staff.id, prompt, text, signal)
      }
    } else {
      review.push('本机组装，不调用模型', prepared)
      invoke = async () => prepared
    }
  } else {
    const input = connectorInput(item, text)
    const request = connectorRequest(item, staff.id, ctx.c.id, input)
    const prepared = await prepareConnector(item, request, AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]))
    if (archive && prepared.adapter !== 'archive') throw Error('请选择已授权的本机归档工具。')
    effect = item.type === 'web' ? 'read' : item.type === 'app' && prepared.adapter ? 'local' : undefined
    target = prepared.origin
    if (writesDelivery(prepared.adapter)) review.push('将写入本机交付目录，同内容只保留一份。')
    review.push(target + ' · ' + prepared.label + ' · ' + item.tool, item.type === 'web' ? 'GET 网页，不附带资料' : JSON.stringify(input))
    invoke = async signal => {
      const response = await runConnector(request, prepared, AbortSignal.any([signal, AbortSignal.timeout(25000)]))
      if (response.file) {
        file = response.file
        target = deliveryPath(file)
      }
      return response.text
    }
  }

  return { observation: { staged: true }, preview: review, effect, spend, execute: async (signal: AbortSignal) => {
    const signature = JSON.stringify(item)
    function check() {
      const current = authorize(live(ctx, signal), staff.id, item.id)
      if (JSON.stringify(current) !== signature) throw Error('工具或授权已变化，请核对回执。')
    }
    check()
    let result: string
    try { result = await invoke(signal) }
    catch {
      check()
      ctx.ports.write(c => recordTool(c, staff.id, item, target, false, 0))
      throw Error('本次调用未确认，请核对原操作，勿重复提交。')
    }
    check()
    if (!ctx.ports.write(c => recordTool(c, staff.id, item, target, true, result.length)))
      throw Error('已收到工具结果但记录未保存，请勿重试。')
    const key = ctx.ports.session ?? ctx.ports.storage
    results.delete(key)
    if (result.trim()) results.set(key, { company: ctx.c.id, owner: staff.id, at: Date.now(), item, text: result, file })
    const receipt = file ? [file.duplicate ? '已有同一文件，未重复写入' : '已写入交付目录', target, file.sha256] : []
    return [item.name + ' · ' + staff.name, ...receipt, result].join('\n')
  } }
}

export const skills: BusinessModule = {
  id: 14, name: '技能市场',
  scope: '技能市场的安装、单项授权、执行和结果。内置工具用 builtin，id 见工具说明。SKILL.md 通过 import 安装。本次附件仅填 file=attachment。替换另填 previous 为旧技能编号，不传 id 和名称，rollback 和 uninstall 使用当前安装编号。catalog 不填参数查询可用连接器和已发现工具，probe 按 connector 编号探测，connect 按 connector 编号安装，MCP 另传已探测的工具名 tool。list 查询实际安装的技能编号及员工授权，不要把连接器编号当成技能编号。grant 用 id、owner 姓名、mode（allow 或 revoke），不改变持续使用设置。run 用员工姓名和已授权技能处理用户原文，receipts 查看执行摘要，export 提供 title 可转入办公文档，archive 使用已授权归档工具',
  actions: {
    list: action('核对本公司实际安装的技能编号与授权。','offset?', ({ c }, a) =>
      page((c.m14?.installed ?? []).map(({ item, issuer, owners, previous }) => ({
        id: idOf(c, item), name: item.name, kind: item.type, previous: !!previous,
        owners: issuer === c.id ? c.staff.filter(s => owners.includes(s.id)).map(s => s.name) : [],
      })), a.offset)),
    parameters: action('核对运行入参类型。MCP 仅列顶层参数和必填项，不传默认值、地址、模式原文或指令内容。','id', async (ctx, a) => {
      const item = lookup(ctx, a.id)
      if (item.type === 'web') return { observation: { input: 'none' } }
      if (item.type === 'skill' || item.type === 'local') return { observation: { input: 'text' } }
      if (item.type === 'app') {
        const row = (await connectors(ctx)).find(r => r.id === item.connector && r.key === item.key)
        if (!row) throw Error('应用连接已变化。')
        return { observation: { input: 'json', adapter: row.adapter, fields:
          row.adapter === 'calendar' ? ['title','body','day (YYYY-MM-DD)'] :
            row.adapter === 'archive' ? ['title','body'] : undefined } }
      }
      let schema: unknown
      try { schema = JSON.parse(item.schema) }
      catch { throw Error('工具参数说明已失效。') }
      if (!schema || typeof schema !== 'object' || !('properties' in schema) ||
        !schema.properties || typeof schema.properties !== 'object') return { observation: { input: 'json' } }
      const required = 'required' in schema && Array.isArray(schema.required) ? schema.required : []
      const fields = Object.entries(schema.properties).map(([name, spec]) => ({
        name, type: typeof spec?.type === 'string' ? spec.type : undefined, required: required.includes(name),
      }))
      return { observation: { input: 'json', fields } }
    }),
    receipts: action('查看执行记录，不读输入、正文或连接地址。','offset?', ({ c }, a) =>
      page((c.m14?.receipts ?? []).map(({ skill, employee, at, ok, size }) => ({ skill, employee, at, ok, size })), a.offset)),
    builtin: action('安装内置工具，用 id 选择。' + localCatalog.map(item=>item.name+'='+item.id).join('、'),'id', (ctx, a) => {
      const item = localCatalog.find(item => item.id === a.id)
      if (!item) throw Error('无此内置工具。')
      return installItem(ctx, item)
    }),
    import: action('从 SKILL.md 安装或更新指令技能。更新必填 previous（从 list 读取的旧技能编号）。材料用 file=attachment 读取本轮附件，或 file 指定本公司文档编号，或 body 提供说明全文。无需 id、名称或其他字段。',
      'body? file? previous?', async (ctx, a) => installItem(ctx, parseSkill(await material(ctx, a, 16000)), a.previous)),
    catalog: action('查询配置的连接器与近期授权发现的 MCP 工具。','offset?', async (ctx, a) =>
      page((await connectors(ctx)).map(row => ({ id: row.id, name: row.label, kind: row.type, adapter: row.adapter,
        tools: fresh(ctx, row).map(t => t.name) })), a.offset)),
    probe: action('逐次授权检查连接器，MCP 返回本机允许安装的清单，两分钟内可用。','connector', async (ctx, a) => {
      const row = (await connectors(ctx)).find(r => r.id === a.connector)
      if (!row) throw Error('连接器不可用。')
      const mcp = row.type === 'mcp'
      // Lists MCP tools or checks the connection; nothing is installed or sent.
      return { observation: { staged: true }, preview: [mcp ? '请求 MCP 工具清单' : '检查连接', row.label, row.origin],
        effect: 'read',
        execute: async signal => {
          live(ctx, signal)
          if (mcp) listings.delete(ctx.ports.session ?? ctx.ports.storage)
          const reply = await callTools({ action: mcp ? 'list' : 'probe', id: row.id, key: row.key, confirm: true },
            AbortSignal.any([signal, AbortSignal.timeout(25000)]))
          live(ctx, signal)
          if (!mcp) return 'HTTP ' + reply.status + ' · ' + row.label
          const definitions: Definition[] = reply.tools.map((s: Spec) => connectorItem(row, s))
          listings.set(ctx.ports.session ?? ctx.ports.storage, { company: ctx.c.id, key: row.key, at: Date.now(), definitions })
          return '允许的工具 · ' + definitions.map(s => s.name).join('、')
        } }
    }),
    connect: action('安装预配置连接器。MCP 先探测再按名称提供 tool，替换时填 previous。','connector tool? previous?', async (ctx, a) => {
      const row = (await connectors(ctx)).find(r => r.id === a.connector)
      if (!row || (row.type === 'mcp') !== !!a.tool) throw Error('请先用技能市场 catalog 查询实际 connector 编号及已发现的工具，MCP 还须按原名填写 tool。')
      const item = a.tool ? fresh(ctx, row).find(d => d.name === a.tool) : connectorItem(row)
      if (!item) throw Error('未找到最近授权发现的工具。')
      return installItem(ctx, item, a.previous)
    }),
    rollback: action('恢复技能上一版并收回原有授权。','id', (ctx, a) => {
      const review = inspectRevision(ctx.c, lookup(ctx, a.id).id)
      review.confirm(ctx.c, true)
      // Reinstates the previous code, like an install.
      return change(ctx.draft, '回退技能并清空授权 · ' + review.after.name, [a.id, ...review.changes,
        review.after.type === 'skill' ? review.after.body : 'schema' in review.after ? review.after.schema : ''], undefined, 'authority')
    }),
    uninstall: action('卸载工具并清除授权。','id', (ctx, a) => {
      const item = lookup(ctx, a.id)
      uninstall(ctx.c, item.id)
      return change(ctx.draft, '卸载技能 · ' + item.name, [a.id], undefined, 'delete')
    }),
    grant: action('按安装目录 id 和员工名授权 allow 或收回 revoke，不新增持续使用权。','id owner mode', (ctx, a) => {
      const item = lookup(ctx, a.id)
      if (a.mode !== 'allow' && a.mode !== 'revoke') throw Error('请指定授权或撤回。')
      setGrant(ctx.c, item.id, byName(ctx.c, a.owner).id, a.mode === 'allow')
      return change(ctx.draft, (a.mode === 'allow' ? '授权' : '撤回') + ' · ' + item.name + ' · ' + a.owner, [a.id], undefined,
        a.mode === 'allow' ? 'authority' : 'local')
    }),
    export: action('下载本次对话同一员工最近十分钟的技能结果。提供 title 改为存入独立文档。','owner id title?', (ctx, a) => {
      const row = recent(ctx, a)
      if (a.title) return copy(ctx, a.title, row.text, '技能结果 · ' + a.owner)
      const name = row.file?.name ?? row.item.name + '.txt'
      return { observation: { staged: true }, preview: ['下载技能结果 · ' + name, row.text], effect: 'local', execute: async signal => {
        live(ctx, signal)
        if (recent(ctx, a) !== row) throw Error('技能结果已变更。')
        return download(name, row.text, row.file?.name.endsWith('.ics') ? 'text/calendar;charset=utf-8' : undefined)
      } }
    }),
    archive: action('将同一员工最近十分钟的技能结果交给已授权的归档工具。id 是来源技能，target 为归档工具。','owner id target title', async (ctx, a) => {
      const row = recent(ctx, a)
      if (row.file || lookup(ctx, a.target).type !== 'app') throw Error('请选择尚未归档的结果与归档应用。')
      const plan = await prepareRun(ctx, { owner: a.owner, id: a.target, body: JSON.stringify({ title: a.title, body: row.text }) }, true)
      return { ...plan, verify: async () => {
        if (recent(ctx, a) !== row) throw Error('技能结果已变更。')
      } }
    }),
    run: action('以已授权员工身份执行技能。网页无需输入，应用与 MCP 用 JSON 对象。指令默认本机组装，model=yes 调用员工模型。' + sourceHint,
      'owner id body? file? model?', prepareRun),
  },
}
