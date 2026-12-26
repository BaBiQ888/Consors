import { isProtocol, modelEndpoint, validPrices, type Protocol } from '../../../../../shared/contracts/model-protocols'
import { profileOf } from '../../../../../shared/domain/employees/agent'
import { economical, quote } from '../../../../../shared/domain/employees/models'
import { cases, checkModel, checkTicket, steps } from '../../../../../shared/domain/quality/modelCheck'
import { modelCheck, modelConnections } from '../../../../infrastructure/transport/models'
import { currentModel, gateway } from '../pi'
import { identity, remaining } from '../../../platform/application/duty'
import { action, type BusinessModule } from './contracts'
import { byName } from '../companyTools'
import { saveText } from './projectSupport'
import type { Company } from '../../../../../shared/domain/office/model'

function history(c: Company, name: string) {
  const s = byName(c, name)
  return (c.duty?.ledger?.jobs ?? []).filter(j => j.engine === 'model' && j.owner === s.id)
    .sort((a,b) => b.updated - a.updated).slice(0,10)
    .map(({ name, status, updated, called, usage, estimate, actual }) => ({
      model: name, status, updated, called: !!called, input: usage?.input ?? null,
      output: usage?.output ?? null, estimate: estimate ?? null, actual: actual ?? null,
    }))
}
const checks: BusinessModule = { id: 30, name: '模型验收', actions: {
  inspect: action('查员工模型、可用公司额度和最近十笔回执，金额单位为百万分之一美元。', 'name', ({ c }, a) => {
    const info = gateway(byName(c, a.name))
    return { observation: { model: info?.model, remaining: remaining(c), calls: history(c, a.name), checks: steps } }
  }),
  export: action('下载员工最近十笔脱敏调用回执。', 'name', ({ c }, a) =>
    saveText('模型回执.json', JSON.stringify({ units: 'USD × 0.000001', results: history(c, a.name) }), [a.name])),
  test: action('执行一次计费模型验收，step 为 draft 通知、missing 缺资料或 verify 核查。仅发送固定样例。', 'name step', ({ c }, a) => {
    const s = byName(c, a.name)
    const info = gateway(s)
    const step = steps.find(k => k === a.step)
    if (!info || !step || !remaining(c)) throw Error('请核对员工模型、预算及样例。')
    const approval = { company: c.id, owner: s.id, profile: profileOf(s), model: info.model, step, authorized: true }
    checkTicket(approval)
    return { observation: { staged: true }, preview: ['模型验收 · ' + a.name + ' · ' + info.model + ' · ' + info.destination,
      '调用一次，可能计费', cases[step].prompt, cases[step].text],
      effect: 'spend', spend: { route: info.model, turns: 1 }, execute: async signal => {
      if (!currentModel(info)) throw Error('模型已变化。')
      const r = await checkModel(approval, modelCheck(info, identity(), c.id), signal)
      return [r.id, r.status, r.passed ? '通过' : '未通过', r.detail].join(' · ')
    } }
  }),
} }
function prices(a: Record<string,string>) {
  if (!a.input && !a.output) return null
  const value = [Number(a.input), Number(a.output)]
  if (!validPrices(value)) throw Error('需同时填写每百万输入和输出的美元报价。')
  return value
}
const registry = (signal: AbortSignal) => modelConnections({ op: 'list' }, AbortSignal.any([signal, AbortSignal.timeout(12000)]))
const models: BusinessModule = { id: 33, name: '模型中心', scope: '模型连接、报价，routes 按输入输出词元数估算模型费用和推荐', actions: {
  routes: action('查询模型路由及报价。估算费用并推荐时提供输入词元数 input 和输出词元数 output。microUSD 是百万分之一美元。没有单价不能估价，也不能宣称免费。', 'input? output?', ({ ports }, a) => {
    const routes = ports.routes ?? []
    if (!a.input && !a.output) return { observation: routes }
    const i = Number(a.input), o = Number(a.output)
    if (![i,o].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1e6) || !i && !o) throw Error('请核对预计输入与输出。')
    const best = economical(routes, i, o)?.alias
    return { observation: { input: i, output: o, best,
      notice: best ? undefined : '当前路由缺少单价，无法估价或推荐。未知费用不能按零计算。',
      estimates: routes.map(route =>
        ({ alias: route.alias, microUSD: quote(route, i, o) })) } }
  }),
  connections: action('列出本机允许管理的模型别名、协议和报价，不读取密钥。', '', async ({ signal }) => {
    const r = await registry(signal)
    return { observation: { default: r.defaultAlias, fixed: r.fixedDefault, items: r.connections.map(({ alias, model, protocol, prices }) =>
      ({ alias, model, protocol, prices })) } }
  }),
  update: action('指定已有连接并设为默认 default、移除 remove 或更新单价 prices。报价为每百万 Token 的美元数。', 'operation alias input? output?', async ({ signal }, a) => {
    const r = await registry(signal)
    const row = r.connections.find(x => x.alias === a.alias)
    const op = a.operation
    if (!row || (op !== 'default' && op !== 'remove' && op !== 'prices') || (op === 'prices' ? !r.priceUpdates || !a.input : !!(a.input || a.output)))
      throw Error('请核对操作、现有连接及单价。')
    const next = prices(a)
    return { observation: { staged: true }, preview: [({ default:'设为默认', remove:'移除', prices:'修改单价' }[op] ?? op) + ' · ' + row.alias,
      row.model + ' · ' + row.origin, ...(next ? ['输入/输出美元每百万 · ' + next.join(' / ')] : []), '影响本机其他公司，修改后须刷新页面。'],
      // Default route and prices steer cost for every company on this machine.
      effect: op === 'remove' ? 'delete' : 'authority',
      execute: active => update({ op, alias: row.alias, version: r.version, ...(next ? { prices: next } : {}) }, active) }
  }),
  connect: action('按本人指定的服务地址及模型新增或替换连接。密钥仅由本人在附件与连接授权输入。protocol 为 openai-chat、openai-responses、anthropic、gemini 或 ollama。',
    'alias model protocol baseURL input? output?', async ({ ports, signal }, a) => {
      if (!isProtocol(a.protocol)) throw Error('未知模型协议。')
      const { endpoint } = modelEndpoint(a.baseURL, a.protocol, a.model)
      const r = await registry(signal)
      const old = r.connections.find(x => x.alias === a.alias)
      const key = ports.modelKey?.() ?? ''
      if (old?.hasKey && !key) throw Error('替换已有密钥的连接需本人在独立输入框重新授权。')
      const p = prices(a)
      const entry = { alias: a.alias, model: a.model, protocol: a.protocol, baseURL: a.baseURL, key, prices: p }
      return { observation: { staged: true }, preview: [(old ? '替换' : '新增') + '本机模型连接 · ' + a.alias,
        a.protocol + ' · ' + a.model, endpoint, key ? '密钥将用于此目标，请核对完整服务地址。' : '不使用密钥',
        p ? '美元每百万 · ' + p.join(' / ') : '无报价', '影响本机其他公司，修改后须刷新页面。'],
        // Adds or replaces a model endpoint and its key.
        effect: 'authority',
        execute: async active => {
          if ((ports.modelKey?.() ?? '') !== key) throw Error('密钥已变化。')
          return update({ op: 'save', version: r.version, replace: !!old, entry }, active)
        } }
    }),
} }
type Change = { version: string } & (
  | { op: 'save'; replace: boolean; entry: { alias: string; model: string; protocol: Protocol; baseURL: string; key: string; prices: number[] | null } }
  | { op: 'default' | 'remove' | 'prices'; alias: string; prices?: number[] }
)
async function update(command: Change, signal: AbortSignal) {
  const r = await modelConnections({ ...command, approved: true }, AbortSignal.any([signal, AbortSignal.timeout(12000)]))
  const alias = command.op === 'save' ? command.entry.alias : command.alias
  const rows = r.connections.filter(row => row.alias === alias)
  const row = rows[0]
  const matches = command.op === 'remove' ? rows.length === 0 : rows.length === 1 && (
    command.op === 'default' ? r.defaultAlias === alias :
    command.op === 'prices' ? JSON.stringify(row.prices) === JSON.stringify(command.prices) :
    command.op === 'save' && row.model === command.entry.model && row.protocol === command.entry.protocol &&
      row.origin === new URL(command.entry.baseURL).origin && row.hasKey === !!command.entry.key &&
      JSON.stringify(row.prices) === JSON.stringify(command.entry.prices)
  )
  if (!r.version || r.version === command.version || !matches)
    throw Error('模型设置回执与本次操作不符，请核对连接清单。')
  return '模型设置已保存。' + (r.restart ? '请先重启本机服务，再刷新页面。' : '请刷新页面。')
}
export const connections = [checks, models]
