import { profileOf, validateAccess } from '../employees/agent'
import { clip, collect } from '../platform/brief'
import { scriptedSpeech } from '../office/sessions'
import { log, uid } from '../office/journal'
import type { Company, Staff } from '../office/model'
import { addTask } from '../office/tasks'
import { occupiedBy, personality, styleInstruction } from '../office/people'
import { reserved } from './project'
import { validateSource } from '../platform/work'

export const stances = ['提案', '反驳', '回应', '补充'] as const
export const formats = ['执行清单', '风险核查单', '决议简报'] as const
export type Stance = (typeof stances)[number]
export type Format = (typeof formats)[number]
type Member = Pick<Staff, 'id' | 'name' | 'role'>
type Evidence = { line: number; text: string; group: 'facts' | 'risks' | 'actions' }
type Post = {
  by: string
  at: number
  text: string
  kind: Stance | '插话'
  mode: 'local' | 'model' | 'ceo'
}
export type Assignment = { owner: string; due: string; format: Format }
type Resolution = { at: number; note: string } & Partial<Assignment & { task: string }>
export type Issue = { title: string; posts: Post[]; resolution?: Resolution }
export type Meeting = {
  id: string
  title: string
  created: number
  members: Member[]
  sourceName: string
  evidence: Evidence[]
  rounds: number
  limit: number
  calls: number
  issues: Issue[]
}
export type M16Data = { meetings: Meeting[] }
export type Agenda = {
  title: string
  members: string[]
  topics: string[]
  sourceName: string
  source: string
  rounds: number
  limit: number
}
const str = (s: unknown, n: number): s is string =>
  typeof s === 'string' && !!s.trim() && !s.includes('\0') && s.length <= n
const between = (n: number, a: number, b: number) => Number.isSafeInteger(n) && n >= a && n <= b
const time = (v: number) => between(v, 0, 8640000000000000)
const id = (s: unknown) => str(s, 64) && /^[a-zA-Z0-9]+$/.test(s)
const unique = (items: string[]) => new Set(items).size === items.length
const shorten = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)
const line = (s: string) => s.replace(/\s+/g, ' ').trim()
export const currentRound = (m: Meeting, i: Issue) =>
  Math.floor(i.posts.filter((p) => p.by).length / m.members.length) + 1
export const remainingSpeakers = (m: Meeting, i: Issue) => {
  if (i.resolution || currentRound(m, i) > m.rounds) return []
  const taken = i.posts.filter((p) => p.by).slice((currentRound(m, i) - 1) * m.members.length)
  return m.members.filter((s) => !taken.some((p) => p.by === s.id))
}
export const isFree = (c: Company, person: string) =>
  !reserved(c, person) && !c.tasks.some((t) => occupiedBy(t, person))

function validIssue(i: Issue, m: Meeting, c: Company, tasks: Set<string>) {
  if (
    !str(i?.title, 100) ||
    !Array.isArray(i.posts) ||
    i.posts.length > m.rounds * m.members.length + 8
  )
    return false
  const seen = new Set<string>()
  let count = 0
  for (const p of i.posts) {
    if (!time(p?.at) || !str(p.text, 900)) return false
    if (p.mode === 'ceo') {
      if (p.by !== '' || p.kind !== '插话' || p.text.length > 400) return false
      continue
    }
    if (
      !['local', 'model'].includes(p.mode) ||
      p.kind === '插话' ||
      !stances.includes(p.kind) ||
      !m.members.some((x) => x.id === p.by) ||
      seen.has(p.by) ||
      (p.kind !== '提案' && !count)
    )
      return false
    count++
    seen.add(p.by)
    if (seen.size === m.members.length) seen.clear()
  }
  if (count > m.rounds * m.members.length || i.posts.length - count > 8) return false
  const d = i.resolution
  if (d === undefined) return true
  if (!time(d?.at) || !str(d.note, 480)) return false
  if (d.task === undefined)
    return d.owner === undefined && d.due === undefined && d.format === undefined
  if (
    !count ||
    !id(d.task) ||
    tasks.has(d.task) ||
    !m.members.some((x) => x.id === d.owner) ||
    !(d.due === '' || str(d.due, 60)) ||
    !d.format ||
    !formats.includes(d.format) ||
    !c.tasks.some((t) => t.id === d.task && t.owner === d.owner && t.work?.body)
  )
    return false
  tasks.add(d.task)
  return true
}

