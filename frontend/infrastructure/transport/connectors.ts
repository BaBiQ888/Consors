import { hasLocalService, post } from './http'

export async function researchRequest(data: object, signal: AbortSignal) {
  const response = await post('browser', data, signal, '请从本机服务版打开网页调研。')
  const result = await response.json()
  if (!response.ok) throw Error(result.error || '未能读取网页，请核对服务版本。')
  return result
}

export async function browserRequest(data: object, signal: AbortSignal) {
  const response = await post('browser', data, signal, '请从本机工作台访问允许的公开网页。')
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw Error(result?.error || '站点暂不可用，未自动重试。')
  return result
}

export async function embeddingsRequest(body: unknown, signal: AbortSignal) {
  const response = await post('embeddings', body, signal, '需从普通版或工具版启动本机服务。')
  const data = await response.json()
  if (!response.ok) throw Error(data.error || '请检查本机服务。')
  return data
}

export async function dynamicRequest(data: object, signal?: AbortSignal) {
  const response = await post('dynamic', data, signal, '请在本机服务中检查 Playwright。')
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw Error(result?.error || '浏览器服务未返回结果。')
  return result
}

export async function appsRequest(data: object, signal: AbortSignal) {
  const offline = '请在本机工作台打开应用交付。'
  if (!hasLocalService()) throw Error(offline)
  let response, result
  try {
    response = await post('apps', data, signal, offline)
    result = await response.json()
  } catch {
    throw Error('未收到本机服务回执。若已确认发送，请先核对外部应用记录，勿重复操作。')
  }
  if (!response.ok) throw Error(result?.error || '应用连接失败，请检查本机服务。')
  return result
}
