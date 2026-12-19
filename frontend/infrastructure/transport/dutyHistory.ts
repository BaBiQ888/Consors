import { boundedJson, discard } from '../../../shared/contracts/bytes.mjs'
import { identity } from './client'
import { post } from './http'

// This read must never acknowledge receipts or advance the normal sync version.
export async function requestDutyHistory(
  company: string,
  limit: number,
  cursor: string | undefined,
  lifetime: AbortSignal,
) {
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(10000)])
  const response = await post(
    'duty',
    { client: identity(), company, action: 'sync', view: 'history', limit, cursor },
    signal,
    '请从本机服务打开秘书简报。',
  )
  if (!response.ok) {
    discard(response)
    if (response.status === 403) throw Error('页面授权已失效，请重新加载页面。')
    if (response.status === 400 && cursor) throw Error('翻页信息已失效，请刷新回到第一页。')
    throw Error('无法读取历史回执，请检查本机服务后刷新。')
  }
  // An older server may ignore the view and return its entire company ledger.
  return boundedJson(response, 64 * 1024, signal)
}
