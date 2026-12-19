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
