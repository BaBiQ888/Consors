import { taskMaterialId } from '../../../../shared/domain/projects/documents'
import { transition } from '../../../../shared/domain/office/tasks'
import { uid, type Company } from '../../../../shared/domain/office/model'
import { goalProjectVersion, type GoalProject } from '../../../../shared/domain/collaboration/project'
import { entryBudgetTarget, validWorkOrigin } from '../../../../shared/contracts/work-status'
import type { WorkOrigin } from '../../../../shared/contracts/handoff'
import { validMemoryIndex } from '../../../../shared/contracts/memory'
import { topicSource } from '../../collaboration/application/entryNotes'
import { callHarness } from '../../platform/application/workspace'
import { remaining } from '../../platform/application/duty'
import { pluginSelectionIssue } from '../../tools/application/plugins'
import { acceptedOrder, automaticPairs, importedGrants, workMarker, phaseLabels, type WorkJob, type SessionView } from '../hooks/harnessClient'
import { orderInputIssue } from '../../../../shared/contracts/work-order'
import { clearPending, entryRoster, pendingId, rememberPending, type EntryOrder } from '../hooks/entryConsent'
import { entryDigest, readEntry, updateEntry } from '../hooks/entryClient'
import { readWait, sendEvidence, validEvidence } from '../hooks/entryFeedback'
import { employeeVersion } from './entryActor'
import { autonomousTurnLimit } from './executionPolicy'
import type { Effect } from '../../../../shared/application/autonomy'
import { checkSandbox, sandboxGrants } from './companyOffice'
import { byName, field, type Args, type Assignment, type CompanyDraft } from './companyTools'

export type Prepared = {
  observation: unknown
  preview?: string[]
  // What execute does, fixed in code by the handler. Missing means ask.
  effect?: Effect
  // For a model call made by execute: the route and call bound to check budget and consent.
  spend?: { route?: string; turns: number; target?: string }
  // The browser only opens a window or print dialog from a click, so the owner presses it.
  gesture?: boolean
  execute?: (signal: AbortSignal) => Promise<string>
  verify?: (signal: AbortSignal) => Promise<void>
}
export type Order = Pick<WorkJob, 'id' | 'owner' | 'phase' | 'origin' | 'team' | 'updated' | 'continuedBy' | 'reworkOf'> &
  { review?: 'accepted' | 'returned' }

export function findProject(c: Company, title?: string): GoalProject {
  const matching = c.goalProjects?.filter(p => p.title === title)
  if (matching?.length !== 1) throw Error('请提供当前公司唯一的目标项目名称。')
  return matching[0]
}

export function meetingByTitle(c: Company, title?: string) {
  const matching = c.m16?.meetings.filter(p => p.title === title)
  if (matching?.length !== 1) throw Error('请提供唯一的会议名称。')
  return matching[0]
}

export async function companyOrders(c: Company, signal: AbortSignal) {
  const response = await callHarness(c.id, { op: 'companyOrders' }, signal)
  const rows: Order[] = response?.orders
  if (response?.version !== 1 || !Array.isArray(rows) || rows.length > 32 ||
      !rows.every(row => row && /^[a-zA-Z0-9_-]{1,64}$/.test(row.id) && Object.hasOwn(phaseLabels, row.phase) &&
        Array.isArray(row.team) && row.team.includes(row.owner) && (!row.origin || validWorkOrigin(row.origin))))
    throw Error('工作清单未确认，请刷新本机服务。')
  return rows
}
// Team deliveries are stored in the company, not the autonomous order
// service. A namespaced reference cannot collide with a service order id.
function teamDeliveries(c: Company) {
  return (c.m13?.runs ?? []).flatMap(run => {
    if (run.status !== 'review') return []
    const task = c.tasks.find(t => t.id === run.id && t.owner === run.lead)
    if (!task?.work?.body || task.work.attempt !== run.id || !['review','done'].includes(task.state)) return []
    return [{ id: taskMaterialId(task), task, updated: run.ended }]
  })
}

