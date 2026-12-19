import type { Company, Staff } from '../office/model'
import type { Receipt } from '../../application/duty'
import { log, uid } from '../office/journal'

export const periods = { today: '今天', week: '近 7 天', month: '近 30 天', all: '全部' }
export type Period = keyof typeof periods
export const kinds = { income: '业务收入', expense: '其他成本' }
export type FinanceEntry = {
  id: string
  kind: keyof typeof kinds
  amount: number
  day: string
  target: string
  note: string
  recorded: number
  voided?: number
}
export type M19Data = { entries: FinanceEntry[] }

export function localDay(ms: number) {
  const date = new Date(ms)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
}
function realDay(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    /^(19|20|21)\d\d-\d\d-\d\d$/.test(s) &&
    !isNaN(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  )
}
const stamp = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 8640000000000000
const id = (v: string) => typeof v === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(v)
const ceiling = 1_000_000_000_000
const validAmount = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= ceiling
export function money(value: number) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 6,
  }).format(value / 1e6)
}
export function amountOf(s: string) {
  const [whole, digits = ''] = s.trim().split('.')
  if (!/^\d{1,7}(?:\.\d{1,6})?$/.test(s.trim())) return 0
  const n = Number(whole) * 1e6 + Number(digits.padEnd(6, '0'))
  return validAmount(n) ? n : 0
}
function targets(c: Company) {
  return new Map([
    ...c.tasks.filter((t) => !!t.work).map((t) => [t.id, t.title] as const),
    ...(c.projects ?? []).map((p) => [p.id, p.title] as const),
  ])
}
function validEntry(e: FinanceEntry, linked: Map<string, string>) {
  return (
    !!e &&
    id(e.id) &&
    (e.kind === 'income' || e.kind === 'expense') &&
    validAmount(e.amount) &&
    realDay(e.day) &&
    stamp(e.recorded) &&
    (e.target === '' || (id(e.target) && linked.has(e.target))) &&
    typeof e.note === 'string' &&
    !!e.note.trim() &&
    e.note.length <= 100 &&
    !/[\x00-\x1f]/.test(e.note) &&
    (e.voided === undefined || (stamp(e.voided) && e.voided >= e.recorded)) &&
    Object.keys(e).every((k) =>
      ['id', 'kind', 'amount', 'day', 'target', 'note', 'recorded', 'voided'].includes(k),
    )
  )
}
export function validM19(data: unknown, c: Company): boolean {
  const d = data as M19Data
  if (!d || !Array.isArray(d.entries) || d.entries.length > 2000 || Object.keys(d).length !== 1)
    return false
  const linked = targets(c)
  return (
    d.entries.every((e) => validEntry(e, linked)) &&
    new Set(d.entries.map((e) => e.id)).size === d.entries.length
  )
}

export function record(
  c: Company,
  input: Omit<FinanceEntry, 'id' | 'recorded' | 'voided'>,
  confirmed: boolean,
  now = Date.now(),
) {
  if (!confirmed) throw Error('请先确认金额与收支类型')
  const { kind, day, amount, target, note } = input
  const entry = { id: uid(), kind, day, amount, target, note: note.trim(), recorded: now }
  if (!validEntry(entry, targets(c)) || day > localDay(now))
    throw Error('请检查日期、金额、用途和关联项目')
  if ((c.m19?.entries.length ?? 0) >= 2000) throw Error('账本已达到 2,000 条上限')
  const data: M19Data = (c.m19 ??= { entries: [] })
  data.entries.unshift(entry)
  log(c, '确认' + kinds[kind] + ' ' + money(amount) + ' · ' + entry.note)
  return entry.id
}

export function voidEntry(c: Company, key: string, now = Date.now()) {
  const e = c.m19?.entries.find((e) => e.id === key)
  if (!e || e.voided !== undefined || !stamp(now) || now < e.recorded)
    throw Error('记录不存在、已作废或本机时间异常')
  e.voided = now
  log(c, '作废' + kinds[e.kind] + ' ' + money(e.amount) + ' · ' + e.note)
}

type Delivery = {
  id: string
  title: string
  created: number
  lead: string
  people: string[]
  state: '通过' | '待验收' | '进行中' | '异常' | '停止'
  revisions: number
  elapsed?: number
}
const elapsed = (start: number, end?: number) =>
  end != null && end >= start ? end - start : undefined

