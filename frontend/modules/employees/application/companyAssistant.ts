import { assistantOwner, parseCompanyCall } from '../../../../shared/contracts/company-assistant'
import { restore, uid, type Company, type Save } from '../../../../shared/domain/office/model'
import { pluginStoreKey } from '../../tools/application/plugins'
import { inspect, type Assignment, type CompanyDraft } from './companyTools'
import { businessDirectory, businessFields, relatedDirectory, unknownActionKey } from './business'
import { hasKnowledgeCredential } from './companyKnowledge'
import { prepareAction } from './companyActions'
import { memoryFor, dispatchCompanyWork, workSource, type Prepared } from './companyOrders'
import { experienceFor } from './business/workplace'
import { sandboxGrants } from './companyOffice'
import type { RequestDuty } from './companyFinance'
import type { ModelCall } from '../../platform/application/workspace'
import { identity } from '../../platform/application/duty'
import { currentModel, gateway } from './pi'
import { importedGrants, workMarker, restrictWork } from '../hooks/harnessClient'
import { autonomousTurnLimit } from './executionPolicy'
import { needsConfirmation, type Effect, type Reason } from '../../../../shared/application/autonomy'
import { entryBudgetTarget } from '../../../../shared/contracts/work-status'
import type { ModelRoute } from '../../../../shared/domain/employees/models'

type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export type ManagementPorts = {
  read: () => Company
  write: (edit: (company: Company) => void) => boolean
  storage: Shelf
  decide: ModelCall
  current: () => boolean
  models: string[]
  routes?: import('../../../../shared/domain/employees/models').ModelRoute[]
  defaultModel?: string
  // The user can bind the lead for this request only. Never infer it from a name in chat.
  assignmentOwner?: string
  sync: (company: Company) => Promise<void>
  attachment?: File
  session?: object
  lifetime?: AbortSignal
  modelKey?: () => string
  inbox?: () => { items: import('../../collaboration/application/inbox').Entry[]; enabled: boolean
    mark: (items: import('../../collaboration/application/inbox').Entry[], read: boolean) => boolean
    refresh: () => Promise<number | undefined>
    toggle: () => Promise<{ message: string; enabled: boolean }> }
  cloudAuth?: () => { username: string; password: string; invite?: string }
  workspace?: { current: () => Save; save: (state: Save) => void; switchTo?: (company: Company) => boolean }
  credential?: () => string
  request?: RequestDuty
  dispatch: (company: Company, work: Assignment, signal: AbortSignal) => Promise<string>
}
export type CompanyResult = { message: string; records: string[]; root?: string; warning?: string; operation?: string }
export type Completed = { operation: string; key: string }
export type Proposal = {
  followUp?: Completed
  // Everything this run will do, shown on confirmation or kept as the record of an automatic run.
  changes: string[]
  // Why the owner must decide. Empty means the run is inside the automatic boundary.
  reasons: Reason[]
  review: boolean
  submit: () => Promise<CompanyResult>
}
type Observation = { tool: string; value: unknown; status: 'ok' | 'pending' | 'error' }

// A model call is only automatic when its route and call bound are known, so
// budget and consent can be checked. A staged row never calls a model itself.
export function declaredEffects(changes: { effect?: Effect }[], actions: Prepared[]) {
  return [
    ...changes.map(row => row.effect === 'spend' ? undefined : row.effect),
    ...actions.filter(a => a.execute).map(a => a.effect === 'spend' && !a.spend ? undefined : a.effect),
  ]
}
// The directory comes from the registered actions, never from the task text.
const directory = businessDirectory()
const stale = '公司、人员、连接或授权已变化，请重新描述需求。'