// Historical speakers may have left the company. A dossier never contains authority to run.
export function validM16(data: unknown, c: Company): boolean {
  const list = (data as M16Data | undefined)?.meetings
  if (!Array.isArray(list) || list.length > 48 || !unique(list.map((m) => m?.id))) return false
  const tasks = new Set<string>()
  return list.every(
    (m) =>
      id(m?.id) &&
      !c.tasks.some((t) => t.id === m.id) &&
      !c.projects?.some((p) => p.id === m.id) &&
      str(m.title, 60) &&
      time(m.created) &&
      str(m.sourceName, 120) &&
      between(m.rounds, 1, 3) &&
      between(m.limit, 0, 12) &&
      between(m.calls, 0, m.limit) &&
      Array.isArray(m.members) &&
      between(m.members.length, 2, 6) &&
      m.members.every((s) => id(s?.id) && str(s.name, 10) && str(s.role, 20)) &&
      unique(m.members.map((s) => s.id)) &&
      Array.isArray(m.evidence) &&
      between(m.evidence.length, 1, 14) &&
      m.evidence.every(
        (e) =>
          between(e?.line, 1, 30000) &&
          str(e.text, 350) &&
          ['facts', 'risks', 'actions'].includes(e.group),
      ) &&
      Array.isArray(m.issues) &&
      between(m.issues.length, 1, 4) &&
      m.issues.every((i) => validIssue(i, m, c, tasks)) &&
      unique(m.issues.map((i) => i.title)) &&
      m.issues.reduce((n, i) => n + i.posts.filter((p) => p.mode === 'model').length, 0) <= m.calls,
  )
}

export function excerpts(source: string, topics: string[]) {
  const doc = { id: 'meeting', name: '会前资料', text: source }
  validateSource(doc)
  const grouped = collect(topics.join(' '), doc, true)
  const result = (['facts', 'risks', 'actions'] as const)
    .flatMap((group) =>
      grouped[group].map((s) => ({ line: s.line, group, text: shorten(s.value, 350) })),
    )
    .sort((a, b) => a.line - b.line)
  if (!result.length) throw Error('请提供至少一句可以摘录的正文。')
  return result
}

export function convene(c: Company, input: Agenda) {
  const title = input.title.trim()
  const issues = input.topics.map((s) => ({ title: s.trim(), posts: [] }))
  if (
    !str(title, 60) ||
    !between(issues.length, 1, 4) ||
    !issues.every((i) => str(i.title, 100)) ||
    !unique(issues.map((i) => i.title))
  )
    throw Error('请填写会议名称，另列 1 至 4 个不同议题，每个不超过 100 字。')
  if (!between(input.members.length, 2, 6) || !unique(input.members))
    throw Error('请选择 2 至 6 名不同的员工。')
  if (!between(input.rounds, 1, 3) || !between(input.limit, 0, 12))
    throw Error('每题限 1 至 3 轮，每场允许 0 至 12 次模型请求。')
  if (!str(input.sourceName, 120)) throw Error('请确认资料名称。')
  const members = input.members.map((id) => {
    const s = c.staff.find((s) => s.id === id)
    if (!s || !isFree(c, id)) throw Error('参会员工已离职或正在忙，请重新选择。')
    return { id, role: s.role, name: s.name }
  })
  const record: Meeting = {
    id: uid(),
    title,
    created: Date.now(),
    members,
    issues,
    evidence: excerpts(input.source, input.topics),
    sourceName: input.sourceName,
    rounds: input.rounds,
    limit: input.limit,
    calls: 0,
  }
  if ((c.m16?.meetings.length || 0) >= 48)
    throw Error('会议已达 48 场，请先导出并移除已结束的会议。')
  ;(c.m16 ??= { meetings: [] }).meetings.unshift(record)
  log(c, '召开「' + title + '」，共 ' + issues.length + ' 个议题')
  return record.id
}

