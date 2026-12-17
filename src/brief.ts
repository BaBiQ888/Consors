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
const clip = (s: string) =>
  s.replace(/[<>]/g, (m) => (m === '<' ? '&lt;' : '&gt;')).replace(/([\\`*_\[\]])/g, '\\$1')
export function sources(m: Material) {
  return '## 参考资料\n\n- ' + clip(m.name) + '（' + m.text.length + ' 字符）'
}
// Rank whole source sentences using topic overlap, inverse document
// frequency and novelty. Citation line numbers always refer to the input.
export function brief(prompt: string, m: Material) {
  const items: Sentence[] = [],
    seen = new Set<string>(),
    counts = new Map<string, number>(),
    focus = words(prompt)
  m.text.split(/\r\n?|\n/).forEach((raw, i) => {
    if (/^\s*#{1,6}\s/.test(raw)) return
    const clean = raw.replace(/^\s*([-*+] |\d+[.)、] |>{1,3} )/, '').trim()
    for (const s of clean.split(/(?<=[。！？；])|(?<=[.!?])\s+/u)) {
      const value = s.trim()
      if (value.length < 3 || seen.has(value)) continue
      seen.add(value)
      const tokens = words(value)
      for (const k of tokens) counts.set(k, (counts.get(k) || 0) + 1)
      items.push({ order: items.length, line: i + 1, value, words: tokens, rank: 0 })
    }
  })
  if (!items.length) throw Error('没有找到可摘录的正文。请补充含完整句子的资料。')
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
      /尚未|待定|待.{0,12}(确认|补充|核实|审批)|暂未|仍缺|无法|受阻|缺少|风险|未获|未确定|pending|blocked|risk/i.test(
        item.value,
      )
    )
      issues.push(item)
    else if (
      /负责|提交|截止|跟进|安排|需[要由在]|完成|推进|落实|下周|明天|TODO|action item|due by/i.test(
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
    return results
      .sort((a, b) => a.order - b.order)
      .map((x) => '- ' + clip(x.value) + ' 〔第 ' + x.line + ' 行〕')
      .join('\n')
  }
  const headings = [
    ['主要信息', select(facts, 5)],
    ['行动与分工', select(actions, 5)],
    ['风险与待确认事项', select(issues, 4)],
  ]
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