function guidance(last: Observation | undefined, duplicate: boolean) {
  if (duplicate) return '重复查询已阻止。上一次读取的结果仍然有效。若这些记录已经能回答问题，请直接用 finish 给出答案。有尚未完成的需求时，请选择其他操作。'
  if (last?.status === 'error' && last.tool.startsWith('business_execute/'))
    return '刚才的业务操作未生效。请核对该项返回的字段和用户目标，修正后重新提交该操作。新建项目或工单无法修复错误。缺少必要材料时请说明。'
  if (last?.status === 'ok' && last.tool === 'organization_list')
    return '名册只说明人员情况，尚未安排员工工作。需要员工处理时请继续核对相应业务工具。'
  if (last?.status === 'pending')
    return '本项已经列入待提交清单，不要再办一次。用户如果只要求这一项，请立即选择 finish，系统会按规则直接办理或请用户确认。仅当用户还要求其他不同操作时才继续。'
  if (last?.status === 'ok' && last.value === null)
    return '本次查询没有找到对应记录。请检查必要的前置条件，不能凭空引用尚未创建的记录。'
  if (last?.status === 'ok' && last.tool.startsWith('business_execute/'))
    return '上项操作成功。空列表表示当前没有对应记录。若已满足需求，请依据该结果调用 finish 回答。'
}

// Only publish fields covered by the version check. Preserve live sessions,
// ledger, clocks and events owned by other operations.
const managed = [
  'name','staff','depts','layout','items','tasks','projects','goalProjects','preferences','portfolio','hiring',
  'm13','m14','m15','m16','m17','m18','m19','m20','m21','m23','m24','m25','m26','m27','m34','m35','m46',
] as const satisfies readonly (keyof Company)[]

// Background billing changes while the model thinks. Include active staffing
// conflicts but never overwrite a newer receipt, queue, event or task.
export function managementRevision(c: Company, own?: Set<string>) {
  const ledger = c.duty?.ledger
  // Active teams reserve their whole membership. A new substep or call
  // inside that reservation does not invalidate a pending stop. Changes to
  // membership, status, authorization or an unrelated job still invalidate it.
  const teams = ledger?.teams?.map(({ steps, phase, calls, cached, ...binding }) => binding)
  const active = new Set(teams?.map(t => t.id))
  return JSON.stringify([c.id, c.name, managed.map(key => c[key]), ledger?.limits, teams, ledger?.schedules,
    ledger?.jobs.filter(j => j.owner !== assistantOwner && !own?.has(j.id) && !(j.teamRun && active.has(j.teamRun)) &&
      ['queued', 'budget', 'running', 'calling', 'designing'].includes(j.status)).map(j => j.id)])
}
function apply(c: Company, d: CompanyDraft, records: string[]) {
  for (const key of managed) {
    if (key in d.company) Object.assign(c, { [key]: d.company[key] })
    else delete c[key]
  }
  const entries = records.map(text => ({ time: Date.now(), text: ('公司助手 · ' + text).slice(0, 290) }))
  c.events = [...entries.reverse(), ...c.events].slice(0, 40)
  restore(JSON.stringify({ format: 'consors-company', version: 1, company: c }), [])
}