export function findMeeting(c: Company, key: string) {
  const m = c.m16?.meetings.find((m) => m.id === key)
  if (!m) throw Error('当前公司没有这场会议。')
  return m
}
function active(m: Meeting, index: number) {
  const i = m.issues[index]
  if (!i || i.resolution) throw Error('议题已关闭，不会重复派工。')
  return i
}
export function interject(m: Meeting, index: number, body: string) {
  const i = active(m, index)
  const text = body.trim()
  if (!str(text, 400)) throw Error('请填写 1 至 400 字的意见。')
  if (i.posts.filter((p) => !p.by).length >= 8) throw Error('本议题已记录 8 条 CEO 意见，请拍板。')
  i.posts.push({ by: '', at: Date.now(), text, mode: 'ceo', kind: '插话' })
}
const speaker = (m: Meeting, by: string) => m.members.find((s) => s.id === by)?.name || 'CEO'
export const reference = (e: Evidence) => '第 ' + e.line + ' 行 · ' + e.text
const evidenceText = (m: Meeting) => m.evidence.map(reference).join('\n')
const words = (text: string) =>
  new Set(text.toLowerCase().match(/[a-z0-9]+|[\u3400-\u9fff]/g) || [])
function related(m: Meeting, i: Issue) {
  const target = words(i.title + ' ' + (i.posts.filter((p) => !p.by).at(-1)?.text || ''))
  const rank = (e: Evidence) => [...words(e.text)].filter((s) => target.has(s)).length
  return [...m.evidence].sort((a, b) => rank(b) - rank(a))
}
function chooseStance(i: Issue, requested?: Stance): Stance {
  const posts = i.posts.filter((p) => p.by)
  if (!posts.length) return '提案'
  if (requested) return requested
  const last = posts.at(-1)!
  if (last.kind === '反驳') return '回应'
  return last.kind === '提案' || last.kind === '补充' ? '反驳' : '补充'
}
function localSpeech(m: Meeting, i: Issue, s: Staff, kind: Stance) {
  const previous = i.posts.filter((p) => p.by).at(-1)
  const opinion = previous
    ? speaker(m, previous.by) + '提出的「' + shorten(line(previous.text), 40) + '」'
    : ''
  const pool = related(m, i)
  const cycle = currentRound(m, i) - 1
  function pick(group: Evidence['group']) {
    const candidates = pool.filter((x) => x.group === group)
    return candidates.length ? candidates[cycle % candidates.length] : undefined
  }
  const risk = pick('risks')
  const action = pick('actions')
  const focus = pick('facts') || action || pool[0]
  const quote = (e: Evidence) => '“' + shorten(e.text, 138) + '”〔资料第 ' + e.line + ' 行〕'
  const gate = risk ? '先核实' + quote(risk) : '先核对负责人和验收条件，材料里没有单独列出风险。'
  const step = action ? '可沿用这项安排：' + quote(action) : '请指定责任人和完成时间。'
  const angle = {
    analyst: '先核对材料。',
    careful: '建议保留复核环节。',
    driver: '我更关注交付时间。',
    inventive: '可以先做小样。',
  }[personality(s)]
  const prompt = i.posts.filter((p) => !p.by).at(-1)
  const context = prompt ? '针对 CEO 的「' + shorten(line(prompt.text), 36) + '」，' : ''
  const body = {
    提案: angle + '讨论「' + i.title + '」可以从这点入手：' + quote(focus) + ' ' + step,
    反驳: '我对' + opinion + '有保留。' + gate + ' 这会影响「' + i.title + '」的执行条件。',
    回应: '回应' + opinion + '，建议分两步走。' + gate + ' 核实后，' + step,
    补充: angle + step + ' 验收时请对照' + quote(focus),
  }[kind]
  return context + body
}

export type Turn = {
  company: string
  meeting: string
  index: number
  sequence: number
  calls: number
  by: string
  kind: Stance
  mode: 'local' | 'model'
  prompt: string
  source: string
  local: string
}
function attendee(c: Company, m: Meeting, key: string, mode: Turn['mode']) {
  const who = c.staff.find((s) => s.id === key)
  const original = m.members.find((s) => s.id === key)
  if (
    !who ||
    !original ||
    who.name !== original.name ||
    who.role !== original.role ||
    !isFree(c, key)
  )
    throw Error('员工正在忙或档案已变更，请换人或结束议题。')
  validateAccess(
    profileOf(who),
    mode === 'model' ? 'reply' : 'private',
    mode === 'model' ? 'model' : 'extract',
  )
  return who
}

