import { bounds } from './documents'
export function ensure(
  value: unknown,
  message = '文件格式不正确、含加密内容或结构不受支持。',
): asserts value {
  if (!value) throw Error(message)
}
export function rectangular(rows: string[][]) {
  const width = Math.max(1, ...rows.map((r) => r.length))
  ensure(rows.length <= bounds.rows && width <= bounds.cols, '单张工作表最多 200 行和 26 列。')
  return (rows.length ? rows : [[]]).map((row) =>
    Array.from({ length: width }, (_, i) => row[i] ?? ''),
  )
}
export function delimited(text: string, delimiter: string) {
  const rows: string[][] = []
  let row: string[] = [],
    field = '',
    quoted = false
  const cell = () => {
    row.push(field)
    ensure(row.length <= bounds.cols, '单张工作表最多 26 列。')
    field = ''
  }
  const line = () => {
    cell()
    rows.push(row)
    ensure(rows.length <= bounds.rows, '单张工作表最多 200 行。')
    row = []
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"' && !field) quoted = true
    else if (ch === delimiter) cell()
    else if (ch === '\n') line()
    else field += ch
  }
  ensure(!quoted, 'CSV 引号不匹配，请先检查分隔符。')
  if (row.length || field || !text.endsWith('\n')) line()
  return rectangular(rows)
}
