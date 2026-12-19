import { personality, personalities } from '../office/people'
import { occupiedBy } from '../office/people'
import {
  approve,
  currentVersion,
  headline,
  initReview,
  activePreference,
  openings,
  validReview,
  type Review,
} from '../projects/review'
export { headline } from '../projects/review'
import type { Company, Staff } from '../office/model'
import { scriptedSpeech } from '../office/sessions'
import { log, uid, staffRecord } from '../office/journal'
import type { Usage } from '../platform/work'

export const roles = ['secretary', 'lead', 'editor', 'designer'] as const
export type Role = (typeof roles)[number]
export const duties = { secretary: '秘书', lead: '主管', editor: '编辑', designer: '设计师' }
export type Members = Record<Role, Pick<Staff, 'id' | 'name' | 'look' | 'dept'>>
export type Route = 'feature' | 'story'
export const routes = { feature: '功能拆解', story: '用户故事' }
export const stages = {
  meeting: '讨论中',
  decision: '待决策',
  writing: '撰稿中',
  designing: '设计中',
  failed: '执行中断',
  review: '待验收',
  archived: '已完成',
  cancelled: '已取消',
}
type Post = { by: Role | 'CEO'; text: string; time: number; model?: string; usage?: Usage }
export const turnTime = 30000
export type Question = { message: string; target: Role | 'all'; challenge: boolean }
type Job = {
  id: string
  input: string
  owner: string
  attempts: number
  finished?: number
  output?: string
}
export type Decision = {
  route: Route
  reason: string
  evidence: string
  time: number
  waivedCase?: boolean
}
export type Project = {
  id: string
  title: string
  goal: string
  due: string
  members: Members
  created: number
  sourceName: string
  brief: string
  stage: keyof typeof stages
  round: number
  limit: number
  next: number
  posts: Post[]
  reply?: { by: Role; id: string; model: string }
  decision?: Decision
  tasks?: { editor: Job; designer: Job }
  review?: Review
  preference?: string
  attempt?: string
  engine?: string
  usage?: Usage
  error?: string
}
export const sampleTitle = '让灵感走到首稿'
export const sampleGoal =
  '为我们的 Agent 平台准备一篇公众号首发文章，附封面。让第一次使用的编辑读懂从采访到初稿的流程，先给我审核。'
export const sampleMaterial = `# Consors 产品手册 · 示例资料
在 Consors 的办公室里，编辑能把一份采访记录交给助手，整理出附有原文行号的要点。
在这个案例（虚构演示）中，编辑小言一度找不到采访里的关键引语，后来沿着摘录的行号找回了上下文。
团队可以在选题会上比较两种开场方式，再由负责人确认方向。
当编辑交出标题和正文后，设计师会根据同一份稿件制作封面。
文章与封面留在工作室，只有本人能决定是否另行发布。`

export const meeting = (p: Project) => p.stage === 'meeting' || p.stage === 'decision'
export const running = (p: Project) =>
  meeting(p) || p.stage === 'writing' || p.stage === 'designing' || p.stage === 'failed'
