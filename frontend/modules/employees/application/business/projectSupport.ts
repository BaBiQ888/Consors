import type { Prepared } from '../companyOrders'
import { downloadFile } from '../../../../infrastructure/files'

export function positive(raw: string, max = Number.MAX_SAFE_INTEGER) {
  const n = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < 1 || n > max)
    throw Error('请核对正整数编号、版本或数量。')
  return n
}
export function flag(raw?: string) {
  if (raw === undefined || raw === 'no') return false
  if (raw !== 'yes') throw Error('请用 yes 或 no 明确选择。')
  return true
}
export function object(value: unknown, keys: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).some(k => !keys.split(' ').includes(k)))
    throw Error('请按指定格式填写对象，不要附加其他字段。')
}
export function list(value: unknown): unknown[] {
  if (!Array.isArray(value) || !value.length) throw Error('请填写非空数组。')
  return value
}
export function text(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw Error('请提供非空文本。')
  return value
}
export function json(raw: string): unknown {
  try { return JSON.parse(raw) } catch { throw Error('请提供有效的 JSON。') }
}
export function download(name: string, body: Uint8Array | string, type = 'text/plain;charset=utf-8') {
  const safe = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
  downloadFile(safe, typeof body === 'string' ? body : new Uint8Array(body), type)
  return '已请求下载 ' + safe + '，请核对浏览器下载记录。'
}
export function saveText(name: string, body: string, preview: string[], details: object = {}): Prepared {
  return {
    observation: { staged: true, ...details }, preview: ['下载 · ' + name, ...preview],
    // A browser download hands the file to the owner on this machine.
    effect: 'local',
    execute: async signal => {
      signal.throwIfAborted()
      return download(name, body)
    },
  }
}
