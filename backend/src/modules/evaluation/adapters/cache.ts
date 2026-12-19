import { createHash, randomBytes } from 'node:crypto'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { chatCompletions } from '../../employees/adapters/decision-model.ts'
import type { DecisionModelAdapter } from '../../employees/model-ports.ts'
import type { CacheMode } from '../domain/comparison.ts'

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

// Neither the existence of a hint nor two identical prompts proves a hit.
function cachedInput(data: unknown): number | null {
  if (!record(data) || !record(data.usage)) return null
  const usage = data.usage
  const details = usage.prompt_tokens_details
  const standard = record(details) ? details.cached_tokens : undefined
  const alternate = usage.prompt_cache_hit_tokens
  if (standard !== undefined && alternate !== undefined && standard !== alternate) return null
  const cached = standard === undefined ? alternate : standard
  if (!count(cached) || !count(usage.prompt_tokens) || cached > usage.prompt_tokens) return null
  if (usage.prompt_cache_miss_tokens !== undefined && (!count(usage.prompt_cache_miss_tokens) ||
      usage.prompt_cache_miss_tokens !== usage.prompt_tokens - cached)) return null
  return cached
}

// One instance per short-lived evaluation office and pinned route. Only the two
// synthetic employees in this office have distinct, fixed names. No replay of
// inputs, history, responses, decisions or authorizations, even on a cache hit.
export function officeCache(mode: CacheMode) {
  const hints = new Map<string, string>()
  let known = 0, hits = 0, cached = 0
  const adapter: DecisionModelAdapter = {
    version: 1,
    encode(request) {
      const payload = chatCompletions.encode(request)
      if (mode === 'default') return payload
      const input: unknown = JSON.parse(request.input)
      if (!record(input) || typeof input.employee !== 'string') throw Error('无评测员工。')
      const digest = createHash('sha256').update(JSON.stringify([
        input.employee, request.model, request.system, request.tools,
      ])).digest('hex')
      let key = hints.get(digest)
      if (!key) {
        if (hints.size >= 12) throw Error('评测上下文数量超限。')
        key = randomBytes(24).toString('hex')
        hints.set(digest, key)
      }
      return { ...payload, prompt_cache_key: key }
    },
    decode(data) {
      const tokens = cachedInput(data)
      if (tokens !== null) {
        known++
        hits += Number(tokens > 0)
        cached += tokens
      }
      return chatCompletions.decode(data)
    },
  }
  return {
    adapter,
    observation(calls: number) {
      if (known > calls || !Number.isSafeInteger(cached)) throw Error('缓存计量无法核对。')
      return { cachedTokens: cached, cacheHits: hits, cacheUnknown: calls - known }
    },
    close() { hints.clear() },
  }
}
