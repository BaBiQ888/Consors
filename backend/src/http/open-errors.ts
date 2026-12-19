const unavailable: [string, string] = ['UNAVAILABLE', '服务暂不可用，请先核对工作状态。']
// Both the socket listener and Fetch adapter can reject an oversized body.
// Neither should expose the original exception or any caller-provided value.
const failures = new Map<number, [string, string]>([
  [400, ['INVALID_REQUEST', '请核对接口版本、字段及本次授权。']],
  [403, ['FORBIDDEN', '此请求未获授权。']],
  [404, ['NOT_FOUND', '未找到此接口或工作单。']],
  [409, ['CONFLICT', '请求与当前工作冲突，请重新核对状态。']],
  [413, ['TOO_LARGE', '请求正文过大。']],
  [503, unavailable],
])

export function openError(status: number) {
  const [code, error] = failures.get(status) ?? unavailable
  return { code, error }
}

export function openStatus(cause: unknown) {
  for (const [status, [code]] of failures)
    if (cause && typeof cause === 'object' && 'code' in cause && code === cause.code) return status
  return 503
}
