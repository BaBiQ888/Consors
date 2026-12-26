import { uid } from '../../../../shared/domain/office/model'
import { goalProjectVersion, manageGoalProject, startGoalProject } from '../../../../shared/domain/collaboration/project'
import { convene, decide } from '../../../../shared/domain/collaboration/meetings'
import { repetition } from '../../../../shared/domain/employees/operations'
import { workMarker } from '../hooks/harnessClient'
import { checkGoalProject } from '../hooks/entryClient'
import { byName, field, type Args, type CompanyDraft } from './companyTools'
import { dutyAction, type RequestDuty } from './companyFinance'
import { findProject, meetingByTitle, orderFor, type Prepared } from './companyOrders'
import { count } from './companyTeam'
import { validClockTime } from '../../../../shared/contracts/work-order'

export async function projectTool(d: CompanyDraft, args: Args, signal: AbortSignal): Promise<Prepared> {
  const c = d.company
  const title = field(args, 'title')
  if (args.action === 'list') return { observation: (c.goalProjects ?? []).filter(p => !title || p.title === title)
    .map(p => ({ title: p.title, owner: c.staff.find(s => s.id === p.owner)?.name,
      due: p.due, archived: !!p.archivedAt, files: p.files.length, revision: p.revision ?? 0 })) }
  if (!title) throw Error('缺少项目名称。')
  const changes = { due: field(args, 'due'), criteria: field(args, 'criteria') }
  let verify: Prepared['verify']
  let text: string
  if (args.action === 'create') {
    if (c.goalProjects?.some(p => p.title === title)) throw Error('项目名称已存在。')
    const owner = byName(c, field(args, 'name'))
    const goal = field(args, 'goal')
    if (!goal) throw Error('缺少项目目标。')
    startGoalProject(c, { ...changes, title, goal, owner: owner.id, material: field(args, 'material') ?? '' })
    text = '立项 · ' + title + ' · 负责人 ' + owner.name
  } else {
    const p = findProject(c, title)
    const action = args.action
    if (action === 'archive' || action === 'update') {
      verify = async active => {
        const snapshot = await checkGoalProject(c.id, p.id, active)
        if (snapshot.rows.length) throw Error('请先处理项目未结束的工作、交付或求助。')
      }
      await verify(signal)
    }
    if (action === 'archive' || action === 'reopen') {
      manageGoalProject(c, p.id, goalProjectVersion(p), action)
      text = (action === 'archive' ? '归档' : '恢复') + '项目 · ' + title
    } else {
      const owner = args.name ? byName(c, field(args, 'name')).id : p.owner
      if (!args.name && !changes.due && !changes.criteria) throw Error('请指定变更项目。')
      manageGoalProject(c, p.id, goalProjectVersion(p), { owner, due: changes.due ?? p.due,
        criteria: changes.criteria ?? p.criteria })
      text = '更新项目 · ' + title + ' · 负责人 ' + c.staff.find(s => s.id === owner)?.name
    }
  }
  // Create, update, archive and reopen only change this company's records.
  d.changes.push({ text, effect: 'local', preview: [changes.due, changes.criteria].filter(Boolean).join(' · ') })
  return { observation: { staged: text }, verify }
}

