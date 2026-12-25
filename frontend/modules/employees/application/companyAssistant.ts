import { assistantOwner, parseCompanyCall } from '../../../../shared/contracts/company-assistant'
import { restore, uid, type Company } from '../../../../shared/domain/office/model'
import { key55 } from '../../tools/application/plugins'
import { inspect, type Assignment, type CompanyDraft } from './companyTools'
import { prepareAction } from './companyActions'
import { memoryFor, dispatchCompanyWork, workSource, type Prepared } from './companyOrders'
import { sandboxGrants } from './companyOffice'
import type { RequestDuty } from './companyFinance'
import type { ModelCall } from '../../platform/application/workspace'
import { identity } from '../../platform/application/duty'
import { currentModel, gateway } from './pi'
import { marker68, restrictWork } from '../hooks/harnessClient'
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
  credential?: () => string
  request?: RequestDuty
  dispatch: (company: Company, work: Assignment, signal: AbortSignal) => Promise<string>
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
function version(c: Company, own?: Set<string>) {
  const ledger = c.duty?.ledger
  return JSON.stringify([c.id, c.name, c.staff, c.depts, c.layout, c.items, c.m14, c.m15, c.m17, c.m18,
    c.m21, c.m34, c.m46, c.hiring, c.goalProjects, c.m19, ledger?.limits, c.tasks, c.projects, c.m16, ledger?.teams, ledger?.schedules,
    ledger?.jobs.filter(j => j.owner !== assistantOwner && !own?.has(j.id) &&
      ['queued', 'budget', 'running', 'calling', 'designing'].includes(j.status)).map(j => j.id)])
}
function apply(c: Company, d: CompanyDraft, records: string[]) {
  const { staff, depts, items, m14, m15, m17, m18, m21, m34, m46, m16, m19, goalProjects, hiring } = d.company
  Object.assign(c, { staff, depts, items, m14, m15, m17, m18, m21, m34, m46, m16, m19, goalProjects, hiring })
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
  const own = new Set<string>()
  const planning = { ...ports, decide: ((owner, prompt, source, active, kind, target) =>
    ports.decide(owner, prompt, source, active, kind, target, undefined, id => own.add(id))) satisfies ModelCall }
  const revision = version(original)
  const before = ports.storage.getItem(key55(original.id))
  const check = () => {
    signal.throwIfAborted()
    if (!ports.current() || version(ports.read(), own) !== revision ||
      ports.storage.getItem(key55(original.id)) !== before) throw Error(stale)
  }
  let draft: CompanyDraft = { company: structuredClone(original), shelf: before, changes: [] }
  let effect: string | undefined
  const actions: Prepared[] = []
  const observations: Observation[] = []
  const previous = new Set<string>()
  let errors = 0
  const failed = new Map<string, string>()
  const target = uid()
  for (let i = 0; i < autonomousTurnLimit; i++) {
    check()
    const context = () => JSON.stringify({
      company: original.name, models: ports.models, now: new Date(Date.now()).toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, history: history.slice(-4).map(s => s.slice(0, 600)),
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
      if (failed.size) throw Error([...failed.values()].join(' ') + ' 未通过校验，未提交变更。')
      const work = draft.assignment
      const worker = work && draft.company.staff.find(s => s.id === work.owner)
      if (work && !worker) throw Error('接单员工已变化，未提交变更。')
      const changes = draft.changes.map(row => row.text)
      const review = draft.changes.some(row => row.sensitive) || !!work || actions.some(a => a.execute)
      const preview = draft.changes.flatMap(row => row.preview ? [row.text, row.preview] : [row.text])
      for (const action of actions) preview.push(...(action.preview ?? []))
      if (work && worker) {
        const { source } = await workSource(draft.company, work)
        preview.push('派给 ' + worker.name + ' · ' + work.goal + ' · 最多 ' + (work.limit ?? autonomousTurnLimit) + ' 轮')
        if (work.follow) preview.push('原单 ' + work.follow.id + ' · ' + (work.follow.feedback ?? '补料续办'))
        if (work.project || work.meeting) preview.push([work.project, work.meeting, work.topic].filter(Boolean).join(' · '))
        if (source) preview.push('本单资料 · ' + source)
        for (const owner of [work.owner, ...work.members ?? []]) {
          const person = draft.company.staff.find(s => s.id === owner)
          if (!person) throw Error('参与人已离岗。')
          const info = inspect(draft, person, ports.models)
          if (!info.modelAvailable || !info.autonomous) throw Error('接单员工的模型或授权已变更。')
          const alias = info.model === '@default' ? ports.defaultModel : info.model
          const route = ports.routes?.find(r => r.alias === alias)
          const tools = info.extensions.filter(g => g.automatic && g.eligible).map(g => g.id)
          if (route) preview.push(person.name + ' · 目标、工作说明和偏好将发送至 ' + route.model + ' · ' + route.destination)
          if (tools.length) preview.push(person.name + ' 持续选用 · ' + tools.join('、'))
        }
        if (work.sandbox?.length) {
          sandboxGrants(work.owner, work.sandbox)
          preview.push(worker.name + ' 仅本单可用，执行前逐次确认 · ' + work.sandbox.join('、'))
        }
        if (work.memory?.length) {
          const index = await memoryFor(draft.company, work.memory, signal)
          work.memories = index.map(({ owner, session, revision }) => ({ owner, session, revision }))
          for (const item of index) preview.push('仅授权 ' +
            draft.company.staff.find(s => s.id === item.owner)?.name + ' 使用本人记忆 · ' + item.titles.join('、'))
        }
      }
      check()
      const verifyMandate = () => {
        if (work?.mandate && (!draft.company.hiring?.some(r => r.id === work.mandate && r.supervisor === work.owner) ||
            !work.expires || work.expires <= Date.now())) throw Error('委托已失效。')
        if (draft.company.hiring?.some(r => !original.hiring?.some(x => x.id === r.id) && r.expires <= Date.now()))
          throw Error('委托期限已过。')
      }
      const binding = version(draft.company, own)
      verifyMandate()
      let used = false
      return {
        review, changes: preview,
        async submit() {
          if (used) throw Error('本次请求已经处理。')
          used = true
          check()
          for (const action of actions) await action.verify?.(signal)
          check()
          verifyMandate()
          const result: CompanyResult = { message, records: [...changes] }
          if (changes.length) {
            commit(ports, draft, before, changes, check)
            try { await ports.sync(ports.read()) }
            catch {
              return { ...result, warning: '已保存到本公司，后台权限同步未确认，请核对在途工作。没有发起新派工。' }
            }
          }
          for (const action of actions) {
            if (!action.execute) continue
            try {
              signal.throwIfAborted()
              if (!ports.current() || version(ports.read(), own) !== binding ||
                  ports.storage.getItem(key55(original.id)) !== draft.shelf) throw Error(stale)
              result.records.push(await action.execute(signal))
            } catch (error) {
              result.warning = (error instanceof Error ? error.message : '后台操作未确认。') + ' 请先核对已有回执，后续操作未执行。'
              return result
            }
          }
          if (work) {
            try {
              signal.throwIfAborted()
              if (!ports.current() || version(ports.read(), own) !== binding ||
                ports.storage.getItem(key55(original.id)) !== draft.shelf) throw Error(stale)
              result.root = await ports.dispatch(ports.read(), work, signal)
            } catch (err) {
              result.warning = '派工未确认。' + (err instanceof Error ? err.message : '请核对工作状态。')
            }
          }
          return result
        },
      }
    }
    const query = ['organization_list', 'capability_list', 'capability_inspect', 'work_list',
      'knowledge_list','office_catalog','business_report'].includes(call.name) || ['list','inspect'].includes(String(call.args.action))
    const key = JSON.stringify([call.name, Object.entries(call.args).sort(), query ? draft.changes.length : null])
    if (previous.has(key)) throw Error('模型重复请求同一操作，已停止并放弃草稿。')
    previous.add(key)
    try {
      const next = await prepareAction(draft, call, planning, signal)
      if (effect && next.draft.changes.length !== draft.changes.length)
        throw Error('请先安排组织和项目变更，再准备服务操作，以免确认内容失效。')
      check()
      if (next.plan.execute || next.plan.verify) {
        if (actions.some(a => a.execute) && next.plan.execute)
          throw Error('一次只确认一项服务操作，请拆分外发、授权或预算变更。')
        if (next.plan.execute) effect = call.name
        actions.push(next.plan)
      }
      const observation = next.plan.observation
      if (call.name === 'team_plan' && observation && typeof observation === 'object' && 'help' in observation)
        return { review: false, changes: [], submit: async () => ({
          message: String(observation.help), records: [],
        }) }
      draft = next.draft
      observations.push({ tool: call.name, value: next.plan.observation })
      failed.delete(call.name)
      report(draft.changes.at(-1)?.text ?? '正在核对人员与能力')
    } catch (error) {
      check()
      const reason = error instanceof Error ? error.message : '操作未通过校验。'
      if (++errors >= 3) throw Error(reason + ' 已放弃草稿。')
      failed.set(call.name, reason)
      previous.delete(key)
      observations.push({ tool: call.name, value: { error: reason } })
      report('正在核对 · ' + reason)
    }
  }
  throw Error('本次处理达到上限，未提交变更。请缩小范围。')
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
    dispatch: (c, work, signal) => {
      const basis = version(c)
      const shelf = localStorage.getItem(key55(c.id))
      return dispatchCompanyWork(c, work, AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        () => current() && version(read()) === basis && localStorage.getItem(key55(c.id)) === shelf)
    },
  }
}
