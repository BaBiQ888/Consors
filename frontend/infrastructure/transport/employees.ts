import type { Command, reconcile } from '../../../shared/application/duty'
import { discard } from '../../../shared/contracts/bytes.mjs'
import { post } from './http'
import { identity } from './client'

// A rejected submission requires a domain decision (settle and remove pending).
// A lost connection does not. Keep that distinction across the transport boundary.
type ReceiptBatch = Parameters<typeof reconcile>[1]
const incremental = new Set<Command['action']>(['sync', 'limit', 'bill', 'resume', 'stop', 'submit', 'schedule'])
type DutyReply =
  | { accepted: true; snapshot: ReceiptBatch; version?: string; deltaFrom?: string }
  | { accepted: true; unchanged: true }
  | { accepted: false; message: string }
export async function syncDuty(
  company: string,
  cmd: Command,
  pending: string[],
  ack: string[],
  since?: string,
): Promise<DutyReply> {
  const delta = !!since && !ack.length && incremental.has(cmd.action)
  const res = await post(
    'duty',
    { ...cmd, company, client: identity(), pending, ack, since, delta: delta || undefined },
    AbortSignal.timeout(10000),
    '请刷新页面，重新连接本机服务',
  )
  if (res.status === 413) {
    discard(res)
    return { accepted: false, message: '资料过长，请精简后再提交。' }
  }
  const body = await res.json()
  if (res.status === 400) return { accepted: false, message: body.error }
  if (!res.ok)
    throw Error(
      res.status === 403 ? '请刷新页面，重新连接本机服务' : '本机服务异常，请检查服务窗口',
    )
  if (body.unchanged) {
    if (!since || body.version !== since || cmd.action !== 'sync' || ack.length)
      throw Error('本机服务返回的账本版本无效。')
    return { accepted: true, unchanged: true }
  }
  const { version, deltaFrom, ...snapshot } = body
  if (
    deltaFrom !== undefined &&
    (!delta ||
      deltaFrom !== since ||
      typeof version !== 'string' ||
      !version ||
      !Array.isArray(snapshot.jobs))
  )
    throw Error('本机服务返回的增量账本版本无效。')
  return { accepted: true, snapshot, version, deltaFrom }
}
async function request(route: 'harness' | 'tools' | 'duty', data: unknown, signal?: AbortSignal) {
  const response = await post(route, data, signal, '请先启动本机服务，在服务版工作台中使用此功能。')
  if (response.status === 413) {
    discard(response)
    throw Error('资料过大，请精简后再试。')
  }
  if (response.status === 403) {
    discard(response)
    throw Error('页面授权已失效，请刷新页面重新连接。')
  }
  if (response.status === 404 && route === 'harness') {
    discard(response)
    throw Error('本机服务缺少员工后台，请从新版运行包重新启动服务。')
  }
  const entry = route === 'harness' && (data as { op?: string } | null)?.op === 'entry'
  const result = await response.json(entry ? 2 * 1024 * 1024 : undefined)
  if (!response.ok) throw Error(result.error || '本机服务未完成请求。')
  return result
}
export function callHarness(company: string, command: object, signal?: AbortSignal) {
  return request('harness', { ...command, company, client: identity() }, signal)
}
export function callTools(data: unknown, signal?: AbortSignal) {
  return request('tools', data, signal)
}
export function interactiveDuty(
  client: string,
  company: string,
  cmd: object,
  signal: AbortSignal,
): Promise<Pick<ReceiptBatch, 'jobs'>> {
  return request('duty', { ...cmd, client, company, view: 'receipt' }, signal)
}