export function participant(p: Project, id: string) {
  return roles.find((k) => p.members[k].id === id)
}
export function reserved(c: Company, id: string) {
  const activeTeam = c.duty?.ledger?.teams?.find((t) => t.members.includes(id))
  if (activeTeam) return { id: activeTeam.id, teamRun: true as const }
  return c.projects?.find(
    (p) =>
      (running(p) && participant(p, id)) ||
      (p.review?.pending && !p.review.pending.error && p.members.editor.id === id),
  )
}
export function occupation(c: Company, id: string) {
  const p = reserved(c, id)
  if (!p) return ''
  if ('teamRun' in p) return '团队协作中'
  if (p.review?.pending) return '修改中'
  const k = participant(p, id)!
  if (meeting(p)) return p.stage === 'decision' ? '待决策' : '开会中'
  if (p.stage === 'failed') return '待恢复'
  if (k === 'designer') return p.stage === 'writing' ? '等正文' : '绘制封面'
  if (k === 'editor') return p.stage === 'writing' ? '撰稿中' : '已交接'
  return k === 'lead' ? '跟进交付' : '跟进项目'
}
export function snapshot(c: Company, ids: Record<Role, string>): Members {
  if (c.projects?.some(meeting)) throw Error('会议室正在使用，请先处理当前选题会')
  if (new Set(roles.map((k) => ids[k])).size !== 4) throw Error('四个分工需要不同的员工')
  const members = {} as Members
  for (const k of roles) {
    const s = c.staff.find((y) => y.id === ids[k])
    if (!s) throw Error('请选择四名本公司的员工')
    if (reserved(c, s.id) || c.tasks.some((t) => occupiedBy(t, s.id)))
      throw Error(s.name + ' 已有任务，请先完成或更换成员')
    members[k] = { id: s.id, name: s.name, look: s.look, dept: s.dept }
  }
  if (members.editor.dept === members.designer.dept) throw Error('请从不同部门选出编辑和设计师')
  return members
}
function post(p: Project, by: Post['by'], text: string, time: number) {
  p.posts.push({ by, text, time })
}
export function excerpts(brief: string) {
  return brief
    .split('\n')
    .filter((line) => /^- .+ 〔第 \d+ 行〕$/.test(line))
    .map((s) => s.slice(2))
}
export function requiresCase(p: Project) {
  return (
    /真实(?:的|用户|客户|落地|使用|业务){0,2}(?:案例|故事|经历)/.test(p.goal) &&
    !/(?:无需|不需要|不要|不必|不用).{0,5}真实/.test(p.goal)
  )
}
export function insufficientEvidence(value: string) {
  // Negative statements also occur as field values, e.g. “真实案例：无”。
  return (
    /虚构|演示案例|模拟案例|编造|假设案例|待(?:补|确认|核实|提供)/.test(value) ||
    /(?:缺少|缺乏|暂无|尚无|没有|未获|未提供|不含|无可用).{0,8}(?:案例|授权|出处|来源|证据)/.test(
      value,
    ) ||
    /无(?:真实)?(?:用户|客户)?(?:案例|授权|出处|来源|证据)/.test(value) ||
    /(?:案例|授权|出处|来源|证据)\s*[:：]?\s*(?:[暂尚仍]?未(?:提供|收到|确认|核实|取得|获得)|暂无|缺失|无(?:[\s，。；！？]|$))/.test(
      value,
    )
  )
}
export function cases(p: Project) {
  return excerpts(p.brief)
    .filter(
      (s) => /案例|访谈|采访对象|试用者|亲历/.test(s) && !/没有|未获|待补|缺少|暂无|尚无/.test(s),
    )
    .filter((s) => s.length <= 800 && (!requiresCase(p) || !insufficientEvidence(s)))
}
export function excerpt(p: Project) {
  const lines = excerpts(p.brief)
  const line = lines.find((s) => !cases(p).includes(s)) || lines[0] || p.title
  return line.length > 75 ? line.slice(0, 72) + '…' : line
}
export type Plan = {
  skipPreference?: boolean
  title: string
  goal: string
  due: string
  limit: number
  ids: Record<Role, string>
}
export function startMeeting(
  c: Company,
  plan: Plan,
  id: string,
  sourceName: string,
  brief: string,
  now: number,
) {
  if (c.projects?.some((o) => o.id === id)) throw Error('项目已经立项')
  const members = snapshot(c, plan.ids)
  const p: Project = {
    id,
    members,
    title: plan.title.trim(),
    goal: plan.goal.trim(),
    due: plan.due.trim(),
    limit: plan.limit,
    stage: 'meeting',
    round: 0,
    created: now,
    next: now,
    sourceName,
    brief,
    posts: [],
  }
  if (!validBase(p) || !excerpts(brief).length)
    throw Error('请检查项目标题、目标、截止时间和可摘录的资料')
  const { lead, editor, designer } = members
  post(
    p,
    'secretary',
    '已登记「' +
      p.title +
      '」，交给' +
      lead.name +
      '负责。' +
      p.due +
      '前提交正文和封面，只送审，不发布。',
    now,
  )
  post(
    p,
    'lead',
    editor.name +
      '负责正文，' +
      designer.name +
      '根据定稿标题制作封面。我来核对交接。先讨论用什么开场。',
    now,
  )
  const pref = activePreference(c, editor.dept)
  if (pref && !plan.skipPreference) {
    p.preference = pref.id
    post(
      p,
      'secretary',
      '本次采用' +
        editor.dept +
        '已确认的「' +
        openings[pref.style] +
        '」，只沿用写法，不带入旧项目的素材。',
      now,
    )
  }
  scriptedSpeech(c, members.secretary.id, `m3-${p.id}-0`)
  scriptedSpeech(c, members.lead.id, `m3-${p.id}-1`)
  ;(c.projects ??= []).unshift(p)
  log(c, members.secretary.name + ' 召集了「' + p.title + '」选题会')
  nextRound(c, p, now)
  return p
}
export function pauseMeeting(c: Company, p: Project, now: number) {
  if (p.stage !== 'meeting' || p.reply) return
  p.stage = 'decision'
  post(
    p,
    'lead',
    (p.round === p.limit ? '已到讨论上限。' : '讨论已提前结束。') +
      '两个方案都保留，请 CEO 确定方向后再派工。',
    now,
  )
  log(c, '「' + p.title + '」等待 CEO 拍板')
}
export function nextRound(c: Company, p: Project, now: number) {
  if (p.stage !== 'meeting' || p.reply || p.round >= p.limit) return
  const first = p.posts.length
  p.round++
  p.next = now + turnTime
  const evidence = cases(p)[0]
  if (p.round === 1) {
    if (requiresCase(p) && !evidence)
      post(
        p,
        'secretary',
        '目标要求真实案例，摘录里没有可核对的候选。请补充使用场景、结果和出处，或明确改为只介绍功能。',
        now,
      )
    post(p, 'editor', '我建议先讲功能，读者可以直接照着做。依据是“' + excerpt(p) + '”。', now)
    post(
      p,
      'designer',
      '我想从用户遇到的困难切入，封面突出人物。' +
        (evidence
          ? '可以核对这条材料。“' + evidence.slice(0, 85) + '”'
          : '目前没找到明确案例，需要 CEO 补充依据。'),
      now,
    )
  } else if (p.round === 2) {
    post(p, 'lead', '功能开场便于快速理解，故事开场更容易引起共鸣。请分别说明风险。', now)
    post(
      p,
      'editor',
      '故事必须能回溯到原始材料。' +
        (evidence ? '即使有案例，也要区分演示情境与真实经历。' : '目前缺少可引用的案例。'),
      now,
    )
    post(p, 'designer', '纯功能列表可能显得抽象。可以把第一步画成一张卡片，再用箭头表现交接。', now)
  } else {
    post(p, 'editor', '如果选功能拆解，我会保留出处，按操作顺序列出关键步骤。', now)
    post(
      p,
      'designer',
      '如果选用户故事，我用人物和对话气泡。选功能拆解，我会用步骤卡片。两版都跟随正文标题。',
      now,
    )
  }
  for (let i = first; i < p.posts.length; i++) {
    const by = p.posts[i].by
    if (by !== 'CEO') scriptedSpeech(c, p.members[by].id, `m3-${p.id}-${i}`)
  }
  if (p.round >= p.limit) pauseMeeting(c, p, now)
}
function recordQuestion(p: Project, now: number, { message, target, challenge }: Question) {
  if (p.reply) throw Error('请等待本轮发言结束')
  if (!meeting(p)) throw Error('会议已经结束')
  if (!message.trim() || message.length > 260) throw Error('请填写 1 到 260 字的消息')
  if (p.posts.filter((m) => m.by === 'CEO').length >= 30)
    throw Error('本次会议留言已满，请提交决策')
  const role = target === 'all' ? 'lead' : target
  post(
    p,
    'CEO',
    (target === 'all' ? '' : '@' + p.members[role].name + ' ') +
      (challenge ? '请反驳 · ' : '') +
      message.trim(),
    now,
  )
  return role
}
export function askModel(p: Project, now: number, question: Question, model: string) {
  if (p.stage !== 'meeting') throw Error('已停止讨论，不能继续请求模型')
  const by = recordQuestion(p, now, question)
  p.reply = { by, id: uid(), model }
  return p.reply
}
export function recordReply(
  c: Company,
  p: Project,
  id: string,
  now: number,
  answer: string,
  usage?: Usage,
) {
  if (p.stage !== 'meeting' || !p.reply || p.reply.id !== id) return false
  const { by, model } = p.reply
  delete p.reply
  if (usage) p.posts.push({ by, time: now, text: answer.trim().slice(0, 800), model, usage })
  else post(p, 'secretary', p.members[by].name + '未能完成本轮发言。' + answer.slice(0, 350), now)
  finishRound(c, p, now)
  return true
}
function finishRound(c: Company, p: Project, now: number) {
  p.round++
  p.next = now + turnTime
  if (p.round === p.limit) pauseMeeting(c, p, now)
}
export function speak(
  c: Company,
  p: Project,
  now: number,
  message: string,
  target: Role | 'all',
  challenge: boolean,
) {
  const role = recordQuestion(p, now, { message, target, challenge })
  if (p.stage !== 'meeting') return
  // A named intervention replaces the next scheduled turn. After the limit,
  // only the CEO can add notes. No hidden conversations run in the background.
  const reply = {
    editor: challenge
      ? '仅靠故事无法说明怎么用。建议补上具体步骤，比如“' + excerpt(p) + '”。'
      : '我会从资料中取证。' +
        (cases(p).length ? '有一条候选案例，仍需你核对。' : '没有明确案例，请补充或改选功能方案。'),
    designer: challenge
      ? '长标题挤占了封面空间，我会把画面集中在一个动作上。'
      : '封面沿用正文标题。功能版用卡片和箭头，故事版用人物和对话。',
    secretary: challenge
      ? '尚未确认的内容不能直接发布。正文与封面会先交你复核。'
      : '截止时间为' + p.due + '，' + p.members.lead.name + '负责交付，项目不会自动发布。',
    lead: challenge
      ? '先看相反的风险。功能开场容易堆术语，故事开场需要可信的案例。' +
        (cases(p).length ? '请确认案例能否引用。' : '建议优先采用功能拆解。')
      : '已记入纪要。' +
        p.members.editor.name +
        '先给出正文和标题，' +
        p.members.designer.name +
        '再接手封面。请在拍板时确认取舍。',
  }[role]
  const staff = c.staff.find((s) => s.id === p.members[role].id)
  scriptedSpeech(c, p.members[role].id, `m3-${p.id}-${p.posts.length}`)
  post(p, role, (staff ? personalities[personality(staff)].voice : '') + reply, now)
  finishRound(c, p, now)
}
export function dispatch(c: Company, p: Project, choice: Omit<Decision, 'time'>, now: number) {
  if (!meeting(p) || p.tasks || p.decision || p.reply) throw Error('该项目已经决策或结束')
  if (!Object.hasOwn(routes, choice.route) || !choice.reason.trim() || choice.reason.length > 260)
    throw Error('请填写决策依据')
  const evidence = choice.route === 'story' ? choice.evidence.trim() : ''
  if (choice.route === 'story' && (!evidence || evidence.length > 800))
    throw Error('故事方案需要确认一条案例，或补充可引用的案例与来源')
  if (requiresCase(p)) {
    if (choice.route === 'story' && insufficientEvidence(evidence))
      throw Error('需要可核对的真实案例与出处，请补充材料')
    if (choice.route === 'feature' && !choice.waivedCase) throw Error('请确认本次取消真实案例要求')
  }
  p.decision = { route: choice.route, reason: choice.reason.trim(), evidence, time: now }
  if (requiresCase(p) && choice.route === 'feature') {
    p.decision.waivedCase = true
    post(p, 'CEO', '本次取消真实案例要求，批准仅介绍产品功能。', now)
  }
  p.tasks = {
    editor: { id: uid(), input: p.id, owner: p.members.editor.id, attempts: 0 },
    designer: { id: uid(), input: '', owner: p.members.designer.id, attempts: 0 },
  }
  p.tasks.designer.input = p.tasks.editor.id
  p.stage = 'writing'
  post(p, 'CEO', '采用「' + routes[choice.route] + '」。' + p.decision.reason, now)
  post(
    p,
    'lead',
    '决策已记录。正文交给' + p.members.editor.name + '，封面等正文提交后再开始。',
    now,
  )
  log(c, 'CEO 选定了「' + routes[choice.route] + '」，已派发正文与封面任务')
}
export function cancelProject(c: Company, p: Project, now: number) {
  if (!running(p)) throw Error('项目已经结束')
  delete p.attempt
  delete p.reply
  p.stage = 'cancelled'
  post(p, 'secretary', '项目已取消，保留已有记录与文件。', now)
  log(c, '取消了协作项目「' + p.title + '」')
}
export function acceptProject(c: Company, p: Project, now: number, n?: number) {
  if (p.stage !== 'review' || !p.tasks?.editor.output || !p.tasks.designer.output)
    throw Error('项目尚未提交')
  initReview(p)
  approve(c, p, n ?? currentVersion(p)!.number, now)
}
export function interruptProjects(
  c: Company,
  pending: ReadonlySet<string> | ((p: Project) => boolean) = new Set<string>(),
) {
  for (const p of c.projects || []) {
    initReview(p)
    if (
      typeof pending === 'function'
        ? pending(p)
        : pending.has(p.attempt || '') ||
          pending.has(p.reply?.id || '') ||
          pending.has(p.review?.pending?.id || '')
    )
      continue
    if (p.review?.pending && !p.review.pending.error)
      p.review.pending.error = '上次返工中断，原稿已保留。请核对后重新提交。'
    if (p.reply) recordReply(c, p, p.reply.id, Date.now(), '页面已关闭，上次请求未自动重发。')
    if (p.stage === 'writing' || p.stage === 'designing') {
      p.stage = 'failed'
      delete p.attempt
      p.error = '执行因页面关闭而中断。请核对上次结果后手动重试。'
    }
  }
}
export function tickMeetings(c: Company, now: number) {
  for (const p of c.projects || [])
    if (p.stage === 'meeting' && !p.reply && now >= p.next) nextRound(c, p, now)
}
function text(s: unknown, n: number) {
  return typeof s === 'string' && s.trim().length > 0 && s.length <= n
}
function time(t: number) {
  return Number.isSafeInteger(t) && t >= 0 && t <= 8640000000000000
}
function validUsage(u: Usage) {
  return !!u && [u.input, u.output].every((v) => v === null || (Number.isSafeInteger(v) && v >= 0))
}
function validBase(p: Project) {
  return (
    text(p.id, 64) &&
    /^[a-zA-Z0-9]+$/.test(p.id) &&
    time(p.created) &&
    text(p.title, 48) &&
    text(p.goal, 600) &&
    text(p.due, 40) &&
    text(p.sourceName, 150) &&
    text(p.brief, 25000) &&
    !/[\u0000\uFFFD]/.test(p.brief) &&
    Number.isInteger(p.limit) &&
    p.limit >= 1 &&
    p.limit <= 3
  )
}

