import type { Company, Staff } from '../../../../shared/domain/office/model'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { arranged, collect, clip, date, quote, type Extract } from '../../../../shared/domain/platform/brief'
import { uid } from '../../../../shared/domain/office/journal'
import { member, sameMember, skills, type Member, type Skill } from '../../../../shared/domain/office/people'
import { available, infer, match } from '../../../../shared/domain/employees/plan'
import { runPi } from './pi'
import { grant, grantHandoff, validateSource } from '../../../../shared/domain/platform/work'
import { activeRules, type RuleRef } from '../../../../shared/domain/knowledge/learning'
import { trace } from '../../quality/application/trace'

export const sample = {
  goal: '为周五发布整理要点、行动清单、风险和关键数字。',
  name: '山雀书店 · 新刊发布（虚构）.md',
  text: '新刊以城市书店为主题，首批印量 800 册。\n阿言负责周三前提交终稿。\n林夏负责周四核对首批到货单。\n展架运输延期，现场陈列可能受影响。',
}
export const labels = {
  read: '分拣原文',
  ...skills,
  figures: '关键数字',
  audit: '逐行复核',
  publish: '汇编交付',
}
export type Key = keyof typeof labels
type Part = Exclude<Key, 'read' | 'audit' | 'publish'>
type Notes = Partial<Record<Part, { direct: Extract[]; extended: Extract[] }>>
export type Draft = { goal: string; name: string; text: string; lead?: string; rules?: RuleRef[] }
type State = 'ready' | 'running' | 'done' | 'blocked' | 'stopped' | 'failed' | 'paused'
export type Step = {
  key: Key
  after: Key[]
  owner: Member & { role: string }
  status: State
  attempts: number
  comment: string
  evidence: Extract[]
  corrected: boolean
}
export type Plan = {
  id: string
  company: string
  input: Draft
  steps: Step[]
  status: State
  message: string
  body: string
  notes?: Notes
}
export const maxText = 12000
const scheduler = (key: Key) => key === 'read' || key === 'publish'
const part = (key: Key): key is Part => !scheduler(key) && key !== 'audit'
const invalid = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u
const unknown = (s: string) =>
  /^(?:暂无|无|待填|待补|未提供|无内容|未说明|不详|[-—?？]+)[。.]?$/.test(
    s.split(/[：:]/).pop()!.trim(),
  )
function byType(key: Key): Skill | 'lead' {
  if (key === 'figures') return 'facts'
  if (key === 'audit') return 'risks'
  if (key === 'read' || key === 'publish') return 'lead'
  return key
}