export function orderSummary(c: Company, orders: Order[], args: Args) {
  const project = args.project ? findProject(c, field(args, 'project')) : undefined
  const person = args.name ? byName(c, field(args, 'name')) : undefined
  const remote = orders.filter(item => (!project || item.origin?.id === project.id) && (!person || item.team.includes(person.id)))
    .map(row => ({
      id: row.id, updated: row.updated, owner: c.staff.find(s => s.id === row.owner)?.name, state: phaseLabels[row.phase],
      project: c.goalProjects?.find(p => p.id === row.origin?.id)?.title,
      meeting: c.m16?.meetings.find(m => m.id === row.origin?.id)?.title,
      kind: row.origin?.kind, review: row.review, continuedBy: row.continuedBy, reworkOf: row.reworkOf,
    }))
  if (project) return remote
  const local = teamDeliveries(c)
    .filter(({ task }) => !person || task.owner === person.id)
    .map(({ id, task, updated }) => ({
      id, updated, kind: '本机团队交付', version: task.round, owner: c.staff.find(s => s.id === task.owner)?.name,
      title: task.title, state: task.state === 'done' ? '已验收' : '待验收',
      checklist: c.m27?.links.find(row => row.task===task.id)?.version,
      review: task.state === 'done' ? 'accepted' : undefined,
    }))
  return [...remote, ...local]
}

function sourceOf(c: Company, work: Assignment) {
  const { owner, members = [], project, meeting, follow } = work
  let origin: WorkOrigin = { kind: 'private', id: owner }
  let key = employeeVersion(c, owner, 'private')
  let source = work.material ?? ''
  if (project) {
    const row = findProject(c, project)
    if (row.archivedAt || row.owner !== owner) throw Error('项目已归档或负责人不符。')
    origin = { kind: 'team', id: row.id }
    key = goalProjectVersion(row)
    source = [row.goal, row.criteria && '验收条件 · ' + row.criteria, row.due && '截止日期 · ' + row.due, row.material, source].filter(Boolean).join('\n')
  } else if (meeting) {
    const m = meetingByTitle(c, meeting)
    const ctx = topicSource(c, m, m.issues.findIndex(t => t.title === work.topic))
    if (ctx.blocked || [owner, ...members].some(id => !ctx.members.includes(id)))
      throw Error('请核对议题状态、参会人员和会议发言权限。')
    origin = ctx.origin
    key = ctx.versionKey
    source = [ctx.material, source].filter(Boolean).join('\n')
  } else if (follow && ['mission', 'delegate'].includes(follow.origin.kind)) {
    origin = { kind: follow.origin.kind, id: owner }
    key = employeeVersion(c, owner, origin.kind)
  }
  if (!key || source.length > 12000) throw Error('负责人已变化或合并资料超过 12,000 字。')
  const scope = JSON.stringify([c.id, origin.kind, origin.id, origin.topic])
  return { origin, key, scope, source }
}

export async function workSource(c: Company, work: Assignment) {
  const { origin, key, scope, source } = sourceOf(c, work)
  const version = await entryDigest(JSON.stringify([scope, key]))
  if (work.follow && work.follow.origin.version !== version)
    throw Error('原工作来源已变化，不能沿用旧单，请重新授权。')
  return { origin: { ...origin, version }, scope, source }
}

async function exactEntry(c: Company, id: string, signal: AbortSignal) {
  const row = (await companyOrders(c, signal)).find(r => r.id === id)
  if (!row?.origin?.version) throw Error('请指定一个有来源版本的工单。')
  const item = (await readEntry(c.id, row.origin, { id, signal })).items[0]
  if (!item || item.owner !== row.owner || item.origin.version !== row.origin.version || item.updated !== row.updated)
    throw Error('原单正在变化，请重新核对。')
  return item
}

export async function acceptedWork(c: Company, id: string, signal: AbortSignal) {
  const item = await exactEntry(c, id, signal)
  if (item.review?.decision !== 'accepted' || !item.deliveryVersion || item.truncated || !item.result)
    throw Error('只允许交付已验收、正文完整的版本。')
  return { title: item.goal.slice(0, 120), body: item.result, version: item.deliveryVersion }
}