function deliveries(c: Company): Delivery[] {
  const runs = new Map(c.m13?.runs.map((r) => [r.id, r]))
  const result: Delivery[] = []
  for (const t of c.tasks) {
    if (!t.work) continue
    const run = runs.get(t.id)
    const people = new Set([t.owner, ...(t.work.collaboration?.workers || [])])
    for (const part of t.work.plan?.parts || []) people.add(part.member.id)
    for (const step of run?.steps || []) people.add(step.who)
    result.push({
      id: t.id,
      title: t.title,
      created: t.created,
      lead: t.owner,
      people: [...people],
      state:
        t.state === 'done'
          ? '通过'
          : t.state === 'review'
            ? '待验收'
            : t.state === 'stopped'
              ? '停止'
              : t.state === 'blocked' || t.state === 'failed'
                ? '异常'
                : '进行中',
      revisions:
        t.work.collaboration?.revisions ??
        run?.steps.filter((s) => s.action.startsWith('退回第')).length ??
        0,
      elapsed: t.work.body ? elapsed(t.created, t.work.finished) : undefined,
    })
  }
  for (const p of c.projects || []) {
    result.push({
      id: p.id,
      title: p.title,
      created: p.created,
      lead: p.members.lead.id,
      people: [...new Set(Object.values(p.members).map((m) => m.id))],
      state:
        p.stage === 'archived'
          ? '通过'
          : p.stage === 'cancelled'
            ? '停止'
            : p.stage === 'failed' || p.review?.pending?.error
              ? '异常'
              : p.stage === 'review' && !p.review?.pending
                ? '待验收'
                : '进行中',
      revisions: p.review?.versions.filter((v) => v.kind === 'revision').length ?? 0,
      elapsed: elapsed(p.created, p.review?.versions[0]?.at ?? p.tasks?.designer.finished),
    })
  }
  return result.sort((a, b) => b.created - a.created)
}

function cost(r: Receipt) {
  if (r.actual != null) return { status: '已核账', amount: r.actual } as const
  if (r.estimate != null) return { status: '估算', amount: r.estimate } as const
  return { status: '未知', amount: 0 } as const
}
export function report(c: Company, period: Period, now = Date.now()) {
  const to = localDay(now)
  const d = new Date(now)
  d.setDate(d.getDate() - (period === 'week' ? 6 : period === 'month' ? 29 : 0))
  const from = period === 'all' ? '' : localDay(d.getTime())
  const inRange = (v: string) => v >= from && v <= to
  const inPeriod = (ms: number) => ms <= now && inRange(localDay(ms))
  const items = deliveries(c)
  const links = new Map(items.map((item) => [item.id, item.title]))
  const work = items.filter((v) => inPeriod(v.created))
  const entries = (c.m19?.entries ?? []).filter((e) => inRange(e.day))
  const valid = entries.filter((e) => e.voided === undefined)
  const income = valid.filter((e) => e.kind === 'income')
  const revenue = income.reduce((n, e) => n + e.amount, 0)
  const expenses = valid.filter((e) => e.kind === 'expense').reduce((n, e) => n + e.amount, 0)
  const calls = (c.duty?.ledger?.jobs ?? []).filter((r) => r.called != null && inPeriod(r.called))
  const people = new Map(
    [...(c.m17?.departed ?? []), ...c.staff].map((s: Staff) => [
      s.id,
      {
        id: s.id,
        name: s.name,
        dept: s.dept,
        active: c.staff.some((e) => e.id === s.id),
        led: 0,
        jobs: 0,
        passed: 0,
        team: 0,
        calls: 0,
        actual: 0,
        estimated: 0,
        unknown: 0,
      },
    ]),
  )
  const meetings = new Map(c.m16?.meetings.map((m) => [m.id, m.title]))
  let actual = 0,
    estimated = 0,
    unknown = 0,
    estimatedCount = 0,
    tokens = 0,
    missingTokens = 0
  const usage = calls.map((r) => {
    const { status, amount } = cost(r)
    const person = people.get(r.owner)
    if (person) person.calls++
    if (status === '已核账') {
      actual += amount
      if (person) person.actual += amount
    } else if (status === '估算') {
      estimated += amount
      estimatedCount++
      if (person) person.estimated += amount
    } else {
      unknown++
      if (person) person.unknown++
    }
    const count =
      r.usage?.input != null && r.usage?.output != null ? r.usage.input + r.usage.output : null
    if (count == null) missingTokens++
    else tokens += count
    return {
      id: r.id,
      at: r.called!,
      model: r.name,
      owner: person?.name ?? '原员工',
      status,
      amount,
      tokens: count,
      title: links.get(r.target) ?? meetings.get(r.target) ?? '其他模型请求',
    }
  })
  let passed = 0,
    waiting = 0,
    returnCount = 0,
    shipped = 0,
    duration = 0,
    team = 0
  for (const row of work) {
    if (row.state === '通过') passed++
    if (row.state === '待验收') waiting++
    returnCount += row.revisions
    if (row.elapsed != null) {
      shipped++
      duration += row.elapsed
    }
    if (row.people.length > 1) team++
    for (const who of row.people) {
      const person = people.get(who)
      if (!person) continue
      person.jobs++
      if (who === row.lead) person.led++
      if (row.state === '通过') person.passed++
      if (row.people.length > 1) person.team++
    }
  }
  const personnel = [...people.values()]
    .filter((p) => p.active || p.jobs || p.calls)
    .sort((a, b) => b.passed - a.passed || b.jobs - a.jobs || b.calls - a.calls)
  // Only receipts with an actual dispatch count. A budget hold is never a charge.
  const totalCost = expenses + actual + estimated
  const net = !income.length || unknown ? null : revenue - totalCost
  const roi = net == null || totalCost === 0 ? null : net / totalCost
  const average = shipped ? duration / shipped : null
  return {
    from,
    to,
    links,
    work,
    entries,
    usage,
    personnel,
    team,
    passed,
    waiting,
    returnCount,
    shipped,
    average,
    actual,
    estimated,
    estimatedCount,
    unknown,
    tokens,
    missingTokens,
    revenue,
    expenses,
    totalCost,
    hasIncome: !!income.length,
    net,
    roi,
  }
}