// Reserve one request before awaiting the provider. An abort cannot refund a possibly billed request.
export function beginTurn(
  c: Company,
  key: string,
  index: number,
  mode: Turn['mode'],
  by?: string,
  stance?: Stance,
): Turn {
  const m = findMeeting(c, key)
  const i = active(m, index)
  const eligible = remainingSpeakers(m, i)
  if (!eligible.length) throw Error('已达轮次上限，请 CEO 决策。')
  if (mode === 'model' && m.calls >= m.limit)
    throw Error('已达本场模型请求上限，可切回本机或直接决策。')
  const kind = chooseStance(i, stance)
  const order = { 提案: 'analyst', 反驳: 'careful', 回应: 'driver', 补充: 'inventive' }[kind]
  const available = eligible.filter((s) => {
    try {
      attendee(c, m, s.id, mode)
      return true
    } catch {
      return false
    }
  })
  const previous = i.posts.filter((p) => p.by).at(-1)?.by
  const others = available.filter((p) => p.id !== previous)
  const preferred = others.length ? others : available
  const chosen =
    by ||
    preferred.find((s) => personality(c.staff.find((x) => x.id === s.id)!) === order)?.id ||
    preferred[0]?.id
  if (!chosen || !eligible.some((s) => s.id === chosen))
    throw Error('本轮没有符合条件的发言人，请核对员工权限、在职状态或改为本机讨论。')
  const s = attendee(c, m, chosen, mode)
  const prompt =
    '你是' +
    s.name +
    '，在「' +
    m.title +
    '」讨论「' +
    i.title +
    '」。' +
    styleInstruction(s) +
    '本次任务是' +
    kind +
    '。' +
    {
      提案: '提出一个方案和可检验的前提。',
      反驳: '明确指出上一发言的薄弱点并提出替代方案。',
      回应: '回应上一条质疑，说明如何验证。',
      补充: '补充一项遗漏的行动或限制。',
    }[kind] +
    '结合资料行号与最近的 CEO 意见，限 180 字，只输出发言。不得自行批准或派工。'
  const source =
    '会前资料摘录\n' +
    evidenceText(m) +
    '\n本议题最近发言\n' +
    i.posts
      .slice(-6)
      .map((p) => speaker(m, p.by) + ' · ' + p.kind + '：' + p.text)
      .join('\n')
  if (mode === 'model') m.calls++
  return {
    company: c.id,
    meeting: key,
    index,
    sequence: i.posts.length,
    calls: m.calls,
    by: chosen,
    kind,
    mode,
    prompt,
    source,
    local: mode === 'local' ? localSpeech(m, i, s, kind) : '',
  }
}

export function finishTurn(c: Company, turn: Turn, body = turn.local) {
  if (turn.company !== c.id) throw Error('会议所属公司已变化。')
  const m = findMeeting(c, turn.meeting)
  const i = active(m, turn.index)
  if (
    i.posts.length !== turn.sequence ||
    m.calls !== turn.calls ||
    !remainingSpeakers(m, i).some((s) => s.id === turn.by)
  )
    throw Error('讨论已更新，迟到的发言已忽略。')
  attendee(c, m, turn.by, turn.mode)
  const text = shorten(body.trim(), 900)
  if (!str(text, 900)) throw Error('没有收到有效发言。')
  if (turn.mode === 'local') scriptedSpeech(c, turn.by, `m16-${m.id}-${turn.index}-${turn.sequence}`)
  i.posts.push({ by: turn.by, at: Date.now(), text, mode: turn.mode, kind: turn.kind })
  return remainingSpeakers(m, i).length > 0 && (turn.mode === 'local' || m.calls < m.limit)
}

function actionSheet(m: Meeting, issue: Issue, d: Resolution) {
  const lines: string[] = [
    '# ' + clip(issue.title) + ' · ' + d.format,
    '## CEO 决议',
    clip(d.note),
    '负责人 ' + clip(speaker(m, d.owner!)) + '　·　期限 ' + clip(d.due || '待确认'),
  ]
  const evidence = related(m, issue)
  const checklist = (group: Evidence['group']) => {
    const items = evidence.filter((e) => e.group === group)
    return items.length
      ? items.map((e) => '- [ ] ' + clip(reference(e))).join('\n')
      : group === 'risks'
        ? '- [ ] 资料未列出风险，请向负责人核实。'
        : '- [ ] 请补齐执行步骤和交付时间。'
  }
  if (d.format !== '决议简报') {
    if (d.format === '执行清单')
      lines.push('## 建议步骤', '- [ ] ' + clip(d.note), checklist('actions'))
    lines.push('## 执行前待核实', checklist('risks'))
  }
  const points = issue.posts.filter(
    (p) => d.format === '决议简报' || p.kind === '反驳' || p.kind === '回应' || !p.by,
  )
  if (points.length)
    lines.push(
      '## 讨论依据',
      points
        .map((p) => '- ' + clip(speaker(m, p.by)) + ' · ' + p.kind + '　' + clip(line(p.text)))
        .join('\n'),
    )
  lines.push(
    '## 资料摘录',
    evidence.map((e) => '- ' + clip(reference(e))).join('\n'),
    '> 来源　' +
      clip(m.title) +
      ' · ' +
      clip(m.sourceName) +
      '　会议号 ' +
      m.id +
      '。清单由本机根据决议和资料生成，待 CEO 验收。',
  )
  return lines.join('\n\n') + '\n'
}

