import { createHash } from 'node:crypto'

export const maxTextBytes = 8192
export const maxObjectBytes = 256 * 1024
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

const messages = {
  invalid: '请核对临时资源的参数。',
  capacity: '临时资源已达容量上限。',
  conflict: '该唤醒编号已绑定其他版本。',
  closed: '临时资源服务已关闭。',
  unavailable: '临时资源服务暂时不可用。',
}

export class ResourceError extends Error {
  constructor(code) {
    super(messages[code])
    this.code = code
  }
}

export function check(ok, code = 'invalid') {
  if (!ok) throw new ResourceError(code)
}

export function label(value) {
  check(
    typeof value === 'string' &&
      value.length <= 128 &&
      value.trim() &&
      value.isWellFormed() &&
      !/[\x00-\x1f\x7f]/.test(value),
  )
  return value
}

export function duration(value, max = 86400000) {
  check(Number.isSafeInteger(value) && value > 0 && value <= max)
  return value
}

// A vector only has meaning within one embedding model and dimension.
export function normalized(values) {
  check(Array.isArray(values) && values.length > 0 && values.length <= 4096)
  const vector = Array.from(values)
  check(vector.every(Number.isFinite))
  const norm = Math.hypot(...vector)
  check(Number.isFinite(norm) && norm > 0)
  return vector.map((x) => x / norm)
}