// Imported files can contain text and receipts, never live permissions or executable markup.
export function validProjects(c: Company, busy: Set<string>) {
  if (c.projects === undefined) return true
  if (!Array.isArray(c.projects) || c.projects.length > 1000) return false
  const ids = new Set(c.tasks.map((t) => t.id))
  let rooms = 0
  const register = (id: string) => {
    if (!text(id, 64) || !/^[a-zA-Z0-9]+$/.test(id) || ids.has(id)) return false
    ids.add(id)
    return true
  }
  for (const p of c.projects) {
    if (
      !p ||
      !validBase(p) ||
      !validReview(p) ||
      !register(p.id) ||
      typeof p.stage !== 'string' ||
      !Object.hasOwn(stages, p.stage) ||
      !time(p.next) ||
      !Number.isInteger(p.round) ||
      p.round < 1 ||
      p.round > p.limit ||
      (p.stage === 'meeting' && p.round >= p.limit) ||
      !Array.isArray(p.posts) ||
      p.posts.length > 10000 ||
      !p.posts.every(
        (m) =>
          m &&
          time(m.time) &&
          text(m.text, 1200) &&
          (m.model === undefined || text(m.model, 128)) &&
          (m.usage === undefined || validUsage(m.usage)) &&
          (m.by === 'CEO' || roles.includes(m.by)),
      )
    )
      return false
    if (
      p.reply !== undefined &&
      (!p.reply ||
        p.stage !== 'meeting' ||
        !text(p.reply.id, 64) ||
        !roles.includes(p.reply.by) ||
        !text(p.reply.model, 128))
    )
      return false
    if (meeting(p) && ++rooms > 1) return false
    const group = new Set<string>()
    for (const k of roles) {
      const m = p.members?.[k]
      if (
        !m ||
        !text(m.name, 10) ||
        !text(m.dept, 24) ||
        !Number.isInteger(m.look) ||
        m.look < 0 ||
        m.look > 5 ||
        group.has(m.id)
      )
        return false
      const person =
        p.stage === 'archived' || p.stage === 'cancelled'
          ? staffRecord(c, m.id)
          : c.staff.find((s) => s.id === m.id)
      if (!person) return false
      group.add(m.id)
      if (running(p)) {
        if (busy.has(m.id) || m.dept !== person.dept) return false
        busy.add(m.id)
      }
    }
    if (p.members.editor.dept === p.members.designer.dept) return false
    if (p.error !== undefined && !text(p.error, 500)) return false
    if (p.engine !== undefined && !text(p.engine, 128)) return false
    if (p.usage !== undefined && !validUsage(p.usage)) return false
    if (!p.decision) {
      if (
        p.decision !== undefined ||
        p.tasks !== undefined ||
        (!meeting(p) && p.stage !== 'cancelled')
      )
        return false
      continue
    }
    const d = p.decision
    if (
      meeting(p) ||
      !time(d.time) ||
      !text(d.reason, 260) ||
      typeof d.route !== 'string' ||
      !Object.hasOwn(routes, d.route) ||
      (d.route === 'story' ? !text(d.evidence, 800) : d.evidence !== '')
    )
      return false
    const a = p.tasks?.editor,
      b = p.tasks?.designer
    if (
      !a ||
      !b ||
      a.input !== p.id ||
      b.input !== a.id ||
      a.owner !== p.members.editor.id ||
      b.owner !== p.members.designer.id
    )
      return false
    for (const job of [a, b]) {
      if (!register(job.id) || !Number.isSafeInteger(job.attempts) || job.attempts < 0) return false
      if (job.output !== undefined) {
        if (!text(job.output, job === a ? 30000 : 96) || !time(job.finished!) || !job.attempts)
          return false
      } else if (job.finished !== undefined) return false
    }
    if (b.output) {
      try {
        if (!a.output || headline(a.output) !== b.output) return false
      } catch {
        return false
      }
    }
    if (
      Boolean(b.output) !== ['review', 'archived'].includes(p.stage) ||
      (!a.output && (!!b.output || p.stage === 'designing' || b.attempts > 0)) ||
      (a.output && p.stage === 'writing')
    )
      return false
  }
  return true
}
