import { unsafeText } from '../../../../../shared/contracts/work-order.ts'
export const code = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
export const text = (v: unknown, n: number, optional = false): v is string =>
  typeof v === 'string' &&
  (optional || !!v.trim()) &&
  v.length <= n &&
  !unsafeText.test(v)
export function check(ok: unknown, msg = '请核对员工、任务及本次授权。'): asserts ok {
  if (!ok) throw Error(msg)
}
