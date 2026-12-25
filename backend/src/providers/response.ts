import { record } from '../../../shared/contracts/agent-runtime.ts'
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

// Read only quota identifiers and the provider's reason. Never show the
// upstream body, links, model input or account metadata.
export function quotaWindow(error: unknown) {
  if (!record(error)) return
  const details = Array.isArray(error.details) ? error.details : []
  const ids = details.flatMap(d => record(d) && Array.isArray(d.violations)
    ? d.violations.flatMap(v => record(v) && typeof v.quotaId === 'string' ? [v.quotaId] : [])
    : [])
  const reason = [typeof error.message === 'string' ? error.message : '', ...ids].join(' ')
  if (/per ?day/i.test(reason)) return 'daily'
  if (/per ?minute/i.test(reason)) return 'minute'
}

// Some gateways use the same permission code for denied access and an
// exhausted free quota. Never forward arbitrary upstream text or billing URLs.
export async function rejectionHint(response: Response, signal: AbortSignal) {
  if (response.status === 403) {
    const payload: unknown = await boundedJson(response, 8192, signal).catch(() => null)
    const detail = record(payload) && record(payload.error) ? payload.error : payload
    if (record(detail) && typeof detail.message === 'string' &&
        /^free quota exhausted(?:[.\s]|$)/i.test(detail.message.trim())) {
      return '模型服务的免费额度已耗尽。请等待额度恢复或使用其他已授权的连接。'
    }
    return '该模型未授权。'
  }
  if (response.status === 429) {
    const payload: unknown = await boundedJson(response, 8192, signal).catch(() => null)
    const window = quotaWindow(record(payload) ? payload.error ?? payload : undefined)
    if (window === 'daily') return '模型服务今日额度已用尽，请在额度恢复后继续。'
    if (window === 'minute') return '模型服务达到每分钟限额，请稍后再试。'
    return '模型服务限流或额度不足。'
  }
  discard(response)
  switch (response.status) {
    case 400: return '请求不兼容或超出模型上下文，请精简资料并核对模型。'
    case 401: return '密钥无效，请检查本机模型配置。'
    case 404: return '找不到模型或接口，请核对地址与模型名。'
    case 503: return '模型服务暂时不可用，请稍后再试。已提交的操作请先核对回执。'
    default: return '模型服务请求失败，请稍后重试。'
  }
}

export async function readJson(response: Response, signal?: AbortSignal, limit = 1024 * 1024) {
  if (!response.ok) {
    discard(response)
    throw Error()
  }
  return boundedJson(response, limit, signal)
}
