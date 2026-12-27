import type { Style, Skill } from '../office/people'
import type { Material } from './work'
type Sentence = { order: number; line: number; value: string; words: Set<string>; rank: number }
function words(s: string) {
  const parts = s.toLowerCase().match(/[a-z0-9][a-z0-9._-]*|[\u3400-\u9fff]+/g) || []
  const result = new Set<string>()
  for (const word of parts) {
    if (!/^[\u3400-\u9fff]/.test(word)) result.add(word)
    else for (let i = 1; i < word.length; i++) result.add(word.slice(i - 1, i + 1))
  }
  return result
}
export const clip = (s: string) =>
  s.replace(/[<>]/g, (m) => (m === '<' ? '&lt;' : '&gt;')).replace(/([\\`*_\[\]])/g, '\\$1')
export function sources(m: Material) {
  return '## 参考资料\n\n- ' + clip(m.name) + '（' + m.text.length + ' 字符）'
}
// Rank whole source sentences using topic overlap, inverse document
// frequency and novelty. Citation line numbers always refer to the input.
export function collect(
  prompt: string,
  m: Material,
  expanded = false,
  accept?: (value: string) => boolean,
  format: 'document' | 'actions' = 'document',
) {
  const separator = format === 'actions'
    ? /(?<=[。！？；])|(?<=[.!?])\s+|[，,](?=\s*周[一二三四五六日天])/u
    : /(?<=[。！？；])|(?<=[.!?])\s+/u
  const items: Sentence[] = [],
    seen = new Set<string>(),
    counts = new Map<string, number>(),
    focus = words(prompt)
  m.text.split(/\r\n?|\n/).forEach((raw, i) => {
    if (/^\s*#{1,6}\s/.test(raw)) return
    const clean = raw.replace(/^\s*([-*+] |\d+[.)、] |>{1,3} )/, '').trim()
    for (const s of clean.split(separator)) {
      const value = s.trim()
      if (value.length < 3 || seen.has(value) || (accept && !accept(value))) continue
      seen.add(value)
      const tokens = words(value)
      for (const k of tokens) counts.set(k, (counts.get(k) || 0) + 1)
      items.push({ order: items.length, line: i + 1, value, words: tokens, rank: 0 })
    }
  })
  if (!items.length && !expanded) throw Error('没有找到可摘录的正文。请补充含完整句子的资料。')
  for (const item of items) {
    let score = 0
    for (const token of item.words) {
      const count = counts.get(token)!
      score += Math.log1p(count) + (focus.has(token) ? 4 * Math.log(1 + items.length / count) : 0)
    }
    item.rank = (score + 1) / Math.sqrt(item.words.size + 1) + (item.line < 4 ? 0.85 : 0)
  }
  const actions: Sentence[] = [],
    issues: Sentence[] = [],
    facts: Sentence[] = []
  for (const item of items) {
    if (
      expanded &&
      (/延期|逾期|隐患|待核|待审|未完成|延误|故障|失败|不确定|未签|未通过|未到账|未解决|未授权|未回复|缺口|有待|异常|未明确/.test(item.value) ||
        /(?<!不)可能(?:会)?(?:影响|阻碍|妨碍|中断)/.test(item.value))
    )
      issues.push(item)
    else if (
      expanded &&
      !/风险|缺少|待确认/.test(item.value) &&
      /分配给|交给|安排|周[一二三四五六日天].{0,12}前|跟踪|对接|交付|上线前|需在/.test(item.value)
    )
      actions.push(item)
    else if (
      /尚未|待定|待.{0,12}(确认|补充|核实|审批)|暂未|仍缺|无法|受阻|缺少|风险|未获|未确定|pending|blocked|risk/i.test(
        item.value,
      )
    )
      issues.push(item)
    else if (
      (expanded && !/未能|取消|已于/.test(item.value) &&
        /(?:周[一二三四五六日天]|明天|后天)(?:上午|中午|下午|晚上)?[ \t]*(?:必须|务必|需要)?(?:核对|复核|检查|整理)(?!了|过)/.test(item.value)) ||
      (format === 'actions' && /周[一二三四五六日天].{0,20}确认/.test(item.value)) ||
      /负责|提交|截止|跟进|安排|需[要由在]|完成|推进|落实|交付|对接|排期|定于|计划于|TODO|action item|due by/i.test(
        item.value,
      )
    )
      actions.push(item)
    else facts.push(item)
  }
  function select(pool: Sentence[], n: number) {
    const chosen = new Set<string>(),
      results: Sentence[] = []
    while (results.length < n && pool.length) {
      let best = -1,
        bestIndex = 0
      pool.forEach((item, i) => {
        let repeated = 0
        for (const k of item.words) if (chosen.has(k)) repeated++
        const v = item.rank * (1 - (0.75 * repeated) / Math.max(1, item.words.size))
        if (v > best) {
          best = v
          bestIndex = i
        }
      })
      const [top] = pool.splice(bestIndex, 1)
      for (const k of top.words) chosen.add(k)
      results.push(top)
    }
    return results.sort((a, b) => a.order - b.order).map((x) => ({ value: x.value, line: x.line }))
  }
  return { facts: select(facts, 5), actions: select(actions, 5), risks: select(issues, 4) }
}

export type Extract = { value: string; line: number }
export const date =
  /周[一二三四五六日天]|明天|明早|今晚|今天|本月|月底|[0-9]+[年月日号点]|[0-9]+:[0-9]+|[0-9]+[-/][0-9]+/
export function arranged(items: Extract[], style?: Style) {
  const lines = items.slice()
  const priority =
    style?.method === 'dated'
      ? date
      : style?.method === 'source'
        ? undefined
        : style?.persona === 'inventive'
          ? /案例|故事|访谈|用户|读者/
          : style?.persona === 'driver'
            ? /负责|提交|完成|安排|交付/
            : style?.persona === 'careful'
              ? /待|未|风险|缺少/
              : undefined
  if (priority) lines.sort((a, b) => Number(priority.test(b.value)) - Number(priority.test(a.value)))
  if (style?.method === 'source') lines.sort((a, b) => a.line - b.line)
  return style?.method === 'concise' ? lines.slice(0, 2) : lines
}
export function quote(x: Extract) {
  return '- ' + clip(x.value) + ' 〔第 ' + x.line + ' 行〕'
}
export function priorityOf(style?: Style): Skill {
  return style?.persona === 'driver'
    ? 'actions'
    : style?.persona === 'careful'
      ? 'risks'
      : style?.persona === 'inventive'
        ? 'titles'
        : 'facts'
}
export function brief(prompt: string, m: Material, style?: Style) {
  const groups = collect(prompt, m)
  const titles = { facts: '主要信息', actions: '行动与分工', risks: '风险与待确认事项' }
  const priority = priorityOf(style)
  const headings = (Object.keys(groups) as (keyof typeof groups)[])
    .sort((a, b) => Number(b === priority) - Number(a === priority))
    .map((k) => [titles[k], arranged(groups[k], style).map(quote).join('\n')])
  return (
    '# ' +
    clip(prompt.split('\n')[0].slice(0, 80)) +
    '\n\n' +
    headings
      .filter(([, lines]) => lines)
      .map(([title, lines]) => '## ' + title + '\n\n' + lines)
      .join('\n\n') +
    '\n\n' +
    sources(m) +
    '\n\n> 本地摘录版。行号对应原始资料，分组由关键词规则生成。\n'
  )
}
