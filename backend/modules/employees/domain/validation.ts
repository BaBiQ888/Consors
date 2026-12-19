export const code = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
export const text = (v: unknown, n: number, optional = false): v is string =>
  typeof v === 'string' &&
  (optional || !!v.trim()) &&
  v.length <= n &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v)
export function check(ok: unknown, msg = '请核对员工、任务及本次授权。'): asserts ok {
  if (!ok) throw Error(msg)
}
