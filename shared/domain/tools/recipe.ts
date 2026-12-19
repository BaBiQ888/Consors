import { delimited } from '../projects/tabular'

export const recipeExample = '场次,展区,余位\n10:00,主展厅,24\n14:30,创意工坊,8'
export function columns(text: string) {
  if (!text.trim() || text.length > 30000) throw Error('请输入含标题行的 CSV，最多 30000 字。')
  const input = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trimEnd()
  const [head, ...rows] = delimited(input, ',')
  if (!rows.length) throw Error('请在标题下方提供至少一行数字。')
  const choices = head.flatMap((h, i) => {
    const name = h.trim()
    if (!name || name.length > 48 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name)) return []
    const values = rows.map((r) => r[i].trim())
    if (!values.every((s) => /^-?\d{1,10}$/.test(s) && Math.abs(Number(s)) <= 1e9)) return []
    return [{ index: i, name, values: values.map(Number) }]
  })
  if (!choices.length) throw Error('未找到完整的整数列。请核对分隔符、标题、空值和数字范围。')
  return choices
}
export function totals(values: number[]) {
  return [
    values.length,
    values.reduce((a, b) => a + b, 0),
    Math.min(...values),
    Math.max(...values),
  ]
}
export function report(title: string, summary: number[], dual: boolean) {
  const [count, total, min, max] = summary
  return [
    title + '合计 ' + total + '。',
    '本次统计 ' + count + ' 条记录，最小值 ' + min + '，最大值 ' + max + '。',
    dual ? '本机 Python 与 Node.js 分别汇总，结果一致。' : '本次计算在浏览器中完成。',
  ].join('\n')
}
