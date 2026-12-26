import { profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import type { Company, Staff } from '../../../../shared/domain/office/model'
import { available } from '../../../../shared/domain/employees/plan'

export type ContextInput = { name: string; text: string; goal: string }
export const defaultContextBudget = 180
export const maxContextBudget = 12000
export const contextCacheLifetime = 10 * 60 * 1000
const capacity = 16

// Count separators too. This makes the cost of joining two excerpts predictable.
export function estimateContextSize(text: string) {
  let n = 0
  for (const [token] of text.matchAll(/[a-zA-Z0-9_]+|[ \t]+|./gsu))
    n += Math.ceil([...token].length / 4)
  return n
}

const invalid =
  /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\ufeff\ufffd\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u
function check(input: ContextInput, budget: number) {
  if (
    typeof input?.name !== 'string' ||
    !input.name.trim() ||
    input.name.length > 150 ||
    /[\r\n\t]/.test(input.name)
  )
    throw Error('请填写单行资料名，最多 150 字。')
  if (typeof input.goal !== 'string' || !input.goal.trim() || input.goal.length > 300)
    throw Error('请填写任务目标，最多 300 字。')
  if (
    typeof input.text !== 'string' ||
    !input.text.trim() ||
    input.text.length > 30000 ||
    input.text.split(/\r\n?|\n/).length > 600
  )
    throw Error('请提供 1 至 30,000 字、600 行以内的原文。')
  if ([input.name, input.text, input.goal].some((s) => invalid.test(s)))
    throw Error('请移除控制字符或无效编码后重试。')
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > maxContextBudget)
    throw Error('上下文预算应为 1 至 12,000 的整数。')
}

// Chinese bigrams and complete words keep the result deterministic across hosts.
function terms(text: string) {
  const keys = new Set<string>()
  for (const [word] of text
    .toLowerCase()
    .matchAll(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}_])+/gu)) {
    if (!/^\p{Script=Han}/u.test(word)) {
      keys.add(word)
      continue
    }
    const chars = [...word]
    if (chars.length === 1) keys.add(word)
    for (let i = 1; i < chars.length; i++) keys.add(chars[i - 1] + chars[i])
  }
  return keys
}

// Combine overlapping terms only when the whole phrase occurs in both
// strings. Display “无理由退货” instead of a list of partial words.
function matchLabels(words: string[], text: string, goal: string) {
  const labels: string[] = []
  for (const word of words) {
    const prev = labels.at(-1)
    const chars = [...word]
    if (prev && chars.length === 2 && /^\p{Script=Han}/u.test(word) && prev.endsWith(chars[0])) {
      const joined = prev + chars[1]
      if (text.includes(joined) && goal.includes(joined)) {
        labels[labels.length - 1] = joined
        continue
      }
    }
    if (labels.length === 4) break
    labels.push(word)
  }
  return labels.join('、')
}

type Segment53 = {
  line: number
  start: number
  end: number
  text: string
  tokens: number
  reason: string
}

function segments(input: ContextInput) {
  const keys = terms(
    input.goal.replace(/\b(?:a|an|the|of|or|and|is|are|to|for|what|why|how|when|who)\b/gi, ' '),
  )
  const unique = new Set<string>()
  const items: (Segment53 & { score: number })[] = []
  const strong = new Set<string>()
  let line = 0
  // Offsets are UTF-16 indices in the untouched document, including blank lines and CRLF.
  for (const row of input.text.matchAll(/[^\n\r]*(?:\r\n?|\n|$)/g)) {
    line++
    for (const part of row[0].matchAll(
      /(?:[^。！？!?\r\n]|[!?](?=\S))+[。！？!?]*|[。！？!?]+/gu,
    )) {
      const text = part[0].trim()
      if (!text) continue
      const start = row.index! + part.index! + part[0].indexOf(text)
      const found = [...terms(text)].filter((k) => keys.has(k))
      const limit =
        /除外|例外|不(?:得|可|支持|予|能|适用|允许)|禁止|除非|仅限|必须|上限|下限|至少|至多|限额|\b(?:unless|except|never|not)\b/iu.test(
          text,
        )
      const numeric = /\p{N}/u.test(text)
      if (found.length > 1) for (const word of found) strong.add(word)
      // A short exception such as “浸水除外。” has no topic words. Keep it
      // attached to the same-line rule so a tight budget cannot split them.
      const previous = items.at(-1)
      if (limit && !found.length && previous?.line === line && previous.score) {
        const end = start + text.length
        const tail = input.text.slice(previous.end, end)
        previous.text += tail
        previous.end = end
        previous.tokens += estimateContextSize(tail)
        if (!previous.reason.includes(' · 限制条件')) {
          previous.reason += ' · 限制条件'
          previous.score += 2
        }
        continue
      }
      const reason = found.length
        ? '命中「' + matchLabels(found, text, input.goal) + '」'
        : '按原文顺序'
      const score = found.length ? found.length * 3 + Number(limit) * 2 + Number(numeric) : 0
      items.push({
        line,
        start,
        end: start + text.length,
        text,
        tokens: estimateContextSize(text),
        score,
        reason: reason + (limit ? ' · 限制条件' : '') + (numeric ? ' · 数字' : ''),
      })
    }
  }
  // Skip weak, repeated topic labels only if a stronger sentence covers them.
  const kept = items.filter((item) => {
    if (unique.has(item.text)) return false
    unique.add(item.text)
    if (item.score === 3 && [...terms(item.text)].some((k) => strong.has(k))) item.score = 0
    return true
  })
  return { items: kept, duplicates: items.length - kept.length }
}

