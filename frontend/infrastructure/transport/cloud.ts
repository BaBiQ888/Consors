import { record } from '../../../shared/contracts/agent-runtime'
import { boundedJson } from '../../../shared/contracts/bytes'
import { hasCloudService, post } from './http'

export class CloudError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export async function cloudRequest<T>(data: object, signal?: AbortSignal): Promise<T> {
  const missing = '请从服务版打开工作台。'
  if (!hasCloudService()) throw new CloudError(missing, 0)
  let response: Response
  try {
    response = await post('cloud', data, signal, missing)
  } catch {
    throw new CloudError('连接中断。请先刷新列表确认云端版本，再决定是否重试。', 0)
  }
  // A single 8 MiB snapshot can double when escaped inside a JSON string.
  const limit = response.ok ? 17 * 1024 * 1024 : 64 * 1024
  const result = await boundedJson(response, limit, signal).catch(() => null)
  if (!response.ok) {
    const msg =
      record(result) && typeof result.error === 'string' && result.error.length < 200
        ? result.error
        : ''
    throw new CloudError(msg || '服务暂时无法完成请求，请刷新页面后重试。', response.status)
  }
  if (!result || typeof result !== 'object') throw new CloudError('服务响应格式不正确。', 0)
  return result as T
}
