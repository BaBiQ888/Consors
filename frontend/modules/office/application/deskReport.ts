import type { DeskFile } from './deskWork'

// Only the delivery body participates in recognition. Filenames and remote
// URLs in a report never authorize disk reads, network requests or scripts.
function embeddedPng(body: string) {
  const data = /!\[[^\]\n]{0,150}\]\((data:image\/png;base64,([a-zA-Z0-9+/]{32,100000}={0,2}))\)/.exec(body)
  if (!data) return
  try {
    const bytes = Uint8Array.from(atob(data[2].slice(0, 32)), c => c.charCodeAt(0))
    const header = new DataView(bytes.buffer)
    const w = header.getUint32(16), h = header.getUint32(20)
    if (header.getUint32(0) === 0x89504e47 && header.getUint32(12) === 0x49484452 &&
      w && h && w <= 4096 && h <= 4096 && w * h <= 8000000) return data[1]
  } catch { /* A malformed inline image remains plain text. */ }
}

function rowsOf(text: string) {
  const rows = text.split('\n').slice(0, 202).map(line => line.trim())
  const at = rows.findIndex((line, i) => i > 0 && line.includes('|') &&
    /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(line))
  const header = at > 0 ? at - 1 : 0
  const split = at > 0 ? '|' : rows[0].includes('\t') ? '\t' : ','
  const cells = (line: string) => (split === '|' ? line.replace(/^\||\|$/g, '') : line).split(split).map(s => s.trim())
  const cols = cells(rows[header])
  if (cols.length < 2 || cols.length > 10 || cols.some(c => !c)) return
  const data: string[][] = []
  for (const line of rows.slice(at > 0 ? at + 1 : 1)) {
    const row = cells(line)
    if (row.length !== cols.length || !line || (split === ',' && line.includes('"'))) break
    data.push(row)
  }
  if (!data.length) return
  const column = cols.findIndex((_, i) => i > 0 && data.every(row => /^-?\d+(?:\.\d+)?%?$/.test(row[i]) &&
    row[i].endsWith('%') === data[0][i].endsWith('%') && Number.isFinite(parseFloat(row[i]))))
  if (at < 0 && (column < 0 || data.length < 2)) return
  const series = column < 0 ? [] : data.slice(0, 8).map(r => ({ name: r[0], value: parseFloat(r[column]), label: r[column] }))
  return { cols, data, series, column, max: Math.max(...series.map(row => Math.abs(row.value))) || 1 }
}

export function deskReport(file: DeskFile) {
  const raw = file.body.slice(0, 100000)
  if (file.cover) return { kind: '封面', preview: raw } as const
  const png = embeddedPng(raw)
  if (png) return { kind: '图片', png, preview: file.title } as const
  const fenced = /^(?:\x60{3}|~~~)([\w+.-]*)[^\n]*\n/m.exec(raw)
  const text = fenced ? raw.slice(fenced.index + fenced[0].length).split(/\r?\n(?:\x60{3}|~~~)/, 1)[0] : raw
  if (fenced && !/^(csv|tsv|markdown|md|text|log|plaintext)$/i.test(fenced[1]) ||
    /^(?:diff --git |@@ -\d+|(?:import |export |const |def |function |class )\w+.*[({=;:])/m.test(text))
    return { kind: '代码', language: fenced?.[1] || '源码', preview: text } as const
  const checklist = text.split('\n').map(line => /^\s*[-*+]\s+\[([ xX])\]\s+(.+)/.exec(line))
    .filter(row => !!row).slice(0, 100).map(m => ({ done: m[1] !== ' ', label: m[2] }))
  if (checklist.length)
    return { kind: '清单', checklist, done: checklist.filter(row => row.done).length, preview: text } as const
  const table = rowsOf(text)
  if (table) return { kind: '数据表', ...table, preview: text } as const
  if (/^(?:[✓✔✗✘]|(?:PASS|FAIL|ERROR|WARN|ok |not ok )\b)/im.test(text))
    return { kind: '测试记录', preview: text } as const
  return { kind: '文稿', preview: raw } as const
}