// Never publish the staged shelf from inside a model call. Both browser writes
// are synchronous under the workspace writer lock. Compensate a failed persist.
function commit(ports: ManagementPorts, draft: CompanyDraft, before: string | null,
  records: string[], check: () => void) {
  check()
  const key = pluginStoreKey(draft.company.id)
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
  signal: AbortSignal, report: (message: string) => void, completed: Completed[] = []): Promise<Proposal> {
  if (!goal.trim() || goal.length > 1200) throw Error('请描述 1 至 1,200 字的需求。')
  const original = ports.read()
  const requested = original.staff.find(s => s.id === ports.assignmentOwner)
  if (ports.assignmentOwner && (!requested || original.m17?.suspended.includes(requested.id)))
    throw Error('指定的负责人已不在岗，请重新选择。')
  function checkOwner(owner: string) {
    if (requested && owner !== requested.id)
      throw Error('请按指定的负责人安排工作，不能改派其他员工。')
  }
  const own = new Set<string>()
  const planning = { ...ports, decide: ((owner, prompt, source, active, kind, target) => {
    // Team planning can call the supervisor before an assignment exists.
    if (kind === 'staffing') checkOwner(owner)
    return ports.decide(owner, prompt, source, active, kind, target, undefined, id => own.add(id))
  }) satisfies ModelCall }
  const revision = managementRevision(original)
  const before = ports.storage.getItem(pluginStoreKey(original.id))
  const check = () => {
    signal.throwIfAborted()
    if (!ports.current() || managementRevision(ports.read(), own) !== revision ||
      ports.storage.getItem(pluginStoreKey(original.id)) !== before) throw Error(stale)
  }
  let draft: CompanyDraft = { company: structuredClone(original), shelf: before, changes: [] }
  let effect: Completed | undefined
  const actions: Prepared[] = []
  const observations: Observation[] = []
  const previous = new Set(completed.map(row => row.key))
  const queries = new Set<string>()
  let duplicate = false
  let lastRead: string | undefined
  let errors = 0
  const failed = new Map<string, string>()
  const target = uid()
  for (let i = 0; i < autonomousTurnLimit; i++) {
    check()
    const priorTool = observations.at(-1)?.tool
    // A staff lookup may precede any company operation. Keep the full
    // directory available instead of limiting it to personnel management.
    const related = observations.at(-1)?.status==='pending' ? undefined :
      priorTool === 'organization_list' ? directory :
      priorTool?.startsWith('business_execute/') ? relatedDirectory(priorTool.split('/')[1], directory) :
      priorTool && !priorTool.startsWith('business_') ? businessDirectory(priorTool) : undefined
    const context = () => JSON.stringify({
      company: original.name, completed: completed.map(row => row.operation), models: ports.models, now: new Date(Date.now()).toISOString(),
      requiredAssignment: requested && {
        name: requested.name, role: requested.role, constraint: '本次工单由指定员工负责，无法安排时请说明原因并求助。',
      },
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, history: history.slice(-4).map(s => s.slice(0, 600)),
      attachment: ports.attachment ? { bytes: ports.attachment.size, type: ports.attachment.type } : undefined,
      activeTeams: original.duty?.ledger?.teams?.slice(0, 20).map(team => ({
        id: team.id, lead: original.staff.find(s => s.id === team.lead)?.name, status: team.status,
      })),
      staged: draft.changes.map(r => r.text.slice(0, 180)), work: !!draft.assignment,
      directory: observations.length ? related : directory, observations,
      knowledgeCredential: hasKnowledgeCredential(ports.credential?.()),
      approvalRule: '是否需要本人确认由系统按每项操作登记的影响决定。工具说明里的核准或确认，指系统需要时会询问，无需你先征求同意或改用 clarify。',
      unresolved: failed.size || undefined,
      repeatedRead: duplicate ? priorTool : undefined,
      canContinue: !!effect && !draft.assignment && completed.length < 5,
      notice: draft.assignment && !failed.size
        ? '当前草稿已经包含一张待提交的工单。单独派工的需求已经准备完毕，请用 finish 提交。无需另建项目、重新派工或检查尚未提交的工单。'
        : !observations.length && completed.length
        ? '本次用户请求中的 completed 已取得回执，不能再次办理。请核对是否还有其他独立事项，需要进度时仅查询状态。'
        : guidance(observations.at(-1), duplicate),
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
        return { changes: [], reasons: [], review: false, submit: async () => ({ message, records: [] }) }
      if (failed.size) throw Error([...failed.values()].join(' ') + ' 未通过校验，未提交变更。')
      const work = draft.assignment
      const followUp = call.args.next === 'continue'
      if (followUp && (!effect || work || completed.length >= 5))
        throw Error('只有待核准的单项服务操作能续办，每个需求最多续办五次。本轮未提交。')
      const worker = work && draft.company.staff.find(s => s.id === work.owner)
      if (requested && worker?.id !== requested.id)
        throw Error('未能按指定负责人准备工单，未提交变更。请核对工作要求或重新选人。')
      if (work && !worker) throw Error('接单员工已变化，未提交变更。')
      const changes = draft.changes.map(row => row.text)
      const routes: ModelRoute[] = []
      const unresolved: Reason[] = []
      const routeOf = (alias?: string) => ports.routes?.find(r => r.alias === (alias === '@default' ? ports.defaultModel : alias))
      let budgetTarget: string | undefined
      const preview = draft.changes.flatMap(row => row.preview ? [row.text, row.preview] : [row.text])
      for (const action of actions) preview.push(...(action.preview ?? []))
      if (work && worker) {
        const { source, origin } = await workSource(draft.company, work)
        budgetTarget = entryBudgetTarget(origin)
        preview.push('派给 ' + worker.name + ' · ' + work.goal + ' · 最多 ' + (work.limit ?? autonomousTurnLimit) + ' 轮')
        if (work.members?.length)
          preview.push('协作员工 · ' + work.members.map(id => draft.company.staff.find(s => s.id === id)?.name).join('、'))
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
          if (route) {
            routes.push(route)
            preview.push(person.name + ' · 目标、工作说明和偏好将发送至 ' + route.model + ' · ' + route.destination)
          } else unresolved.push({ kind: 'unknown', text: '没有读到 ' + person.name + ' 的模型线路' })
          if (tools.length && !work.explicitOnly) preview.push(person.name + ' 持续选用 · ' + tools.join('、'))
        }
        if (work.explicitOnly) preview.push('本单不自动带入持续选用的扩展。')
        const allowed = importedGrants(draft.company)
        for (const item of work.extensions ?? []) {
          const s = draft.company.staff.find(p => p.id === item.owner)
          if (!s || !allowed.some(g => g.id === item.id && g.owners.includes(item.owner)))
            throw Error('本单所选扩展未获授权或已撤销。')
          preview.push(s.name + ' · 仅本单选用 ' + item.id)
        }
        if (work.requestedExperience?.length) {
          const selected = await experienceFor(draft.company,work.requestedExperience,signal)
          work.experience = selected.map(({ owner, session, id })=>({ owner, session, id }))
          preview.push(...selected.map(x=>x.name + ' · 仅本人本单经验 · ' + x.text))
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
      // The owner decides only outside the automatic boundary: over budget or
      // unknown cost, sending outside, deleting, or changing authority. Effects
      // come from the operations' code, never from the model.
      const live = ports.read()
      const effects = declaredEffects(draft.changes, actions)
      const reasons = [...unresolved, ...needsConfirmation(live, effects, work && {
        target: budgetTarget, turns: work.limit ?? autonomousTurnLimit, routes, defaultModel: ports.defaultModel })]
      for (const action of actions) {
        if (!action.execute || !action.spend) continue
        const route = routeOf(action.spend.route ?? ports.defaultModel)
        if (!route) reasons.push({ kind: 'unknown', text: '没有读到这项操作的模型线路' })
        reasons.push(...needsConfirmation(live, [], { target: action.spend.target, turns: action.spend.turns,
          routes: route ? [route] : [], defaultModel: ports.defaultModel }))
      }
      if (actions.some(a => a.execute && a.gesture))
        reasons.push({ kind: 'gesture', text: '浏览器只允许你亲自点一下才能打开窗口或打印' })
      const distinct = reasons.filter((r, i) => reasons.findIndex(x => x.kind === r.kind && x.text === r.text) === i)
      const review = distinct.length > 0
      const verifyMandate = () => {
        if (work?.mandate && (!draft.company.hiring?.some(r => r.id === work.mandate && r.supervisor === work.owner) ||
            !work.expires || work.expires <= Date.now())) throw Error('委托已失效。')
        if (draft.company.hiring?.some(r => !original.hiring?.some(x => x.id === r.id) && r.expires <= Date.now()))
          throw Error('委托期限已过。')
      }
      const binding = managementRevision(draft.company, own)
      verifyMandate()
      let used = false
      return {
        review, reasons: distinct, changes: preview, followUp: followUp ? effect : undefined,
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
              if (!ports.current() || managementRevision(ports.read(), own) !== binding ||
                  ports.storage.getItem(pluginStoreKey(original.id)) !== draft.shelf) throw Error(stale)
              result.records.push(await action.execute(signal))
              // Execution may return private source, files or employee text.
              // Keep only the name of the acknowledged action in future turns.
              result.operation = effect?.operation
            } catch (error) {
              result.warning = (error instanceof Error ? error.message : '后台操作未确认。') + ' 请先核对已有回执，后续操作未执行。'
              return result
            }
          }
          if (work) {
            try {
              for (const action of actions) await action.verify?.(signal)
              signal.throwIfAborted()
              if (!ports.current() || managementRevision(ports.read(), own) !== binding ||
                ports.storage.getItem(pluginStoreKey(original.id)) !== draft.shelf) throw Error(stale)
              result.root = await ports.dispatch(ports.read(), work, signal)
            } catch (err) {
              result.warning = '派工未确认。' + (err instanceof Error ? err.message : '请核对工作状态。')
            }
          }
          return result
        },
      }
    }
    const operation = call.name === 'business_execute' ? [call.name, call.args.module, call.args.action].join('/') : call.name
    const args = { ...call.args }
    if (call.name === 'business_execute') {
      try { args.input = JSON.stringify(Object.entries(JSON.parse(String(args.input ?? '{}'))).sort()) }
      catch { /* The handler will report invalid JSON to the model. */ }
    }
    const key = JSON.stringify([operation, Object.entries(args).sort()])
    const query = key + '/' + draft.changes.length
    if (previous.has(key) || queries.has(query)) {
      // A redundant read is never executed twice. Allow the model to answer
      // from the last observation, once. Duplicate writes remain terminal.
      if (!duplicate && !previous.has(key) && lastRead === query) {
        duplicate = true
        continue
      }
      throw Error('模型重复请求同一操作，已停止并放弃草稿。')
    }
    duplicate = false
    lastRead = undefined
    try {
      const next = await prepareAction(draft, call, planning, signal)
      if (next.draft.assignment) {
        checkOwner(next.draft.assignment.owner)
        // Reject a stale or guessed grant before it becomes a pending order.
        // Recheck at review time as permissions can change between turns.
        const selected = next.draft.assignment.extensions
        if (selected?.length) {
          const allowed = importedGrants(next.draft.company)
          if (selected.some(item => !allowed.some(g => g.id === item.id && g.owners.includes(item.owner))))
            throw Error('本单扩展未获授权或编号有误。请用工具授权目录的 available 核对该员工可选的完整编号，保留类型前缀，不可用安装编号或名称替代。')
        }
      }
      if (effect && next.draft.changes.length !== draft.changes.length)
        throw Error('请先安排组织和项目变更，再准备服务操作，以免确认内容失效。')
      check()
      if (next.plan.execute || next.plan.verify || next.plan.preview?.length) {
        if (actions.some(a => a.execute) && next.plan.execute)
          throw Error('一次只办理一项服务操作，请拆成几次请求。')
        if (next.plan.execute) effect = { operation, key }
        actions.push(next.plan)
      }
      const pending = !!next.plan.execute || next.draft.changes.length !== draft.changes.length ||
        (!draft.assignment && !!next.draft.assignment)
      if (pending) previous.add(key)
      else {
        queries.add(query)
        lastRead = query
      }
      const observation = next.plan.observation
      if (call.name === 'team_plan' && observation && typeof observation === 'object' && 'help' in observation)
        return { review: false, reasons: [], changes: [], submit: async () => ({
          message: String(observation.help), records: [],
        }) }
      draft = next.draft
      observations.push({ tool: operation, value: next.plan.observation,
        status: pending ? 'pending' : 'ok' })
      failed.delete(operation)
      if (call.name === 'business_execute') {
        const unknown = unknownActionKey(call.args)
        if (unknown) failed.delete(unknown)
      }
      report(draft.changes.at(-1)?.text ?? '正在核对业务操作')
    } catch (error) {
      check()
      const reason = error instanceof Error ? error.message : '操作未通过校验。'
      if (++errors >= 3) throw Error(reason + ' 已放弃草稿。')
      const fields = call.name === 'business_execute' ? businessFields(call.args) : undefined
      const unknown = call.name === 'business_execute' && !fields ? unknownActionKey(call.args) : undefined
      failed.set(unknown ?? operation, reason)
      observations.push({ tool: operation, value: { error: reason, fields }, status: 'error' })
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
      if (localStorage.getItem(workMarker(company))) await restrictWork(c)
    },
    dispatch: (c, work, signal) => {
      const basis = managementRevision(c)
      const shelf = localStorage.getItem(pluginStoreKey(c.id))
      return dispatchCompanyWork(c, work, AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        () => current() && managementRevision(read()) === basis && localStorage.getItem(pluginStoreKey(c.id)) === shelf)
    },
  }
}
