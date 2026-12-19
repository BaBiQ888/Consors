import type { Command, View } from '../../../shared/domain/platform/persistentWorkspace-store'
import { identity } from './client'
import { hasLocalService, post } from './http'

export async function runtime<T>(data: object, signal: AbortSignal): Promise<T> {
  const offline = '请从本机服务打开工作台。'
  if (!hasLocalService()) throw Error(offline)
  let res
  try {
    res = await post('runtime', data, signal, offline)
  } catch {
    throw Error('与本机服务的连接已断开。请检查服务后重新预览。')
  }
  signal.throwIfAborted()
  if (res.status === 403) throw Error('页面授权已失效，请刷新后重试。')
  const result = await res.json().catch(() => undefined)
  signal.throwIfAborted()
  if (!res.ok || !result)
    throw Error(typeof result?.error === 'string' ? result.error : '本机运行服务暂不可用。')
  return result
}

export async function verifyTotals(
  values: number[],
  signal: AbortSignal,
): Promise<{ node: unknown; python: unknown }> {
  const response = await post(
    'recipe',
    { action: 'totals', values, confirmed: true },
    signal,
    '需从普通版或工具版启动本机服务。',
  )
  const data = await response.json()
  if (!response.ok) throw Error(data.error || '本机校验未完成。')
  return data
}

export async function workspaceRequest(
  company: string,
  command: Command,
  signal: AbortSignal,
): Promise<View> {
  const res = await post(
    'workspace',
    { client: identity(), company, command },
    signal,
    '工作区服务暂不可用，请重新读取。',
  )
  const result = await res.json().catch(() => null)
  signal.throwIfAborted()
  if (!res.ok || !result?.page) throw Error(result?.error || '工作区服务暂不可用，请重新读取。')
  return result
}

export async function desktopRequest<T>(
  company: string,
  command: object,
  signal?: AbortSignal,
): Promise<T> {
  const offline = '请从本机服务打开。'
  if (!hasLocalService()) throw Error(offline)
  let res
  try {
    res = await post('desktop', { company, client: identity(), command }, signal, offline)
  } catch {
    throw Error('连接中断，请刷新交付目录核对结果。')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw Error(data?.error || '本机交付未完成，请刷新后重试。')
  return data
}

export type MarketProof = {
  text: string
  checks: string[]
  attempts: number
  units: number
  estimateCents: number
}

export async function verifyMarket(signal: AbortSignal): Promise<MarketProof> {
  const response = await post(
    'market',
    { op: 'verify', approved: true },
    signal,
    '请从本机服务打开后重试。',
  )
  if (!response.ok) throw Error('未完成')
  const result = await response.json()
  if (!Array.isArray(result.checks) || typeof result.text !== 'string') throw Error('回执不完整')
  return result
}