export function meetingTool(d: CompanyDraft, args: Args): Prepared {
  const c = d.company
  const title = field(args, 'title')
  if (args.action === 'list') return { observation: (c.m16?.meetings ?? []).filter(m => !title || m.title === title)
    .map(m => ({ title: m.title, members: m.members.map(s => s.name), rounds: m.rounds, limit: m.limit, calls: m.calls,
      topics: m.issues.map(i => ({ topic: i.title, closed: !!i.resolution, posts: i.posts.length })) })) }
  if (!title) throw Error('请指定会议。')
  let text: string
  if (args.action === 'create') {
    if (c.m16?.meetings.some(m => m.title === title) || !Array.isArray(args.names) || !Array.isArray(args.topics))
      throw Error('请核对会议名称、与会者和议题。')
    const members = args.names.map(n => byName(c, n).id)
    const rounds = Number(field(args, 'rounds') ?? 2)
    const limit = Number(field(args, 'limit') ?? Math.min(12, rounds * members.length * args.topics.length))
    convene(c, { title, members, topics: args.topics, rounds, limit,
      sourceName: title, source: field(args, 'material') ?? args.topics.join('。\n') + '。' })
    text = '召开会议 · ' + title + ' · ' + args.names.join('、') + ' · ' + args.topics.join('、') +
      ' · ' + rounds + ' 轮，模型发言上限 ' + limit + ' 次，每次另行核准'
  } else {
    const m = meetingByTitle(c, title)
    const i = m.issues.findIndex(issue => issue.title === args.topic)
    if (i < 0 || !args.note) throw Error('请核对会议议题和决定。')
    decide(c, m.id, i, field(args, 'note')!)
    text = '结束议题 · ' + title + ' · ' + args.topic + ' · ' + args.note
  }
  // Each paid speech is approved on its own. A closed topic cannot be reopened.
  d.changes.push({ text, effect: args.action === 'close' ? 'delete' : 'local' })
  return { observation: { staged: text } }
}

export async function scheduleTool(d: CompanyDraft, args: Args, signal: AbortSignal, request?: RequestDuty): Promise<Prepared> {
  const c = d.company
  const schedules = c.duty?.ledger?.schedules ?? []
  if (args.action === 'list') return { observation: schedules.map(p => ({ id: p.id, title: p.title,
    owner: c.staff.find(s => s.id === p.owner)?.name, next: p.next, timing: repetition(p),
    ...(p.mode === 'autonomous' ? { expires: p.expires, remaining: p.remaining, issue: p.issue } : {}) })) }
  if (args.action === 'pause' || args.action === 'resume' || args.action === 'revoke') {
    const plan = schedules.find(p => p.id === args.id)
    if (!plan) throw Error('计划未找到。')
    const op = args.action
    const label = { pause: '暂停', resume: '恢复', revoke: '撤销' }[op]
    // Pausing only narrows. Resuming lets unattended model runs start again. Revoking ends the plan for good.
    return dutyAction(request, { action: 'schedule', operation: op, id: plan.id }, [label + '计划 · ' + plan.title + ' · ' + plan.id],
      ({ pause: 'local', resume: 'authority', revoke: 'delete' } as const)[op])
  }
  const owner = byName(c, field(args, 'name'))
  const cadence = field(args, 'cadence') ?? 'daily'
  if (cadence !== 'daily' && cadence !== 'workdays' && cadence !== 'weekly') throw Error('不支持的周期。')
  const time = field(args, 'time') ?? ''
  const title = field(args, 'title')
  const goal = field(args, 'goal')
  if (!title || !goal || !validClockTime(time)) throw Error('请核对标题、时间和目标。')
  const weekday = cadence === 'weekly' ? count(args, 'weekday', 6, 0) : 0
  const times = count(args, 'count', 7)
  const id = uid()
  const { order } = await orderFor(c, { owner: owner.id, goal, material: field(args, 'material'),
    limit: args.limit ? count(args, 'limit', 24) : 24 }, signal, id)
  // No effect: the plan authorizes up to count × limit unattended model calls
  // later, which one spend bound cannot express. The owner is asked.
  const action = dutyAction(request, { action: 'schedule', operation: 'create', id,
    input: { mode: 'autonomous', engine: 'model', authorized: true, title, time, count: times, cadence, weekday, order } },
  ['创建计划 · ' + title + ' · ' + owner.name + ' · ' + repetition({ cadence, time, weekday }) + ' · ' + times + ' 次',
    '每次最多 ' + order.limit + ' 轮 · ' + order.routes[0].model + ' · ' + order.routes[0].destination,
    goal, order.source || '不带资料、私人记忆或即时扩展授权'])
  const person = JSON.stringify(owner)
  return { ...action, execute: async active => {
    if (JSON.stringify(d.company.staff.find(p => p.id === owner.id)) !== person)
      throw Error('计划参与人已变化。')
    localStorage.setItem(workMarker(c.id), '1')
    return action.execute!(active)
  } }
}
