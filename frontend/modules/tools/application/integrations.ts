import { formats58, prepare58, type Prepared58 } from '../../../../shared/domain/projects/desktopActions'

export type App = 'mail' | 'calendar' | 'feishu' | 'wecom' | 'github'
  | 'outlook-mail' | 'outlook-event' | 'docx' | 'xlsx'
export type OnlineApp = Exclude<App, 'mail' | 'calendar' | 'docx' | 'xlsx'>
export type Issue = { number: number; title: string }
export type Preview = {
  app: OnlineApp
  nonce: string
  expires: number
  label: string
  endpoint: string
  auth: string
  text: string
  day?: string
}
export type Draft = { title: string; body: string }
export function byteCount(value: string) {
  let count = 0
  for (const char of value) {
    const cp = char.codePointAt(0)!
    count += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4
  }
  return count
}
export const sample: Draft = {
  title: '云笺试用评审',
  body: '请核对两项准备工作。\n1. 陈一负责合并离线草稿。\n2. 吴桐负责复测断网恢复。\n\n上线日期待负责人确认。',
}
export function nextDay() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((x) => String(x).padStart(2, '0'))
    .join('-')
}
export function message(draft: Draft) {
  return [draft.title, draft.body].join('\n\n').replace(/\r\n?/g, '\n')
}

function validate({ title, body }: Draft) {
  if (!title.trim() || title.length > 150 || /[\r\n\t]/.test(title))
    throw Error('请填写 1 至 150 字的单行标题。')
  if (!body.trim() || body.length > 80000)
    throw Error('请填写 1 至 80,000 字的正文，过长的材料请先摘选。')
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(title + body))
    throw Error('资料中含有控制字符或无效文字，请清理后再试。')
}

// Fold by UTF-8 octets, preserving Unicode scalar boundaries.
function fold(text: string, width: number, continuation = width) {
  const lines = []
  let line = ''
  let bytes = 0
  for (const char of text) {
    const size = byteCount(char)
    if (bytes + size > width) {
      lines.push(line)
      width = continuation
      line = ''
      bytes = 0
    }
    line += char
    bytes += size
  }
  lines.push(line)
  return lines
}

function base64(s: string) {
  const bytes = new TextEncoder().encode(s)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

export function mailDraft(draft: Draft, to = '') {
  validate(draft)
  // A single optional mailbox only. No display names or user-written headers.
  if (
    to &&
    (to.length > 254 ||
      !/^[a-zA-Z0-9_+%-]+(?:\.[a-zA-Z0-9_+%-]+)*@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(to))
  )
    throw Error('收件人可留空，或只填写一个普通邮箱地址。')
  const title = fold(draft.title, 42)
    .map((part) => '=?UTF-8?B?' + base64(part) + '?=')
    .join('\r\n ')
  const body = base64(draft.body.replace(/\r\n?|\n/g, '\r\n'))
  return [
    'X-Unsent: 1',
    ...(to ? ['To: ' + to] : []),
    'Subject: ' + title,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    ...(body.match(/.{1,76}/g) || []),
    '',
  ].join('\r\n')
}

export function calendarDraft(draft: Draft, day: string) {
  validate(draft)
  if (!/^(19|20|21)\d\d-\d\d-\d\d$/.test(day)) throw Error('请选择日程日期。')
  const date = Date.parse(day + 'T00:00:00Z')
  if (!Number.isFinite(date) || new Date(date).toISOString().slice(0, 10) !== day)
    throw Error('日程日期无效。')
  const escape = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/\r\n?|\n/g, '\\n')
      .replace(/[;,]/g, (ch) => '\\' + ch)
  const uid = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const end = new Date(date + 86400000).toISOString().slice(0, 10).replace(/-/g, '')
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Consors//Delivery//ZH',
    'BEGIN:VEVENT',
    'UID:' + uid + '@consors.local',
    'DTSTAMP:' + stamp,
    'DTSTART;VALUE=DATE:' + day.replace(/-/g, ''),
    'DTEND;VALUE=DATE:' + end,
    'SUMMARY:' + escape(draft.title),
    'DESCRIPTION:' + escape(draft.body),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map((line) => fold(line, 75, 74).join('\r\n '))
    .join('\r\n')
}

export function downloadDraft(draft: Draft, app: 'mail' | 'calendar', to: string, day: string) {
  const mail = app === 'mail'
  const blob = new Blob([mail ? mailDraft(draft, to) : calendarDraft(draft, day)], {
    type: mail ? 'message/rfc822' : 'text/calendar;charset=utf-8',
  })
  const title = [...draft.title.replace(/[\\/:*?"<>|]/g, '-').trim()].slice(0, 48).join('')
  download(blob, 'Consors-' + title + (mail ? '.eml' : '.ics'))
}

export function officeDraft(draft: Draft, format: 'docx' | 'xlsx') {
  return prepare58({ name: draft.title, text: draft.body }, format)
}

export function downloadOffice(prepared: Prepared58) {
  const blob = new Blob([new Uint8Array(prepared.bytes)], { type: formats58[prepared.format].mime })
  download(blob, prepared.name)
}

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(blob)
  try {
    a.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
}

export { appsRequest } from '../../../infrastructure/transport/connectors'
