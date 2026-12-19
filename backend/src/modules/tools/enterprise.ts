import { boundedJson, discard, readBounded } from '../../../../shared/contracts/bytes.ts'
import { record, type Environment, type Transport } from './input.ts'
import type { DeliveryState } from './application/delivery.ts'

type OutlookApp = 'outlook-mail' | 'outlook-event'
const endpoint = 'https://graph.microsoft.com'
const mailbox = /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i

function account(value: string | undefined) {
  const address = value?.trim().toLowerCase() ?? ''
  if (address.length > 254 || !mailbox.test(address)) throw Error('请配置单个测试邮箱。')
  return address
}

function eventDates(day: unknown) {
  if (typeof day !== 'string' || !/^(19|20|21)\d\d-\d\d-\d\d$/.test(day)) {
    throw Error('请提供 YYYY-MM-DD 格式的日程日期。')
  }
  const epoch = Date.parse(day + 'T00:00:00Z')
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString().slice(0, 10) !== day) {
    throw Error('日程日期无效。')
  }
  const midnight = (time: number) => ({
    dateTime: new Date(time).toISOString().slice(0, 19),
    timeZone: 'UTC',
  })
  return { day, start: midnight(epoch), end: midnight(epoch + 86400000) }
}

// Bind a server-selected test account and audience. Neither recipients nor
// credentials can be supplied via the tool input or inferred from a message.
export function outlookTarget(
  app: OutlookApp,
  company: string,
  text: string,
  day: unknown,
  env: Environment,
) {
  if (env.CONSORS_GRAPH_TEST_COMPANY !== company) throw Error('当前公司未启用测试邮箱。')
  const mail = app === 'outlook-mail'
  const sender = account(env.CONSORS_GRAPH_TEST_ACCOUNT)
  const recipient = mail ? account(env.CONSORS_GRAPH_TEST_RECIPIENT) : ''
  const token = (mail ? env.CONSORS_GRAPH_MAIL_TOKEN : env.CONSORS_GRAPH_CALENDAR_TOKEN)?.trim()
  if (!token || !/^[!-~]{1,8192}$/.test(token)) throw Error('请核对测试账号的访问令牌。')
  const split = text.indexOf('\n\n')
  const subject = text.slice(0, split)
  const content = text.slice(split + 2)
  if (split < 1 || split > 150 || /[\n\t]/.test(subject) || !subject.trim() || !content.trim()) {
    throw Error('请提供单行标题和非空正文。')
  }
  const dates = mail ? undefined : eventDates(day)
  const url = endpoint + '/v1.0/users/' + encodeURIComponent(sender) + (mail ? '/sendMail' : '/events')
  const label = dates ? sender + ' · ' + dates.day + ' 全天（UTC）' : sender + ' → ' + recipient
  const auth = dates ? '写入测试日历 · 不邀请参会人' : '测试邮件 · 仅发送纯文本'
  return { adapter: 'outlook' as const, url, token, recipient, subject, content, dates, preview: { label, endpoint, auth } }
}

export async function postOutlook(
  target: ReturnType<typeof outlookTarget>,
  id: string,
  transport: Transport,
  signal: AbortSignal,
): Promise<DeliveryState> {
  const { url, token, subject, content, dates, recipient } = target
  const body = { contentType: 'Text', content }
  const payload = dates
    ? {
        subject, body, start: dates.start, end: dates.end, isAllDay: true, isReminderOn: false,
        transactionId: id,
      }
    : { message: { subject, body, toRecipients: [{ emailAddress: { address: recipient } }] } }
  const response = await transport(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal,
    body: JSON.stringify(payload),
  })
  if (signal.aborted || response.redirected) {
    discard(response)
    return 'unknown'
  }
  if (!dates && response.status === 202) {
    const bytes = await readBounded(response.body, 0, signal)
    return bytes?.length === 0 ? 'sent' : 'unknown'
  }
  if (dates && response.status === 201) {
    const event = await boundedJson(response, 65536, signal)
    if (record(event) && !Object.hasOwn(event, 'error') &&
        typeof event.id === 'string' && event.id.trim() && event.id.length <= 2048 &&
        (event.transactionId === undefined || event.transactionId === id)) return 'sent'
    return 'unknown'
  }
  discard(response)
  return [400, 401, 403, 404].includes(response.status) ? 'refused' : 'unknown'
}