export type Report = ReturnType<typeof report>
export function percent(n: number | null) {
  return n == null ? '—' : (n * 100).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + '%'
}
export function duration(ms: number | null) {
  if (ms == null) return '—'
  if (ms < 1000) return '不足 1 秒'
  if (ms < 60000) return Math.round(ms / 1000) + ' 秒'
  if (ms < 3600000) return Math.round(ms / 60000) + ' 分钟'
  return (ms / 3600000).toFixed(1) + ' 小时'
}

function csvCell(v: string | number) {
  const text = String(v)
  const safe =
    typeof v === 'string' && /^[\s\x00-\x1f\u200b-\u200f\ufeff]*[=+@\-＝＋＠－]/.test(text)
      ? "'" + text
      : text
  return '"' + safe.replaceAll('"', '""') + '"'
}
const decimal = (v: number | null) => (v == null ? '' : Number((v / 1e6).toFixed(6)))
export function csv(r: Report, company: string) {
  const rows: (string | number)[][] = [
    ['公司', '起始日期', '结束日期', '货币'],
    [company, r.from || '全部', r.to, 'USD'],
    [],
    [
      '业务收入',
      '其他成本',
      '已核模型费',
      '估算模型费',
      '未知费用请求数',
      '已记录净收益',
      '已记录 ROI (%)',
      '估算请求数',
    ],
    [
      r.hasIncome ? decimal(r.revenue) : '',
      decimal(r.expenses),
      decimal(r.actual),
      decimal(r.estimated),
      r.unknown,
      decimal(r.net),
      r.roi == null ? '' : Number((r.roi * 100).toFixed(3)),
      r.estimatedCount,
    ],
    [],
    [
      '姓名',
      '部门',
      '参与单数',
      '负责单数',
      '验收单数',
      '协作单数',
      '模型请求',
      '已核费用',
      '估算费用',
      '未知笔数',
    ],
    ...r.personnel.map((p) => [
      p.name,
      p.dept,
      p.jobs,
      p.led,
      p.passed,
      p.team,
      p.calls,
      decimal(p.actual),
      decimal(p.estimated),
      p.unknown,
    ]),
    [],
    ['创建日', '交付名称', '状态', '返工次数', '交稿秒数', '参与人数'],
    ...r.work.map((w) => [
      localDay(w.created),
      w.title,
      w.state,
      w.revisions,
      w.elapsed == null ? '' : w.elapsed / 1000,
      w.people.length,
    ]),
    [],
    ['发生日', '类型', '金额', '项目', '用途', '状态', '登记时间', '作废时间'],
    ...r.entries.map((e) => [
      e.day,
      kinds[e.kind],
      decimal(e.amount),
      r.links.get(e.target) ?? '公司',
      e.note,
      e.voided == null ? '已确认' : '已作废',
      new Date(e.recorded).toISOString(),
      e.voided == null ? '' : new Date(e.voided).toISOString(),
    ]),
    [],
    ['调用日', '模型', '调用人', '项目', '执行编号', 'Token', '费用状态', '金额'],
    ...r.usage.map((u) => [
      localDay(u.at),
      u.model,
      u.owner,
      u.title,
      u.id,
      u.tokens ?? '',
      u.status,
      u.status === '未知' ? '' : decimal(u.amount),
    ]),
  ]
  return '\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
}
