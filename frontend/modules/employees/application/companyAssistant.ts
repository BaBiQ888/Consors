import { assistantOwner, parseCompanyCall } from '../../../../shared/contracts/company-assistant'
import { restore, uid, type Company } from '../../../../shared/domain/office/model'
import { key55, pluginSelectionIssue } from '../../tools/application/plugins'
import { inspect, stageTool, type CompanyDraft } from './companyTools'
import { callHarness, type ModelCall } from '../../platform/application/workspace'
import { identity, remaining } from '../../platform/application/duty'
import { currentModel, gateway } from './pi'
import { automaticPairs, imported69, marker68, restrictWork } from '../hooks/harnessClient'
import { entryRoster, pendingId, rememberPending, clearPending } from '../hooks/entryConsent'
import { entryDigest } from '../hooks/entryClient'
import { employeeVersion } from './entryActor'
import { autonomousTurnLimit } from './executionPolicy'

type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export type ManagementPorts = {
  read: () => Company
  write: (edit: (company: Company) => void) => boolean
  storage: Shelf
  decide: ModelCall
  current: () => boolean
  models: string[]
  routes?: { alias: string; model: string; destination: string }[]
  defaultModel?: string
  sync: (company: Company) => Promise<void>
  dispatch: (company: Company, owner: string, goal: string, signal: AbortSignal) => Promise<string>
}
export type CompanyResult = { message: string; records: string[]; root?: string; warning?: string }
export type Proposal = {
  changes: string[]
  review: boolean
  submit: () => Promise<CompanyResult>
}
type Observation = { tool: string; value: unknown }
const stale = '公司、人员、连接或授权已变化，请重新描述需求。'

// Background billing changes while the model thinks. Include active staffing
// conflicts but never overwrite a newer receipt, queue, event or task.
function version(c: Company) {
  const ledger = c.duty?.ledger
  return JSON.stringify([c.id, c.name, c.staff, c.depts, c.layout, c.items, c.m14, c.m15, c.m17, c.m18,
    c.m21, c.m34, c.m46, c.tasks, c.projects, c.m16, ledger?.teams, ledger?.schedules,
    ledger?.jobs.filter(j => j.owner !== assistantOwner &&
      ['queued', 'budget', 'running', 'calling', 'designing'].includes(j.status)).map(j => j.id)])
}
function apply(c: Company, d: CompanyDraft, records: string[]) {
  const { staff, depts, items, m14, m15, m17, m18, m21, m34, m46 } = d.company
  Object.assign(c, { staff, depts, items, m14, m15, m17, m18, m21, m34, m46 })
  const entries = records.map(text => ({ time: Date.now(), text: ('公司助手 · ' + text).slice(0, 290) }))
  c.events = [...entries.reverse(), ...c.events].slice(0, 40)
  restore(JSON.stringify({ format: 'consors-company', version: 1, company: c }), [])
}

// Never publish the staged shelf from inside a model call. Both browser writes
// are synchronous under the workspace writer lock. Compensate a failed persist.
function commit(ports: ManagementPorts, draft: CompanyDraft, before: string | null,
  records: string[], check: () => void) {
  check()
  const key = key55(draft.company.id)
  const changed = before !== draft.shelf
  if (changed && draft.shelf !== null) ports.storage.setItem(key, draft.shelf)
  try {
    if (!ports.write(c => apply(c, draft, records))) throw Error('公司变更没有保存。')
  } catch (err) {
    if (changed && ports.storage.getItem(key) === draft.shelf) {
      if (before === null) ports.storage.removeItem(key)
      else ports.storage.setItem(key, before)
    }
    throw err
  }
  if (changed && typeof window !== 'undefined') window.dispatchEvent(new Event('consors:plugin-change'))
}

