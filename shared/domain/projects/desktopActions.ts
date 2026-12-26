import { bounds, formula, type Draft } from './documents'
import { mimeType, writeOffice } from './documentsWrite'

export type DesktopActionInput = { name: string; text: string; goal?: string }
export const desktopFormats = {
  docx: { label: 'Word', mime: mimeType.docx, app: 'Microsoft Word' },
  xlsx: { label: 'Excel', mime: mimeType.xlsx, app: 'Microsoft Excel' },
  txt: { label: '纯文本', mime: 'text/plain;charset=utf-8', app: '文本编辑' },
}
export type DesktopFormat = keyof typeof desktopFormats
export const maxDesktopFile = 1000000
const extension = /\.(?:txt|md|csv|tsv|docx|xlsx|pptx)$/i
const unsafe =
  /[\0-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufeff\ufffe\uffff\ud800-\udfff]/u

function base(name: string) {
  const title = typeof name === 'string' ? name.trim().replace(extension, '') : ''
  if (
    !title ||
    title !== title.trim() ||
    title.startsWith('.') ||
    title.endsWith('.') ||
    title.includes('..') ||
    unsafe.test(title) ||
    /[\\/:*?"<>|\n\t\r]/.test(title.normalize('NFKC')) ||
    title.length > 80 ||
    new TextEncoder().encode(title.normalize('NFD')).length > 240
  )
    throw Error('请使用不含路径和特殊符号的单行文件名，主名最多 80 字。')
  return title
}

function grid(text: string) {
  const rows = text.split('\n').map((line) => line.split('\t'))
  const width = Math.max(...rows.map((row) => row.length))
  if (rows.length >= bounds.rows || width >= bounds.cols)
    throw Error('Excel 最多接收 199 行、25 列。请精简，或改用 Word 和纯文本。')
  const header = [
    '行号',
    ...Array.from({ length: width }, (_, i) => (width === 1 ? '原文' : '第 ' + (i + 1) + ' 列')),
  ]
  const data = rows.map((row, i) => [
    String(i + 1),
    ...Array.from({ length: width }, (_, j) => {
      const raw = row[j] ?? ''
      if (raw.length > 4000) throw Error('单个 Excel 单元格最多 4,000 字。')
      // This is a text handoff. Explicitly neutralise even M18's allow-listed formulas.
      return formula.test(raw) ? "'" + raw : raw
    }),
  ])
  return [header, ...data]
}

// The local service bundles this same encoder. No user-supplied Office archive,
// application name or binary data crosses the desktop write boundary.
export function prepareDesktopFile(input: DesktopActionInput, format: DesktopFormat = 'docx') {
  if (!input || typeof format !== 'string' || !Object.hasOwn(desktopFormats, format))
    throw Error('请选择 Word、Excel 或纯文本。')
  const title = base(input.name)
  const text = typeof input.text === 'string' ? input.text.replace(/\r\n?/g, '\n') : ''
  if (!text.trim() || text.length > 30000 || unsafe.test(text))
    throw Error('请输入 1 至 30,000 字的有效正文，移除控制字符。')
  if (format === 'docx' && text.split('\n').length > 8000)
    throw Error('Word 最多接收 8,000 行，请减少分段或改用纯文本。')
  const goal = input.goal ?? ''
  if (typeof goal !== 'string' || goal.length > 2000 || unsafe.test(goal))
    throw Error('请检查任务目标，最多 2,000 字。')
  const rows = format === 'xlsx' ? grid(text) : undefined
  const content: Draft['content'] = rows
    ? { kind: 'xlsx', sheets: [{ name: '交付原文', rows }] }
    : { kind: 'docx', text }
  const bytes =
    format === 'txt'
      ? new TextEncoder().encode(text)
      : writeOffice({ title, source: '桌面操作', content }, { preserveNumericText: true })
  if (bytes.length > maxDesktopFile) throw Error('生成文件过大，请缩减内容。')
  return { name: title + '.' + format, text, goal, format, bytes, rows }
}
export type PreparedDesktopFile = ReturnType<typeof prepareDesktopFile>
