export class CloudError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'CloudError'
    this.status = status
  }
}
export function check(value, status = 400, message = '请检查同步请求。') {
  if (!value) throw new CloudError(status, message)
}

export const object = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
export const short = (s, n) =>
  typeof s === 'string' &&
  !!s.trim() &&
  s.length <= n &&
  s.isWellFormed() &&
  !/[\u0000-\u001f\u007f]/u.test(s)
export const MiB = 1024 * 1024
