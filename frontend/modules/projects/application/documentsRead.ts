import { unzipSync, strFromU8 } from 'fflate/browser'
import { bounds, formula, titleOf, validDraft, type Content, type Draft, type Sheet } from '../../../../shared/domain/projects/documents'

import { delimited, rectangular, ensure } from '../../../../shared/domain/projects/tabular'
export { rectangular, delimited } from '../../../../shared/domain/projects/tabular'
const all = (node: Document | Element, local: string) =>
  Array.from(node.getElementsByTagNameNS('*', local))
const value = (node: Document | Element, local: string) =>
  all(node, local)
    .map((n) => n.textContent)
    .join('')
// Only undo the escape for a literal leading underscore, exactly once.
const sheetText = (cell: Element) =>
  value(cell, 't').replace(/_x005[Ff]_(?=x[0-9a-fA-F]{4}_)/g, '_')
type Read = (path: string) => Document
function open(bytes: Uint8Array) {
  let entries = 0,
    size = 0
  const contents = unzipSync(bytes, {
    filter(part) {
      ensure(++entries <= 2000, '压缩包中的文件数量超出上限。')
      // Never unpack objects, macros, external resources, images or arbitrary archive paths.
      if (
        !/^(word\/document|xl\/(workbook|sharedStrings|worksheets\/sheet\d+)|ppt\/(presentation|slides\/slide\d+))\.xml$|^(xl\/_rels\/workbook|ppt\/_rels\/presentation)\.xml\.rels$/.test(
          part.name,
        )
      )
        return false
      const n = Math.max(part.originalSize, part.size)
      size += n
      ensure(n <= 5_000_000 && size <= 12_000_000, '解压后文档过大，请拆成较小的文件。')
      return true
    },
  })
  const read: Read = (path) => {
    ensure(contents[path])
    const xml = strFromU8(contents[path])
    ensure(!/<!DOCTYPE|<!ENTITY/i.test(xml), '不能读取含外部实体声明的 XML。')
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    ensure(!all(doc, 'parsererror').length)
    return doc
  }
  return { read, contents }
}
function getPart(read: Read, root: 'xl' | 'ppt', main: string) {
  const rels = new Map<string, string>()
  for (const rel of all(read(root + '/_rels/' + main + '.xml.rels'), 'Relationship')) {
    const target = rel.getAttribute('Target'),
      id = rel.getAttribute('Id')
    if (!id || !target || rel.getAttribute('TargetMode') === 'External') continue
    rels.set(id, target.startsWith('/') ? target.slice(1) : root + '/' + target)
  }
  return (el: Element) => {
    const rid = Array.from(el.attributes).find((a) => a.localName === 'id' && a.prefix)?.value
    const path = rid && rels.get(rid)
    ensure(path && path.startsWith(root + '/'))
    return read(path)
  }
}
function paragraphs(node: Document | Element, word = false) {
  return all(node, 'p').map((p) => {
    const body = all(p, '*')
      .map((child) =>
        child.localName === 't'
          ? child.textContent
          : child.localName === 'tab'
            ? '\t'
            : child.localName === 'br'
              ? '\n'
              : '',
      )
      .join('')
    if (!word) return body
    const level = all(p, 'outlineLvl')[0]?.getAttribute('w:val')
    const style = all(p, 'pStyle')[0]
      ?.getAttribute('w:val')
      ?.match(/^Heading([123])$/i)
    const n = level != null && /^[012]$/.test(level) ? +level + 1 : style ? +style[1] : 0
    return (n ? '#'.repeat(n) + ' ' : '') + body
  })
}
function loadSheet(xml: Document, shared: string[], name: string): Sheet {
  const rows: string[][] = []
  let previous = -1
  for (const row of all(xml, 'row')) {
    const y = row.hasAttribute('r') ? Number(row.getAttribute('r')) - 1 : previous + 1
    ensure(Number.isInteger(y) && y >= 0 && y < bounds.rows, '最多支持 200 行。请先精简工作表。')
    previous = y
    while (rows.length <= y) rows.push([])
    for (const c of all(row, 'c')) {
      const ref = c.getAttribute('r')
      ensure(!ref || /^[A-Z]\d+$/.test(ref), '最多支持 A 到 Z 共 26 列。')
      const x = ref ? ref.charCodeAt(0) - 65 : rows[y].length
      const raw = value(c, 'v'),
        t = c.getAttribute('t'),
        expr = '=' + value(c, 'f')
      let result = raw
      if (formula.test(expr)) result = expr
      else if (t === 's') result = shared[Number(raw)] ?? ''
      else if (t === 'inlineStr') result = sheetText(c)
      else if (t === 'b') result = raw === '1' ? 'TRUE' : 'FALSE'
      else if (expr !== '=' && !raw) result = "'" + expr
      rows[y][x] = result
    }
  }
  return { name, rows: rectangular(rows) }
}
function readPackage(bytes: Uint8Array, ext: string): Content {
  const { read, contents } = open(bytes)
  if (ext === 'docx') {
    const doc = read('word/document.xml')
    ensure(doc.documentElement.localName === 'document')
    return { kind: ext, text: paragraphs(doc, true).join('\n') }
  }
  if (ext === 'xlsx') {
    const part = getPart(read, 'xl', 'workbook')
    const list = all(read('xl/workbook.xml'), 'sheet')
    ensure(list.length && list.length <= bounds.sheets, '工作簿需包含 1 至 12 张工作表。')
    const shared = contents['xl/sharedStrings.xml']
      ? all(read('xl/sharedStrings.xml'), 'si').map(sheetText)
      : []
    return {
      kind: ext,
      sheets: list.map((s) => loadSheet(part(s), shared, s.getAttribute('name') || '')),
    }
  }
  const part = getPart(read, 'ppt', 'presentation')
  const list = all(read('ppt/presentation.xml'), 'sldId')
  ensure(list.length && list.length <= bounds.slides, '演示文稿需包含 1 至 60 页。')
  const slides = list.map((s) => {
    const lines = paragraphs(part(s))
    return { title: lines.shift() || '', body: lines.join('\n') }
  })
  return { kind: 'pptx', slides }
}
export function readFile(name: string, bytes: Uint8Array): Draft {
  const ext = name.split('.').at(-1)?.toLowerCase() || ''
  ensure(bytes.length && bytes.length <= 12_000_000, '文件应非空，不超过 12 MB。')
  let content: Content
  if (['docx', 'xlsx', 'pptx'].includes(ext)) content = readPackage(bytes, ext)
  else {
    ensure(
      ['md', 'txt', 'csv', 'tsv'].includes(ext),
      '请选择 DOCX、XLSX、PPTX、TXT、MD、CSV 或 TSV。',
    )
    ensure(bytes.length <= 500000, '文本文件过大。')
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n')
    content =
      ext === 'csv' || ext === 'tsv'
        ? {
            kind: 'xlsx',
            sheets: [{ name: 'Sheet1', rows: delimited(text, ext === 'csv' ? ',' : '\t') }],
          }
        : { kind: 'docx', text }
  }
  const draft = { title: titleOf(name), source: name.slice(0, 200), content }
  ensure(
    validDraft(draft),
    '超过限制。正文最多 8 万字，表格共 6000 个单元格，演示页标题 300 字、每页正文 1.2 万字。',
  )
  return draft
}