export function candidates(c: Company, key: Key) {
  const needed = key === 'audit' ? 'cite_lines' : 'build_brief'
  return available(c)
    .filter((s) => {
      const tools = profileOf(s).tools
      return tools.includes(needed) && (key !== 'read' || tools.includes('plan_team'))
    })
    .sort((a, b) => match(c, b, byType(key)).score - match(c, a, byType(key)).score)
}
function hint(key: Key) {
  return key === 'audit' ? '原文核查' : key === 'read' ? '建议分工和私聊摘录' : '私聊摘录'
}
function identify(s: Staff) {
  return { ...member(s), role: s.role }
}
function checkInput(input: Draft) {
  if (
    !input.goal.trim() ||
    input.goal.length > 300 ||
    !input.name.trim() ||
    input.name.length > 150 ||
    /[\r\n\t]/.test(input.name) ||
    invalid.test(input.goal + input.text + input.name)
  )
    throw Error('请填写有效目标和资料名。目标最多 300 字，资料名为 150 字内的单行文字。')
  validateSource({ ...input, id: 'preview' })
  if (input.text.length > maxText) throw Error('本次材料含补充最多 12000 字。请拆分后再试。')
}
function assertRules(c: Company, lead: string, rules: RuleRef[]) {
  const active = activeRules(c, lead)
  if (
    new Set(rules.map((r) => r.kind)).size !== rules.length ||
    !rules.every((r) => active.some((a) => JSON.stringify(a) === JSON.stringify(r)))
  )
    throw Error('本次采用的复盘规则已变化，请重新选择并生成计划。')
}
const issued = new WeakSet<Plan>()
function lock<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const item of Object.values(value)) lock(item)
  }
  return value
}
function snapshot(value: Plan, ready = true) {
  const next = lock(structuredClone(value))
  if (ready) issued.add(next)
  return next
}
function valid(p: Plan) {
  if (!issued.has(p)) throw Error('计划已使用或已被修改，请回到最近的计划重新确认。')
}
// Only a new plan can choose a different scope, lead or rule set. A paused run
// keeps its completed evidence, never its grant or a pending operation.
export function plan(c: Company, input: Draft, owners: Partial<Record<Key, string>> = {}): Plan {
  checkInput(input)
  const people = candidates(c, 'read')
  const lead = input.lead ? people.find((s) => s.id === input.lead) : people[0]
  if (!lead) throw Error('请选择具备建议分工和私聊摘录权限的空闲员工负责。')
  const rules = input.rules || []
  assertRules(c, lead.id, rules)
  const parts = new Set<Part>(infer(input.goal))
  if (
    /(?:数字|金额|价格|预算|营收|销量|转化率|指标|数据|数量|成本|统计|figures|metrics)/i.test(
      input.goal,
    ) &&
    !/(?:不要|不必|无需|不用|去掉|跳过|不做).{0,4}(?:数字|金额|预算|指标|数据|统计)/.test(
      input.goal,
    )
  )
    parts.add('figures')
  for (const rule of rules) {
    if (rule.kind === 'citations') continue
    if (
      (rule.kind === 'actions'
        ? /(?:不用|无需|不必|不要|不需要|跳过|去掉|不做).{0,5}(?:行动|分工|待办|任务)/
        : /(?:不用|无需|不必|不要|不需要|跳过|去掉|不做).{0,5}(?:风险|待确认|隐患)/
      ).test(input.goal)
    )
      throw Error('目标与「' + rule.label + '」相冲突，请取消这条规则或调整目标。')
    parts.add(rule.kind)
  }
  if (!parts.size) throw Error('暂未识别交付项。请在目标中指明要点、行动、风险、标题或关键数字。')
  const steps: Step[] = []
  const used = new Map<string, number>()
  const assign = (key: Key, after: Key[]) => {
    const pool = candidates(c, key)
    const score = (s: Staff) => match(c, s, byType(key)).score - (used.get(s.id) || 0) * 6
    const person = scheduler(key)
      ? lead
      : owners[key] !== undefined
        ? pool.find((s) => s.id === owners[key])
        : pool.sort((a, b) => score(b) - score(a))[0]
    if (!person) throw Error('「' + labels[key] + '」需要开启' + hint(key) + '权限的空闲员工。')
    used.set(person.id, (used.get(person.id) || 0) + 1)
    steps.push({
      key,
      after,
      owner: identify(person),
      status: 'ready',
      attempts: 0,
      comment: '',
      evidence: [],
      corrected: false,
    })
  }
  assign('read', [])
  // A requested factual brief feeds headline drafting. Other branches can
  // still finish when an unrelated branch needs more source material.
  for (const kind of parts) if (kind !== 'titles') assign(kind, ['read'])
  if (parts.has('titles')) assign('titles', [parts.has('facts') ? 'facts' : 'read'])
  assign('audit', [...parts])
  assign('publish', ['audit'])
  return snapshot({
    id: uid(),
    company: c.id,
    input: { name: input.name, goal: input.goal, text: input.text, lead: lead.id, rules },
    steps,
    status: 'ready',
    message: '',
    body: '',
  })
}

function checkLive(c: Company, p: Plan) {
  if (c.id !== p.company) throw Error('公司已切换，请重新生成计划。')
  for (const step of p.steps) {
    const person = candidates(c, step.key).find((s) => s.id === step.owner.id)
    if (!person || person.role !== step.owner.role || !sameMember(step.owner, member(person)))
      throw Error('「' + labels[step.key] + '」的员工、空闲状态或权限已变化，请重新生成计划。')
  }
  assertRules(c, p.input.lead!, p.input.rules!)
}
export function current(c: Company, p: Plan) {
  try {
    valid(p)
    checkLive(c, p)
    return true
  } catch {
    return false
  }
}
export function reassign(c: Company, p: Plan, key: Key, owner: string) {
  valid(p)
  checkLive(c, p)
  if (
    p.status !== 'ready' ||
    p.steps.some((step) => step.attempts) ||
    scheduler(key) ||
    !p.steps.some((step) => step.key === key)
  )
    throw Error('只能在首次执行前更换分工。')
  const next = plan(c, p.input, {
    ...Object.fromEntries(p.steps.map((s) => [s.key, s.owner.id])),
    [key]: owner,
  })
  issued.delete(p)
  return next
}
export function supplement(c: Company, p: Plan, text: string) {
  valid(p)
  checkLive(c, p)
  if (p.status !== 'blocked' || !text.trim()) throw Error('请为缺料步骤补充完整的原文。')
  const next = structuredClone(p)
  next.input.text += '\n' + text
  checkInput(next.input)
  next.status = 'ready'
  next.message = '保留已完成的摘录，重新分拣并仅补做缺项。'
  delete next.notes
  for (const s of next.steps)
    if (s.key === 'read' || s.status !== 'done') {
      s.status = 'ready'
      s.comment = ''
    }
  issued.delete(p)
  return snapshot(next)
}