// The task receipt and decision are written in one company mutation.
// No model output can invoke this function; only the CEO action does.
export function decide(c: Company, key: string, index: number, note: string, order?: Assignment) {
  const m = findMeeting(c, key)
  const i = active(m, index)
  const d: Resolution = { at: Date.now(), note: note.trim() }
  if (!str(d.note, 480)) throw Error('请填写 1 至 480 字的决定或暂缓原因。')
  if (order) {
    if (!i.posts.some((p) => p.by)) throw Error('请先听取至少一名员工的发言。')
    if (!formats.includes(order.format) || !(order.due === '' || str(order.due, 60)))
      throw Error('请确认交付种类和期限。')
    const person = attendee(c, m, order.owner, 'local')
    Object.assign(d, { owner: person.id, due: order.due, format: order.format })
    const body = actionSheet(m, i, d)
    const title = '会议 · ' + i.title + ' · ' + order.format
    const sourceSize =
      evidenceText(m).length + i.posts.reduce((n, p) => n + p.text.length, 0) + d.note.length
    d.task = addTask(c, person.id, title, d.at)
    const task = c.tasks.find((t) => t.id === d.task)!
    task.work = {
      engine: 'extract',
      name: '本地会议交付',
      sourceName: m.title + ' · 会议纪要',
      sourceSize,
      prompt: '根据「' + i.title + '」的决议整理' + order.format + '\n' + d.note,
      attempt: uid(),
      step: '等待验收',
      trace: ['CEO 拍板并授权本次整理', '读取本议题和资料摘录', '生成' + order.format],
      usage: { input: 0, output: 0 },
      body,
      finished: d.at,
    }
    task.state = 'review'
  }
  i.resolution = d
  log(
    c,
    '「' +
      i.title +
      '」' +
      (d.task ? '的' + d.format + '已由' + speaker(m, d.owner!) + '提交' : '已暂缓'),
  )
  return d.task
}

export function minutes(m: Meeting) {
  const blocks = [
    '# ' + clip(m.title) + ' · 会议纪要',
    new Date(m.created).toLocaleString('zh-CN', { hour12: false }) +
      '　·　' +
      m.members.map((s) => clip(s.name) + '（' + clip(s.role) + '）').join('、'),
    '每题最多 ' +
      m.rounds +
      ' 轮，已申请模型 ' +
      m.calls +
      ' / ' +
      m.limit +
      ' 次。实际用量见秘书简报。',
  ]
  for (const [index, i] of m.issues.entries()) {
    const d = i.resolution
    blocks.push(
      '## ' + (index + 1) + '. ' + clip(i.title),
      d ? (d.task ? '**决议**　' : '**暂缓**　') + clip(d.note) : '等待 CEO 决策',
    )
    if (d?.task)
      blocks.push(
        '负责人 ' +
          clip(speaker(m, d.owner!)) +
          '　·　期限 ' +
          clip(d.due || '待确认') +
          '　·　' +
          d.format +
          '　·　任务 ' +
          d.task,
      )
    for (const p of i.posts)
      blocks.push(
        '**' +
          clip(speaker(m, p.by)) +
          ' · ' +
          p.kind +
          (p.mode === 'model' ? '（模型）' : p.mode === 'local' ? '（本机）' : '') +
          '**　' +
          clip(line(p.text)),
      )
  }
  blocks.push(
    '## 资料摘录 · ' + clip(m.sourceName),
    m.evidence.map((e) => '- ' + clip(reference(e))).join('\n'),
  )
  return blocks.join('\n\n') + '\n'
}