export async function intervene(c: Company, args: Args, signal: AbortSignal): Promise<Prepared> {
  const id = field(args, 'id')!
  const item = await exactEntry(c, id, signal)
  if (args.action === 'evidence') {
    const text = field(args, 'evidence') ?? ''
    if (!validEvidence(text)) throw Error('请提供要补充的证据。')
    const wait = await readWait(c.id, item, signal)
    const event = uid()
    // No effect: evidence should come from the owner, but this text comes from
    // the assistant's arguments. The owner is asked.
    return { observation: { id, staged: true }, preview: ['补充资料 · ' + id, wait.reason, text],
      execute: async active => {
        await sendEvidence(c.id, item, wait, event, text, active)
        return '已补充资料 · ' + id
      } }
  }
  const { attention, origin } = item
  const resolving = args.action === 'resolve'
  if (!attention || attention.phase !== (resolving ? 'uncertain' : 'approval') || args.evidence)
    throw Error('请核对当前等待项。未知结果不得重新批准。')
  const receipt = await callHarness(c.id, { op: 'entryPending', id, origin }, signal)
  const pending: WorkJob['pending'] = receipt?.pending
  if (!pending?.id || !pending.name || !pending.args || receipt.root !== id ||
      receipt.id !== attention.id || receipt.owner !== attention.owner || receipt.phase !== attention.phase ||
      (!resolving && args.action === 'allow' && (pending.error || !pending.destination)))
    throw Error('原操作已变化或没有可核对的目标。')
  const label = (resolving ? '我已核对结果，结束且不重发' : args.action === 'allow' ? '批准本次调用' : '拒绝本次调用') + ' · ' + id
  // Allowing releases a held call to its destination. Denying is the owner's
  // approval decision and cannot be taken back. Resolving is the owner's
  // statement about an uncertain result.
  return { observation: { id, staged: true }, preview: [label, pending.name,
    JSON.stringify(pending.destination ?? pending.error ?? ''), JSON.stringify(pending.args)],
    effect: args.action === 'allow' && !resolving ? 'external' : 'authority',
    execute: async active => {
      const action = resolving ? { op: 'resolve', approved: true } : { op: 'confirm', allow: args.action === 'allow' }
      const ack = await callHarness(c.id, { ...action, origin, root: id, id: attention.id, call: pending.id }, active)
      if (ack?.accepted !== true || ack.call !== pending.id || ack.id !== attention.id)
        throw Error('回执未确认，请先核对原单。')
      return label
    } }
}

export async function followWork(d: CompanyDraft, args: Args, signal: AbortSignal): Promise<Prepared> {
  const c = d.company
  const ref = field(args, 'id')!
  if (ref.startsWith('task:')) {
    const task = teamDeliveries(c).find(row => row.id === ref)?.task
    if (field(args, 'action') !== 'accept' || args.feedback || args.material ||
        task?.state !== 'review' || !task.work?.body)
      throw Error('请查找尚待验收的本机团队交付，只能提交给本人核准。')
    // The draft is revision-bound to the original company, including the
    // full task and team records. Never send the manuscript to the model.
    const body = task.work.body
    transition(c, task, 'accept', Date.now())
    d.changes.push({ text: '验收团队交付 · ' + task.title, preview: body, effect: 'approval' })
    return { observation: { staged: true, id: ref } }
  }
  const item = await exactEntry(c, ref, signal)
  const { origin, owner, goal, deliveryVersion: version, result, id } = item
  const action = field(args, 'action')
  if (action === 'accept' || action === 'stop') {
    if (action === 'accept' ? !version || !!item.review || item.truncated || !result : !item.open)
      throw Error('工作状态不支持本次处理。')
    const text = (action === 'accept' ? '验收交付' : '停止工作') + ' · ' + id
    // Acceptance cannot be withdrawn and is the owner's call. Stopping cannot be undone.
    return {
      observation: { staged: true, id }, preview: [text, goal, ...(action === 'accept' ? [result] : [])],
      effect: action === 'accept' ? 'approval' : 'delete',
      execute: async active => {
        await updateEntry(c.id, item, action, active)
        return text
      },
    }
  }
  if (d.assignment) throw Error('本次已有待派工作。')
  const feedback = field(args, 'feedback')
  const material = field(args, 'material')
  if (action === 'rework' ? !feedback || !version || !!item.review || !!material :
    !material || !!feedback || item.phase !== 'help' || !!item.continuedBy)
    throw Error('请核对返工反馈、补充资料和原单状态。')
  const project = c.goalProjects?.find(p => p.id === origin.id)
  const meeting = c.m16?.meetings.find(m => m.id === origin.id)
  const work: Assignment = {
    owner, goal, material, project: project?.title, meeting: meeting?.title,
    topic: meeting?.issues[origin.topic ?? -1]?.title, follow: { id, feedback, version, origin },
  }
  await workSource(c, work)
  d.assignment = work
  return { observation: { staged: true, id } }
}

