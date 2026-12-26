import { check } from './validation.ts'

// The employee chooses which source lines to add; the platform does the
// arithmetic and cites the lines. Models are unreliable at sums, so a total
// that matters for a delivery should come from this rule.
const aggregate =
  /(?:合计|共计|总计|总数|总额|一共|总共|汇总数|\btotal)\s*(?:为|有|[:：=])?\s*(\d+)(?![\d.,])/i
const units = '席|人|个|元|件|份|张|本|册|台|次|位|单|箱|套|吨|公斤|万元|名'
const single = new RegExp('^([^\\d]*?)(0|[1-9]\\d{0,9})\\s*(' + units + ')?[。！!]?$')
export const maxSumLines = 24

// One unambiguous non-negative integer per line. A decimal, sign, range,
// date, reference, second value or an existing total line is rejected rather
// than silently dropped.
export function measuredLine(line: string) {
  const match = line.trim().match(single)
  if (
    !match ||
    aggregate.test(line) ||
    /[-+−＋－~约.·/,，]\s*$/.test(match[1] ?? '') ||
    Number(match[2]) > 1_000_000_000
  )
    return
  return { value: Number(match[2]), unit: match[3] || '' }
}

export function sumLines(source: string, lines: readonly number[]) {
  const rows = source.split(/\r\n?|\n/)
  check(
    lines.length >= 2 &&
      lines.length <= maxSumLines &&
      new Set(lines).size === lines.length &&
      lines.every((n) => Number.isSafeInteger(n) && n >= 1 && n <= rows.length),
    '请提供 2 至 24 个不重复且存在的行号。',
  )
  const items = lines.map((n) => measuredLine(rows[n - 1] ?? ''))
  const unit = items[0]?.unit
  check(
    items.every((item) => item && item.unit === unit),
    '求和需至少两行同单位明细，每行只含一个非负整数，不能重复累计合计行。',
  )
  const total = items.reduce((sum, item) => sum + item!.value, 0)
  return '第 ' + lines.join('、') + ' 行合计 ' + total + (unit ? ' ' + unit : '') + '。'
}