export async function planCompanyRequest(ports: ManagementPorts, goal: string, history: string[],
  signal: AbortSignal, report: (message: string) => void): Promise<Proposal> {
  if (!goal.trim() || goal.length > 1200) throw Error('请描述 1 至 1,200 字的需求。')
  const original = ports.read()
  const revision = version(original)
  const before = ports.storage.getItem(key55(original.id))
  const check = () => {
    signal.throwIfAborted()
    if (!ports.current() || version(ports.read()) !== revision ||
      ports.storage.getItem(key55(original.id)) !== before) throw Error(stale)
  }
  let draft: CompanyDraft = { company: structuredClone(original), shelf: before, changes: [] }
  const observations: Observation[] = []
  const previous = new Set<string>()
  let errors = 0
  const failed = new Set<string>()
  const target = uid()
  for (let i = 0; i < autonomousTurnLimit; i++) {
    check()
    const context = () => JSON.stringify({
      company: original.name, models: ports.models, history: history.slice(-4).map(s => s.slice(0, 600)),
      staged: draft.changes.map(r => r.text.slice(0, 180)), work: !!draft.assignment, observations,
    })
    while (observations.length > 1 && context().length > 30000) observations.shift()
    if (context().length > 30000) throw Error('查询结果过多，请缩小人员或工具范围。')
    const body = await ports.decide(assistantOwner, goal, context(), signal, 'private', target)
    check()
    let value: unknown
    try { value = JSON.parse(body) } catch { throw Error('模型没有返回结构化工具调用，未提交变更。') }
    const call = parseCompanyCall(value)
    if (call.name === 'finish' || call.name === 'clarify') {
      const message = String(call.args.message)
      if (call.name === 'clarify')
        return { changes: [], review: false, submit: async () => ({ message, records: [] }) }
      if (failed.size) throw Error('仍有操作未通过校验，未提交变更。')
      const work = draft.assignment
      const worker = work && draft.company.staff.find(s => s.id === work.owner)
      if (work && !worker) throw Error('接单员工已变化，未提交变更。')
      const changes = draft.changes.map(row => row.text)
      const review = draft.changes.some(row => row.sensitive) || !!work
      const preview = draft.changes.flatMap(row => row.preview ? [row.text, row.preview] : [row.text])
      if (work && worker) {
        const info = inspect(draft, worker, ports.models)
        if (!info.modelAvailable || !info.autonomous) throw Error('接单员工的模型或授权已变更。')
        const alias = info.model === '@default' ? ports.defaultModel : info.model
        const route = ports.routes?.find(r => r.alias === alias)
        const tools = info.extensions.filter(g => g.automatic && g.eligible).map(g => g.id)
        preview.push('派给 ' + worker.name + ' · ' + work.goal)
        if (route) preview.push('本单目标、工作说明和偏好将发送至 ' + route.model + ' · ' + route.destination)
        if (tools.length) preview.push('持续选用 · ' + tools.join('、'))
      }
      let used = false
      return {
        review, changes: preview,
        async submit() {
          if (used) throw Error('本次请求已经处理。')
          used = true
          check()
          const result: CompanyResult = { message, records: changes }
          if (changes.length) {
            commit(ports, draft, before, changes, check)
            try { await ports.sync(ports.read()) }
            catch {
              return { ...result, warning: '已保存到本公司，后台权限同步未确认，请核对在途工作。没有发起新派工。' }
            }
          }
          if (work) {
            try {
              signal.throwIfAborted()
              if (!ports.current() || version(ports.read()) !== version(draft.company) ||
                ports.storage.getItem(key55(original.id)) !== draft.shelf) throw Error(stale)
              result.root = await ports.dispatch(ports.read(), work.owner, work.goal, signal)
            } catch (err) {
              result.warning = '派工未确认。' + (err instanceof Error ? err.message : '请核对工作状态。')
            }
          }
          return result
        },
      }
    }
    const query = ['organization_list', 'capability_list', 'capability_inspect'].includes(call.name)
    const key = JSON.stringify([call.name, Object.entries(call.args).sort(), query ? draft.changes.length : null])
    if (previous.has(key)) throw Error('模型重复请求同一操作，已停止并放弃草稿。')
    previous.add(key)
    try {
      const next = stageTool(draft, call, ports.models)
      draft = next.draft
      observations.push({ tool: call.name, value: next.observation })
      failed.delete(call.name)
      report(draft.changes.at(-1)?.text ?? '正在核对人员与能力')
    } catch (error) {
      const reason = error instanceof Error ? error.message : '操作未通过校验。'
      if (++errors >= 3) throw Error(reason + ' 已放弃草稿。')
      failed.add(call.name)
      previous.delete(key)
      observations.push({ tool: call.name, value: { error: reason } })
      report('正在核对 · ' + reason)
    }
  }
  throw Error('本次处理达到上限，未提交变更。请缩小范围。')
}

// Use the same root, session, preferences, per-employee grants and receipt
// contract as a private order. The assistant cannot choose parameters for MCP.
export async function dispatchCompanyWork(c: Company, owner: string, goal: string,
  signal: AbortSignal, current: () => boolean) {
  const scope = JSON.stringify([c.id, 'private', owner, undefined])
  if (pendingId(scope)) throw Error('有接单回执待核对，请先查看该员工的工作。')
  const versionKey = employeeVersion(c, owner, 'private')
  const version = await entryDigest(JSON.stringify([scope, versionKey]))
  const id = uid()
  const session = await callHarness(c.id, { op: 'sessions', owners: [owner] }, signal)
  const sessions: { owner: string; preference?: string }[] = session?.sessions
  if (!Array.isArray(sessions) || sessions.length > 1 || sessions.some(s => s.owner !== owner))
    throw Error('无法核对员工会话。')
  const { employees, routes, grants } = entryRoster(c, [owner], [owner], automaticPairs(imported69(c)), false)
  const issue = pluginSelectionIssue(grants)
  if (issue) throw Error(issue)
  if (!current() || !versionKey || !routes[0]?.alias || grants.length > 16 || !remaining(c))
    throw Error('请核对员工授权、模型或额度。')
  signal.throwIfAborted()
  localStorage.setItem(marker68(c.id), '1')
  rememberPending(scope, id)
  const ack = await callHarness(c.id, {
    op: 'submit', id, owner, goal, engine: 'model', approved: true, source: '', employees, grants,
    routes, preferences: [{ owner, text: sessions[0]?.preference ?? '' }], limit: autonomousTurnLimit,
    origin: { kind: 'private', id: owner, version },
  }, signal)
  if (ack?.accepted !== true || ack.id !== id) throw Error('接单回执不匹配，请先核对。')
  clearPending(scope, id)
  return id
}

export function managementPorts(read: () => Company, write: ManagementPorts['write'],
  canWrite: () => boolean, decide: ModelCall): ManagementPorts {
  const company = read().id
  const model = gateway()
  const client = identity()
  if (!model) throw Error('请先连接支持工具调用的公司模型。')
  const current = () => canWrite() && read().id === company && currentModel(model) && identity() === client
  return {
    read, write, current, decide, models: model.models, storage: localStorage,
    routes: model.routes, defaultModel: model.model,
    sync: async c => {
      if (localStorage.getItem(marker68(company))) await restrictWork(c)
    },
    dispatch: (c, owner, goal, signal) => {
      const basis = version(c)
      const shelf = localStorage.getItem(key55(c.id))
      return dispatchCompanyWork(c, owner, goal, AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        () => current() && version(read()) === basis && localStorage.getItem(key55(c.id)) === shelf)
    },
  }
}
