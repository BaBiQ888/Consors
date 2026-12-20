import { isProtocol, validPrices, type Protocol } from '../../../shared/contracts/model-protocols'
import { record } from '../../../shared/contracts/agent-runtime'
import { boundedJson, discard } from '../../../shared/contracts/bytes'
import type { Generator, ModelInfo } from '../../../shared/domain/employees/pi'
import type { checkModel } from '../../../shared/domain/quality/modelCheck'
import { modelInfo, post } from './http'

// A legacy gateway can ignore a fetch abort, including while reading the body.
// Detach only this local invocation. Duty jobs keep their server-side lease.
async function untilAbort<T>(signal: AbortSignal, start: () => Promise<T>) {
  signal.throwIfAborted()
  let abort!: () => void
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([start(), cancelled])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

export const invoke: Generator = async (input, signal) => {
  const info = modelInfo()
  const offline = '当前是单文件版，请通过本地模型服务启动，或改用资料摘录。'
  if (!info) throw Error(offline)
  let response: Response
  try {
    response = await untilAbort(signal, () => post('generate', input, signal, offline, info))
  } catch {
    throw Error(signal.aborted ? '执行已停止' : '无法连接本机服务，请确认启动窗口仍在运行。')
  }
  const result = await boundedJson(response, 1024 * 1024, signal)
  if (!response.ok) {
    const error = record(result) && typeof result.error === 'string' && result.error
    throw Error(error || '模型请求未成功')
  }
  if (!record(result) || typeof result.body !== 'string' || !result.body.trim())
    throw Error('模型没有返回正文，请重试')
  const usage = record(result.usage) ? result.usage : {}
  const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
  return { body: result.body, usage: { input: count(usage.input), output: count(usage.output) } }
}

export function modelCheck(
  approved: ModelInfo,
  client: string,
  company: string,
): Parameters<typeof checkModel>[1] {
  return async (command, signal) => {
    const changed = '服务配置已更新，请刷新后重新授权。'
    const response = await post(
      'duty',
      { ...command, client, company, view: 'receipt' },
      signal,
      changed,
      approved,
    )
    if (response.status === 403) {
      discard(response)
      throw Error(changed)
    }
    const data = await response.json(17 * 1024 * 1024)
    if (!response.ok) throw Error(data.error || '本机服务未完成请求，请先核对秘书简报。')
    return data
  }
}


export type ConnectionSummary = {
  alias: string
  model: string
  origin: string
  protocol: Protocol
  hasKey: boolean
  prices: [number, number] | null
}

function summary(value: unknown): value is ConnectionSummary {
  return record(value) && typeof value.alias === 'string' && typeof value.model === 'string' &&
    typeof value.origin === 'string' && typeof value.hasKey === 'boolean' && isProtocol(value.protocol) &&
    (value.prices === null || validPrices(value.prices))
}

export async function modelConnections(command: object, signal: AbortSignal) {
  let data: unknown
  let response: Response
  try {
    response = await post('modelConnections', command, signal, '请使用本机服务。')
    data = await boundedJson(response, 64 * 1024, signal)
  } catch {
    throw Error('未收到配置回执，请刷新工作台核对。')
  }
  if (response.status === 404) throw Error('当前服务未开启本机模型配置。请由管理员在服务端配置协议、地址和模型。')
  if (!response.ok) throw Error(record(data) && typeof data.error === 'string' ? data.error : '模型配置未完成。')
  if (!record(data) || typeof data.version !== 'string' || typeof data.restart !== 'boolean' ||
      typeof data.fixedDefault !== 'boolean' || typeof data.defaultAlias !== 'string' ||
      !Array.isArray(data.connections) || data.connections.length > 24 || !data.connections.every(summary))
    throw Error('连接清单格式异常，请核对服务版本。')
  return { priceUpdates: data.priceUpdates === true, version: data.version, restart: data.restart, defaultAlias: data.defaultAlias,
    fixedDefault: data.fixedDefault, connections: data.connections }
}