const metric =
  /\d[\d,.]{0,30}\s*(?:[%％万亿元块人位个份单件本册次台套家张吨笔名条户箱项]|kg|ms|USD|CNY)|[¥$￥]\s*\d|[一二三四五六七八九十百千万亿]+(?:元|位|份|台|件|册|人)|(?:合计|总计|余位|预算|数量|金额|营收|销量|单价|成本|指标|转化率|价格|利润)[^。！？]{0,12}\d/i
function index(goal: string, text: string, keys: Part[]): Notes {
  const doc = { id: 'source', name: 'source', text }
  // A heading-only input yields empty branches, so the CEO can append facts.
  // Filter before ranking so unusable sentences cannot crowd out a later supplement.
  const useful = (value: string) => value.length <= 600 && !unknown(value)
  const wide = collect(goal, doc, true, useful)
  const direct =
    wide.actions.length + wide.risks.length + wide.facts.length
      ? collect(goal, doc, false, useful)
      : wide
  const numbers: Extract[] = []
  if (keys.includes('figures')) {
    text.split(/\r\n?|\n/).forEach((raw, i) => {
      if (/^\s*#{1,6}\s/.test(raw)) return
      for (const value of raw.split(/(?<=[。！？；])/u).map((s) => s.trim())) {
        if (numbers.length < 6 && useful(value) && metric.test(value))
          numbers.push({ line: i + 1, value })
      }
    })
  }
  const notes: Notes = {}
  for (const key of keys) {
    const k = key === 'titles' ? 'facts' : key
    const primary = k === 'figures' ? numbers : direct[k]
    const alternate = k === 'figures' ? [] : wide[k]
    const assigned = primary.filter(
      (e) => !(k === 'facts' && [...wide.risks, ...wide.actions].some((x) => x.value === e.value)),
    )
    notes[key] = { direct: assigned, extended: assigned.length ? [] : alternate }
  }
  return notes
}
function lookup(p: Plan, key: Key) {
  return p.steps.find((s) => s.key === key)!
}
function missing(key: Part) {
  const need = {
    facts: '描述实际情况的完整陈述',
    actions: '责任人及其要做的事，例如“小林负责周三前提交名单。”',
    risks: '风险、延期或待确认事项',
    titles: '可作标题依据的事实',
    figures: '带单位或指标名的数字',
  }
  return '请补充' + need[key] + '。每句最多 600 字。'
}

// Check literal quotations against their original, one-based line numbers.
// A report can only be assembled after every requested section passes.
export function verify(text: string, sections: { key: Key; evidence: Extract[] }[]) {
  const lines = text.split(/\r\n?|\n/)
  if (
    !sections.length ||
    sections.some(
      (section) =>
        !section.evidence.length ||
        section.evidence.some(
          (x) =>
            !Number.isSafeInteger(x.line) ||
            !x.value.trim() ||
            !lines[x.line - 1]?.includes(x.value),
        ),
    )
  )
    throw Error('引用与原始行不一致，已停止交付。')
  return [...new Set(sections.flatMap((s) => s.evidence.map((x) => x.line)))].sort((a, b) => a - b)
}
function format(
  items: { key: Part; owner: string; evidence: Extract[] }[],
  input: Pick<Draft, 'name' | 'goal' | 'rules'>,
) {
  const rows = [
    '# ' + clip(input.goal.trim().replace(/[\r\n]+/g, ' ')),
    '资料　' + clip(input.name),
  ]
  for (const s of items) {
    rows.push('## ' + labels[s.key] + ' · ' + clip(s.owner))
    if (s.key === 'titles') {
      const x = s.evidence[0]
      const topic = clip(
        Array.from(x.value.split(/[，。！？；]/)[0] || x.value)
          .slice(0, 24)
          .join(''),
      )
      rows.push(
        '- 从「' +
          topic +
          '」说起\n- 「' +
          topic +
          '」之后，下一步怎么做？\n\n标题为建议，依据见第 ' +
          x.line +
          ' 行。',
      )
    } else {
      rows.push(
        s.evidence
          .map((e) =>
            s.key === 'actions'
              ? '- [ ] ' + quote(e).slice(2) + (date.test(e.value) ? '' : ' · 需核实期限')
              : quote(e),
          )
          .join('\n'),
      )
    }
  }
  if (input.rules?.some((r) => r.kind === 'citations')) {
    const refs = new Set(items.flatMap((s) => s.evidence.map((x) => x.line)))
    rows.push(
      '## 原文行号索引',
      [...refs]
        .sort((a, b) => a - b)
        .map(
          (line) =>
            '- 第 ' +
            line +
            ' 行 · ' +
            items
              .filter((s) => s.evidence.some((e) => e.line === line))
              .map((s) => labels[s.key])
              .join('、'),
        )
        .join('\n'),
    )
  }
  rows.push(
    '> 本机 Pi 摘录，行号对应本次材料（含追加内容）。复核仅检查出处，请由负责人判断原文是否可靠。',
  )
  return rows.join('\n\n') + '\n'
}

type Options = {
  read?: () => Company
  canWrite?: () => boolean
  one?: boolean
  update?: (snapshot: Plan) => void
}
const isDone = (p: Plan, s: Step) => s.after.every((k) => lookup(p, k).status === 'done')
async function compute(p: Plan, step: Step, signal: AbortSignal, retry: boolean) {
  const key = step.key
  const sections = () =>
    p.steps.flatMap((s) =>
      part(s.key) ? [{ key: s.key, owner: s.owner.name, evidence: s.evidence }] : [],
    )
  const run = async (raw: string, original: boolean, compose: (text: string) => string) => {
    const source = { id: uid(), text: raw, name: original ? p.input.name : labels[key] + '.json' }
    const scope = { company: p.company, owner: step.owner.id, task: p.id + key, source: source.id }
    const response = await runPi({
      scope,
      signal,
      role: step.owner.role,
      engine: 'extract',
      name: '本机 Pi 规划',
      grant: original ? grant(scope, source) : grantHandoff(scope, source),
      prompt: labels[key],
      step() {},
      compose: (m) => compose(m.text),
    })
    return response.body
  }
  if (key === 'read') {
    const wanted = sections().map((s) => s.key)
    const raw = await run(p.input.text, true, (text) =>
      JSON.stringify(index(p.input.goal, text, wanted)),
    )
    const notes: Notes = JSON.parse(raw)
    return { notes, comment: '按原文行号拆为 ' + wanted.length + ' 组候选摘录。' }
  }
  if (part(key)) {
    const group = p.notes![key]!
    const data = step.after.includes('facts')
      ? lookup(p, 'facts').evidence
      : retry
        ? group.extended
        : group.direct
    const raw = await run(JSON.stringify(data), false, (text) =>
      JSON.stringify(arranged(JSON.parse(text), step.owner).slice(0, key === 'titles' ? 1 : 5)),
    )
    const evidence: Extract[] = JSON.parse(raw)
    if (!evidence.length) return { needs: true, comment: missing(key) }
    return {
      evidence,
      comment: (retry ? '扩展匹配后找到 ' : '已提取 ') + evidence.length + ' 条依据。',
    }
  }
  if (key === 'audit') {
    const rows = await run(p.input.text, true, (text) => JSON.stringify(verify(text, sections())))
    return { comment: '已逐条回查，共覆盖 ' + JSON.parse(rows).length + ' 行原文。' }
  }
  const { name, goal, rules } = p.input
  const body = await run(JSON.stringify(sections()), false, (text) =>
    format(JSON.parse(text), { name, goal, rules }),
  )
  return { body, comment: '已生成带出处的 Markdown，等待人工验收。' }
}

export async function execute(
  c: Company,
  preview: Plan,
  approved: boolean,
  signal: AbortSignal,
  options: Options = {},
): Promise<Plan> {
  valid(preview)
  const check = () => {
    if (options.canWrite && !options.canWrite()) throw Error('本页存档已过期，请先核对版本。')
    checkLive(options.read?.() ?? c, preview)
  }
  if (approved !== true || !['ready', 'paused', 'stopped', 'failed'].includes(preview.status))
    throw Error('请先核对本次材料和分工，再授权执行。')
  signal.throwIfAborted()
  check()
  issued.delete(preview)
  const p = structuredClone(preview)
  p.status = 'running'
  p.message = ''
  const show = () => options.update?.(snapshot(p, false))
  const waiting = (status: 'stopped' | 'blocked', step: string) => {
    const now = Date.now()
    trace(p.company, {
      run: p.id,
      module: 43,
      owner: p.input.lead,
      step,
      status,
      start: now,
      end: now,
    })
  }
  const stop = (status: 'stopped' | 'failed', message: string) => {
    p.status = status
    p.message = message
    return snapshot(p)
  }
  for (const s of p.steps) {
    if (s.status === 'done' || s.status === 'blocked' || !isDone(p, s)) continue
    const retryable = part(s.key) && s.key !== 'figures' && !s.after.includes('facts')
    for (const retry of retryable ? [false, true] : [false]) {
      if (signal.aborted) {
        waiting('stopped', '计划停止')
        return stop('stopped', '本次执行已停止。已完成步骤可复用。')
      }
      const event = {
        run: p.id,
        module: 43 as const,
        owner: s.owner.id,
        step: labels[s.key] + (retry ? ' · 扩展重试' : ''),
        start: Date.now(),
      }
      const id = trace(p.company, { ...event, status: 'running' })
      const finish = (
        status: 'done' | 'failed' | 'blocked' | 'stopped' | 'skipped',
        code?: string,
      ) => trace(p.company, { ...event, id, status, code, end: Date.now() })
      try {
        check()
        s.status = 'running'
        s.attempts++
        s.comment = retry ? '常规匹配无结果，扩大关键词范围重试一次。' : '正在处理本次授权材料。'
        show()
        // Yield before Pi. The just-returned branch is
        // discarded if its authorization changed while it was running.
        await new Promise((resolve) => setTimeout(resolve, 0))
        signal.throwIfAborted()
        check()
        const out = await compute(p, s, signal, retry)
        signal.throwIfAborted()
        check()
        if (out.needs && retryable && !retry) {
          finish('skipped', '常规匹配未命中')
          continue
        }
        if (out.needs) {
          s.status = 'blocked'
          finish('blocked', '缺少原文')
        } else {
          if (out.notes) p.notes = out.notes
          if (out.evidence) s.evidence = out.evidence
          if (out.body) p.body = out.body
          s.corrected = retry
          s.status = 'done'
          finish('done')
        }
        s.comment = out.comment
        break
      } catch (error) {
        s.status = signal.aborted ? 'stopped' : 'failed'
        s.comment = signal.aborted
          ? '本次执行已停止。'
          : error instanceof Error
            ? error.message
            : '当前步骤未完成。'
        finish(s.status, signal.aborted ? '手动停止' : '执行或授权检查失败')
        return stop(s.status, s.comment)
      }
    }
    if (options.one && p.steps.some((step) => step.status === 'ready' && isDone(p, step))) {
      waiting('blocked', '等待继续')
      p.status = 'paused'
      p.message = '单步已结束，请核对后再继续。'
      return snapshot(p)
    }
    if (!options.one) show()
  }
  if (p.steps.some((s) => s.status === 'blocked')) {
    waiting('blocked', '等待补料')
    p.status = 'blocked'
    p.message = '可补充资料后继续。已完成的分支不会重复执行。'
  } else if (p.body && p.steps.every((s) => s.status === 'done')) {
    p.status = 'done'
    p.message = '已完成原文核对，可下载或转交。'
    delete p.notes
  } else return stop('failed', '仍有未满足的依赖，请重新生成计划。')
  return snapshot(p)
}

export function delivery(c: Company, p: Plan) {
  valid(p)
  checkLive(c, p)
  if (p.status !== 'done' || !p.body) throw Error('全部步骤完成后才能转交。')
  return { name: '自主规划-' + p.id.slice(-6) + '.md', text: p.body }
}
