import { boundedJson, discard } from '../../../shared/contracts/bytes.ts'
export { discard }

// A fetch deadline also covers the response stream. Dispose it on every outcome
// so completed calls leave neither timers nor listeners on long-lived signals.
export function deadline(parent: AbortSignal | undefined, ms: number) {
  const controller = new AbortController()
  const abort = () => controller.abort(parent?.reason)
  let expired = false
  const timer = setTimeout(() => {
    expired = true
    controller.abort()
  }, ms).unref()
  if (parent?.aborted) abort()
  else parent?.addEventListener('abort', abort, { once: true })
  return {
    signal: controller.signal,
    get expired() {
      return expired
    },
    close() {
      clearTimeout(timer)
      parent?.removeEventListener('abort', abort)
    },
  }
}

export async function readJson(response: Response, signal?: AbortSignal, limit = 1024 * 1024) {
  if (!response.ok) {
    discard(response)
    throw Error()
  }
  return boundedJson(response, limit, signal)
}
