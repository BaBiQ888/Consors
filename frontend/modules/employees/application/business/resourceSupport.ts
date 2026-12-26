import { asText, saveRevision } from '../../../../../shared/domain/projects/documents'
import type { Company } from '../../../../../shared/domain/office/model'
import type { BusinessContext } from './contracts'
import { change } from './contracts'
import type { Prepared } from '../companyOrders'

export type Fields = Record<string, string>

export function split(raw: string) {
  const items = raw.split(/[,，、]/).map(s => s.trim())
  if (items.some(s => !s) || new Set(items).size !== items.length) throw Error('请用逗号分隔不重复的条目。')
  return items
}
export function selection(raw: string, size: number) {
  return split(raw).map(v => {
    if (!/^[1-9]\d*$/.test(v) || Number(v) > size) throw Error('选择超出当前结果范围。')
    return Number(v) - 1
  })
}

export function page<T>(rows: T[], offset = '0') {
  const start = Number(offset)
  if (!/^\d+$/.test(offset) || !Number.isSafeInteger(start) || start > rows.length) throw Error('分页起点不正确。')
  return { observation: { total: rows.length, items: rows.slice(start, start + 20),
    nextOffset: start + 20 < rows.length ? String(start + 20) : undefined } }
}

// The assistant selects a source by handle. Text stays inside the local action.
export async function material({ c, ports, signal }: BusinessContext, { body, file }: Fields, max = 30000) {
  if (!!body === !!file) throw Error('请按本操作的字段说明提供资料原文或文件编号，二选一。')
  let text = body
  if (file === 'attachment') {
    const attachment = ports.attachment
    if (!attachment || attachment.size > max * 4) throw Error('请附上大小合适的 UTF-8 文本文件。')
    text = await attachment.text()
    signal.throwIfAborted()
  } else if (file) {
    const doc = c.m18?.files.find(f => f.id === file)?.versions.at(-1)
    if (!doc) throw Error('本公司找不到对应的办公文件。')
    text = asText(doc.content)
  }
  if (!text.trim() || text.length > max || /[\0\ufffd]/.test(text))
    throw Error('资料须为有效文本，最多 ' + max + ' 字。')
  return text
}
export const sourceHint = 'body 正文或 file 本公司办公文件编号或 attachment 附件，三选一。'
export function documentCopy(c: Company, title: string, text: string, source: string) {
  return saveRevision(c, { title, source, content: { kind: 'docx', text } })
}
export function copy(ctx: BusinessContext, title: string, text: string, source: string) {
  const id = documentCopy(ctx.c, title, text, source)
  return change(ctx.draft, source + ' · 新建文档 ' + title, [text, '这是独立副本，原件撤回后仍保留。'], { staged: true, id }, 'local')
}

// Preview text is operator-only. Neither the model observation nor company events
// contain the original or the resulting extract.
export function show(title: string, body: string, details: object = {}): Prepared {
  return { observation: { staged: true, ...details }, preview: [title], effect: 'read',
    execute: async signal => {
      signal.throwIfAborted()
      return title + '\n' + body
    } }
}
export function live(ctx: BusinessContext, signal: AbortSignal) {
  signal.throwIfAborted()
  const fresh = ctx.ports.read()
  if (!ctx.ports.current() || fresh.id !== ctx.c.id) throw Error('公司或服务已变更。')
  return fresh
}