async function sessionsFor(c: Company, ids: string[], signal: AbortSignal) {
  const answer = await callHarness(c.id, { op: 'sessions', owners: ids }, signal)
  const sessions: SessionView[] = answer?.sessions
  if (!Array.isArray(sessions) || new Set(sessions.map(s => s.owner)).size !== sessions.length ||
      sessions.some(s => !ids.includes(s.owner) || (s.preference !== undefined &&
        (typeof s.preference !== 'string' || s.preference.length > 400))))
    throw Error('无法核对员工会话。')
  return sessions
}

export async function memoryFor(c: Company, owners: string[], signal: AbortSignal) {
  const sessions = await sessionsFor(c, owners, signal)
  const members = owners.map(owner => {
    const session = sessions.find(s => s.owner === owner)?.id
    if (!session) throw Error('尚无该员工的个人会话。')
    return { owner, session }
  })
  const response = await callHarness(c.id, { op: 'memoryIndex', members }, signal)
  if (!validMemoryIndex(response, members)) throw Error('记忆索引已变化。')
  const items: { owner: string; session: string; revision: string; titles: string[] }[] = response.items
  if (items.some(item => !item.titles.length)) throw Error('该员工尚无获准的个人记忆。')
  return items
}

export async function orderFor(c: Company, work: Assignment, signal: AbortSignal, scheduled?: string) {
  const { owner, members = [], goal, sandbox = [] } = work
  const ids = [owner, ...members]
  const { origin, scope, source } = await workSource(c, work)
  const sessions = await sessionsFor(c, ids, signal)
  if (sandbox.length) await checkSandbox(c.id, sandbox, signal)
  const available = scheduled ? [] : importedGrants(c)
  const permissions = work.explicitOnly ? [] : automaticPairs(available)
  for (const { id, owner } of work.extensions ?? []) {
    if (!ids.includes(owner) || !available.some(g => g.id === id && g.owners.includes(owner)))
      throw Error('本单选用的工具未获授权或已撤销。')
    permissions.push(JSON.stringify([id,owner]))
  }
  const { employees, routes, grants } = entryRoster(c, ids, ids, permissions, !!scheduled)
  grants.push(...sandboxGrants(owner, sandbox))
  const issue = pluginSelectionIssue(grants)
  if (issue) throw Error(issue)
  const inputIssue = orderInputIssue({ goal, source, grants: grants.length })
  if (inputIssue) throw Error(inputIssue)
  if (employees.length !== ids.length || routes.some(r => !r.alias) ||
    !remaining(c, scheduled ?? entryBudgetTarget(origin))) throw Error('请核对员工授权、模型或额度。')
  const id = scheduled ?? uid()
  const order: EntryOrder = {
    id, owner, goal, source, engine: 'model', approved: true, employees, grants, routes,
    limit: work.limit ?? autonomousTurnLimit,
    preferences: ids.map(owner => ({ owner, text: sessions.find(s => s.owner === owner)?.preference ?? '' })),
    origin: scheduled ? { kind: 'schedule', id } : origin,
    ...(work.experience ? { experience:work.experience } : {}),
    ...(work.memories ? { memories: work.memories } : {}),
  }
  return { order, scope }
}

export async function dispatchCompanyWork(c: Company, work: Assignment, signal: AbortSignal, current: () => boolean) {
  const { order, scope } = await orderFor(c, work, signal)
  if (pendingId(scope)) throw Error('有接单回执待核对，请先查看该员工的工作。')
  const { follow } = work
  const action = !follow ? { op: 'submit' } : follow.feedback
    ? { op: 'rework', reworkOf: follow.id, deliveryVersion: follow.version, feedback: follow.feedback }
    : { op: 'continue', continuedFrom: follow.id }
  signal.throwIfAborted()
  if (!current() || (work.expires && work.expires <= Date.now())) throw Error('派工授权已变化或过期。')
  localStorage.setItem(workMarker(c.id), '1')
  rememberPending(scope, order.id)
  const command = { ...order, ...action }
  acceptedOrder(command, await callHarness(c.id, command, signal))
  clearPending(scope, order.id)
  return order.id
}