export function compactContext(input: ContextInput, budget = defaultContextBudget) {
  check(input, budget)
  const { items, duplicates } = segments(input)
  const matched = items.some((s) => s.score > 0)
  const ranked = items
    .filter((s) => !matched || s.score > 0)
    .sort((a, b) => b.score - a.score || a.start - b.start)
  const parts: Segment53[] = []
  const starts = new Set<number>(),
    ends = new Set<number>()
  let used = 0,
    length = 0,
    overBudget = 0
  for (const { score: _, ...item } of ranked) {
    // Preserve adjacent source sentences. Inserting one between two
    // already selected neighbours can remove a previously counted newline.
    const join =
      Number(parts.length > 0) - Number(ends.has(item.start)) - Number(starts.has(item.end))
    if (
      used + item.tokens + join > budget ||
      length + item.text.length + join > 12000 ||
      parts.length >= 300
    ) {
      overBudget++
      continue
    }
    parts.push(item)
    starts.add(item.start)
    ends.add(item.end)
    used += item.tokens + join
    length += item.text.length + join
  }
  if (!parts.length) throw Error('无法放入完整原句，请提高预算或将原文按句分行。')
  parts.sort((a, b) => a.start - b.start)
  const text = parts
    .map((p, i) => (i && p.start !== parts[i - 1].end ? '\n' : '') + p.text)
    .join('')
  return {
    source: input.name,
    text,
    before: estimateContextSize(input.text),
    after: estimateContextSize(text),
    parts,
    matched,
    duplicates,
    unrelated: items.length - ranked.length,
    overBudget,
  }
}

function permission(staff: Staff) {
  const profile = profileOf(staff)
  validateAccess(profile, 'private', 'extract')
  validateAccess(profile, 'audit', 'extract')
  return profile
}
function scope(company: Company, owner: string) {
  const staff = available(company).find((s) => s.id === owner)
  if (!staff) throw Error('请选择本公司的空闲员工。')
  return JSON.stringify([
    company.id,
    staff.id,
    staff.role,
    staff.dept,
    staff.name,
    permission(staff),
  ])
}

export function contextCandidates(company: Company): Staff[] {
  return available(company).filter((staff) => {
    try {
      permission(staff)
      return true
    } catch {
      return false
    }
  })
}

type Entry = {
  timer?: number
  company: string
  owner: string
  grant: string
  created: number
  result: ReturnType<typeof compactContext>
}
export type ContextReceipt = { result: Entry['result']; hit: boolean; expires: number }

// Keep only bounded, short-lived snapshots in memory. Compare full inputs rather
// than hashes so a collision cannot substitute a different employee's material.
export function createContextCache(now = Date.now) {
  const entries = new Map<string, Entry>()
  const receipts = new WeakMap<ContextReceipt, Entry>()
  function drop(key: string, item: Entry) {
    if (item.timer !== undefined) window.clearTimeout(item.timer)
    item.grant = ''
    entries.delete(key)
  }
  function clear(company: string) {
    for (const [key, item] of entries) if (item.company === company) drop(key, item)
  }
  function refresh(company: Company) {
    const t = now()
    const grants = new Map<string, string>()
    for (const [key, item] of entries) {
      if (t < item.created || t >= item.created + contextCacheLifetime) {
        drop(key, item)
        continue
      }
      if (item.company !== company.id) continue
      if (!grants.has(item.owner)) {
        try {
          grants.set(item.owner, scope(company, item.owner))
        } catch {
          grants.set(item.owner, '')
        }
      }
      if (item.grant !== grants.get(item.owner)) drop(key, item)
    }
  }
  function run(
    company: Company,
    owner: string,
    input: ContextInput,
    budget = defaultContextBudget,
    useCache = true,
    task = '',
  ): ContextReceipt {
    refresh(company)
    const grant = scope(company, owner)
    check(input, budget)
    const key = JSON.stringify([grant, task, input.name, input.text, input.goal, budget])
    const old = useCache ? entries.get(key) : undefined
    const item: Entry = old ?? {
      company: company.id,
      owner,
      grant,
      created: now(),
      result: compactContext(input, budget),
    }
    if (useCache) {
      entries.delete(key)
      entries.set(key, item)
      if (!old && typeof window !== 'undefined')
        item.timer = window.setTimeout(() => drop(key, item), contextCacheLifetime)
      if (entries.size > capacity) {
        const [oldKey, oldEntry] = entries.entries().next().value!
        drop(oldKey, oldEntry)
      }
    }
    const result = { ...item.result, parts: item.result.parts.map((part) => ({ ...part })) }
    const receipt = { result, hit: !!old, expires: item.created + contextCacheLifetime }
    receipts.set(receipt, item)
    return receipt
  }
  function valid(company: Company, owner: string, receipt: ContextReceipt) {
    try {
      const t = now()
      const item = receipts.get(receipt)
      return (
        !!item &&
        receipt.result.text === item.result.text &&
        t >= item.created &&
        t < item.created + contextCacheLifetime &&
        item.grant === scope(company, owner)
      )
    } catch {
      return false
    }
  }
  return { run, clear, refresh, valid }
}
