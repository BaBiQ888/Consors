import { boundedJson, discard } from '../../../shared/contracts/bytes.ts'
export { discard }

// Node fetch wraps socket errors in TypeError.cause. Ignore the full message,
// peer details, URLs and any claims about delivery made by the transport.
export function connectionIssue(error: unknown) {
  if (!(error instanceof Error)) return
  const cause = error.cause instanceof Error ? error.cause : error
  if (!('code' in cause)) return
  switch (cause.code) {
    case 'ECONNREFUSED': return 'refused'
    case 'EAI_AGAIN':
    case 'ENOTFOUND': return 'dns'
    case 'CERT_HAS_EXPIRED':
    case 'CERT_NOT_YET_VALID':
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'ERR_TLS_CERT_ALTNAME_INVALID': return 'certificate'
    case 'ETIMEDOUT':
    case 'UND_ERR_CONNECT_TIMEOUT': return 'timeout'
    default: return undefined
  }
}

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
