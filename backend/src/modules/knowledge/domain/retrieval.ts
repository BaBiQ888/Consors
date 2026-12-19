import { knowledgeConcepts } from '../../../../../shared/contracts/knowledge.ts'

export interface Source {
  id: string
  revision: string
  title: string
  body: string
}

export interface Passage {
  reference: string
  title: string
  excerpt: string
}

export const validBody = (body: unknown): body is string =>
  typeof body === 'string' && body.length <= 4096 && body.trim().length > 0 &&
  body.isWellFormed() && !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(body) &&
  body.split('\n').length <= 48

// Stable line and UTF-16 column numbers refer to the submitted source, not
// to normalized search tokens. Avoid breaking a pair at either chunk edge.
export function* passages(source: Source): Generator<Passage> {
  for (const [index, line] of source.body.split('\n').entries()) {
    let start = 0
    while (start < line.length) {
      let end = Math.min(start + 320, line.length)
      if (/[\ud800-\udbff]/.test(line.charAt(end - 1))) end--
      const excerpt = line.slice(start, end)
      if (excerpt.trim()) yield {
        reference: source.id + '@' + source.revision + '#L' + (index + 1) + 'C' + (start + 1),
        title: source.title,
        excerpt,
      }
      if (end === line.length) break
      start = end - 40
      if (/[\udc00-\udfff]/.test(line.charAt(start))) start--
    }
  }
}

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().trim()
}

function terms(value: string) {
  const tokens = new Set<string>()
  for (const [word] of value.matchAll(/\p{Script=Han}+|[\p{L}\p{N}]+/gu)) {
    if (!/^\p{Script=Han}/u.test(word)) {
      tokens.add(word)
      continue
    }
    const chars = Array.from(word)
    if (chars.length === 1) tokens.add(word)
    for (let i = 1; i < chars.length; i++) tokens.add(chars.slice(i - 1, i + 1).join(''))
  }
  // Match a bounded number of local concepts in addition to literals.
  // Never expand a search into new SQL queries or remote requests.
  let expanded = 0
  for (const { label, pattern } of knowledgeConcepts) {
    if (!pattern.test(value)) continue
    tokens.add('概念/' + label)
    if (++expanded === 8) break
  }
  return tokens
}

// Expose both lists to the offline evaluation. Only the winning citation
// crosses the tool boundary. No process-wide index or query cache.
export function rank(sources: Iterable<Source>, query: string) {
  const phrase = normalize(query)
  const keys = terms(phrase)
  const candidates: { passage: Passage; recall: number; score: number }[] = []
  if (keys.size && phrase.length <= 128) for (const source of sources) {
    const title = normalize(source.title)
    const header = terms(title)
    for (const passage of passages(source)) {
      const body = normalize(passage.excerpt)
      const words = terms(body)
      let recall = 0
      let hits = 0
      for (const key of keys) {
        if (words.has(key)) hits++
        if (header.has(key) || words.has(key)) recall++
      }
      if (!recall) continue
      const score = recall + hits + (body.includes(phrase) ? 2 : 0) +
        (title === phrase ? 3 : title.includes(phrase) ? 1 : 0)
      candidates.push({ passage, recall, score })
    }
  }
  const first = candidates.sort((a, b) => b.recall - a.recall).slice(0, 24)
  return {
    recalled: first.map((hit) => hit.passage),
    reranked: first.sort((a, b) => b.score - a.score).map((hit) => hit.passage),
  }
}
