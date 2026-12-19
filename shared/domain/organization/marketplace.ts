import type { Company } from '../office/model'
import { install, type Definition } from '../tools/skills'
import { hire } from '../office/talent'
import { money, report } from './finance'
import { log, uid } from '../office/journal'
import { designError, emptyLayout } from '../office/layout'

// Version 1 prices are fixed in millionths of USD, matching the duty ledger.
// Never use these sandbox records for authorization, payment or M19 expenses.
export const plans = {
  basic: { name: '基础版', fee: 0, included: 10, extra: 100000 },
  team: { name: '团队版', fee: 4000000, included: 100, extra: 60000 },
  studio: { name: '工作室版', fee: 9000000, included: 300, extra: 30000 },
}
export type Plan = keyof typeof plans
export const products = {
  growth: {
    kind: 'staff',
    name: '鹿遥',
    role: '品牌策划',
    price: 2000000,
    candidate: 0,
    about: '围绕读者场景提炼切入点，优先给出备选标题。',
  },
  delivery: {
    kind: 'staff',
    name: '柏舟',
    role: '交付专员',
    price: 2000000,
    candidate: 1,
    about: '追踪待办、交接对象和交付日期，优先列出行动项。',
  },
  quality: {
    kind: 'staff',
    name: '霁青',
    role: '内容质检',
    price: 3000000,
    candidate: 2,
    about: '核对素材来源与使用限制，优先标记待核实的风险。',
  },
  research: {
    kind: 'staff',
    name: '沐杉',
    role: '用户研究员',
    price: 3000000,
    candidate: 3,
    about: '从访谈中梳理可追溯的事实，再整理行动与风险。',
  },
  intake: {
    kind: 'skill',
    name: '需求澄清单',
    price: 750000,
    about: '从原始需求整理验收条件和待确认的问题。',
    body: '请根据以下内容列出目标、交付物、期限、验收条件，每项附一句原文。把没有说明的事项写成待客户确认的问题。\n\n{{input}}',
  },
  audit: {
    kind: 'skill',
    name: '引语核对表',
    price: 1250000,
    about: '逐条标记引语出处和授权状态，找出缺失的依据。',
    body: '整理以下资料中的引语。表格列出引语原文、来源、授权证据与待核实事项。没有证据时标记“未见授权”，不要代替负责人批准。\n\n{{input}}',
  },
  handoff: {
    kind: 'skill',
    name: '交付交接单',
    price: 1000000,
    about: '整理本轮完成项、阻塞点和下一位负责人的任务。',
    body: '请按已完成、待确认、需交接整理以下资料。每项保留原文中的负责人、期限和文件名，未知内容用“待确认”表示。\n\n{{input}}',
  },
  insight: {
    kind: 'skill',
    name: '访谈洞察卡',
    price: 1500000,
    about: '区分原始反馈、待验证假设和后续访谈问题。',
    body: '整理以下访谈，分组列出场景、用户反馈原话、待验证假设和追问建议。不要把推测写成事实。\n\n{{input}}',
  },
} as const
export type Sku = keyof typeof products
type Key = Plan | Sku
type Event = { id: string; at: number; key: Key; amount: number; staff: string }
export type M24Data = { version: 1; events: Event[] }
type Assignment = { name: string; dept: string; seat: string; rating: number; expand?: boolean }

export const isPlan = (key: string): key is Plan => Object.hasOwn(plans, key)
const isKey = (v: unknown): v is Key =>
  typeof v === 'string' && (isPlan(v) || Object.hasOwn(products, v))
const validDate = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < Date.UTC(2200, 0, 1)
const isId = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(s)
export const stamp = (ms: number) =>
  new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
export const cycle = (ms = Date.now()) => stamp(ms).slice(0, 7)
export const label = (key: Key) => (isPlan(key) ? plans[key].name : products[key].name)
export const skillId = (key: Sku) => 'skill-consors24' + key
export function usageCost(plan: Plan, calls: number) {
  const p = plans[plan]
  const excess = Math.max(0, calls - p.included)
  const amount = excess * p.extra
  return { excess, amount, subtotal: p.fee + amount }
}

// One simulated monthly fee per calendar month. A downgrade changes renewal
// only. An upgrade replaces this month's tariff and charges the difference.
type Terms = { period: string; current: Plan; renewal: Plan }
function roll(s: Terms, period: string) {
  if (s.period !== period) {
    s.period = period
    s.current = s.renewal
  }
}
function change(s: Terms, next: Plan) {
  const amount = Math.max(0, plans[next].fee - plans[s.current].fee)
  if (amount > 0) s.current = next
  s.renewal = next
  return amount
}
function blank(): Terms {
  return { period: '', current: 'basic', renewal: 'basic' }
}
function terms(c: Company, period: string) {
  const state = blank()
  for (const e of c.m24?.events || []) {
    if (!isPlan(e.key)) continue
    const when = cycle(e.at)
    if (when > period) break
    roll(state, when)
    change(state, e.key)
  }
  roll(state, period)
  return state
}
export function validM24(data: unknown, c: Company): boolean {
  const d = data as M24Data
  if (
    !d ||
    d.version !== 1 ||
    Object.keys(d).length !== 2 ||
    !Array.isArray(d.events) ||
    d.events.length > 2000
  )
    return false
  const ids = new Set<string>(),
    licenses = new Set<Sku>(),
    issued = new Set<string>()
  const members = new Set([...c.staff, ...(c.m17?.departed || [])].map((s) => s.id))
  const occupied = new Set([...c.staff.map((s) => s.id), ...(c.m17?.suspended || [])])
  const activeLicenses = new Set<Sku>()
  const state = blank()
  let last = 0
  for (const e of d.events) {
    if (
      !e ||
      Object.keys(e).length !== 5 ||
      !isId(e.id) ||
      ids.has(e.id) ||
      !validDate(e.at) ||
      e.at < last ||
      !isKey(e.key)
    )
      return false
    ids.add(e.id)
    last = e.at
    if (isPlan(e.key)) {
      roll(state, cycle(e.at))
      if (e.staff !== '' || e.key === state.renewal || e.amount !== change(state, e.key))
        return false
    } else {
      const product = products[e.key]
      if (e.amount !== (licenses.has(e.key) ? 0 : product.price)) return false
      licenses.add(e.key)
      if (product.kind === 'staff') {
        if (
          !isId(e.staff) ||
          !members.has(e.staff) ||
          issued.has(e.staff) ||
          activeLicenses.has(e.key)
        )
          return false
        if (occupied.has(e.staff)) activeLicenses.add(e.key)
        issued.add(e.staff)
      } else if (e.staff !== '') return false
    }
  }
  return true
}

export function availability(c: Company, sku: Sku) {
  const product = products[sku]
  const latest = c.m24?.events.filter((e) => e.key === sku).at(-1)
  const active = c.staff.find((s) => s.id === latest?.staff)
  const suspended = !!latest && c.m17?.suspended.includes(latest.staff)
  const installed = c.m14?.installed.find(
    (g) => g.item.id === skillId(sku) || (g.item.type === 'skill' && g.item.name === product.name),
  )
  const reason =
    product.kind === 'staff'
      ? active
        ? active.name + ' · 已入职'
        : suspended
          ? '已停用，请到人才管理复职'
          : ''
      : installed
        ? '已安装，请到技能市场管理'
        : ''
  return { licensed: !!latest, amount: latest ? 0 : product.price, reason, active }
}

export function quote(c: Company, key: Key, now = Date.now()) {
  if (!isKey(key) || !validDate(now)) throw Error('请检查商品和本机时间')
  const events = c.m24?.events || []
  const latest = events.at(-1)
  if (events.length >= 2000 || (events.length === 1999 && key !== 'basic'))
    throw Error('模拟交易上限 2,000 条，最后一条仅供取消订阅')
  if (latest && latest.at > now) throw Error('本机时间早于上次交易，请先核对时钟')
  const state = terms(c, cycle(now))
  let amount = 0
  if (isPlan(key)) {
    if (state.renewal === key) throw Error('该套餐已选定')
    amount = change(state, key)
  } else {
    const data = availability(c, key)
    if (data.reason) throw Error(data.reason)
    amount = data.amount
  }
  return { company: c.id, key, revision: latest?.id || '', ...state, amount }
}
export type Quote = ReturnType<typeof quote>

export function checkout(
  c: Company,
  q: Quote,
  confirmed: boolean,
  assignment?: Assignment,
  now = Date.now(),
) {
  if (confirmed !== true) throw Error('请核对模拟金额并确认')
  const fresh = quote(c, q.key, now)
  if (
    fresh.company !== q.company ||
    fresh.period !== q.period ||
    fresh.revision !== q.revision ||
    fresh.amount !== q.amount ||
    fresh.current !== q.current ||
    fresh.renewal !== q.renewal
  )
    throw Error('账期、金额或公司已变化，请重新核对')
  const { key, amount } = fresh
  let staff = ''
  if (!isPlan(key)) {
    const item = products[key]
    if (item.kind === 'staff') {
      if (!assignment) throw Error('请先确认入职信息')
      const { name, dept, seat, rating, expand } = assignment
      // Validate the extra floor space before applying any layout change.
      let office = c
      if (expand === true) {
        if (seat || c.layout?.expanded) throw Error('工位或扩建状态已改变，请重新核对')
        office = { ...c, layout: { ...(c.layout ?? emptyLayout), expanded: true } }
        const issue = designError(office, c)
        if (issue) throw Error(issue)
      }
      staff = hire(office, item.candidate, { name, dept, seat, rating, role: item.role, boss: '' })
      if (office !== c) {
        Object.assign(c, office)
        log(c, '已向南扩建 84 平方米，增设新员工工位')
      }
    } else {
      const skill: Definition = {
        id: skillId(key),
        type: 'skill',
        name: item.name,
        about: item.about,
        body: item.body,
      }
      install(c, skill)
    }
  }
  const ledger: M24Data = (c.m24 ??= { version: 1, events: [] })
  const event = { id: uid(), at: now, key, amount, staff }
  ledger.events.push(event)
  log(
    c,
    '模拟' + (isPlan(key) ? '订阅变更' : '商店订单') + ' · ' + label(key) + ' · ' + money(amount),
  )
  return event
}

export function statement(c: Company, period = cycle(), now = Date.now()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period > cycle(now))
    throw Error('请选择已开始的账期')
  const state = terms(c, period)
  const events = (c.m24?.events || []).filter((e) => cycle(e.at) === period)
  const purchases = events.reduce((sum, e) => (isPlan(e.key) ? sum : sum + e.amount), 0)
  const ledger = !!c.duty?.ledger
  const calls = report(c, 'all', now).usage.filter((r) => cycle(r.at) === period)
  const usage = usageCost(state.current, calls.length)
  let actual = 0,
    estimated = 0,
    unknown = 0
  for (const r of calls) {
    if (r.status === '已核账') actual += r.amount
    else if (r.status === '估算') estimated += r.amount
    else unknown++
  }
  const fee = plans[state.current].fee
  return {
    ...state,
    fee,
    events,
    purchases,
    ledger,
    calls,
    usage,
    actual,
    estimated,
    unknown,
    total: usage.subtotal + purchases,
  }
}
export type Bill = ReturnType<typeof statement>
export function billCsv(b: Bill, company: string) {
  const usd = (n: number) => (n / 1e6).toFixed(6)
  const cell = (v: string | number) => {
    const s = String(v)
    const prefix = /^[\s\x00-\x1f\u200b-\u200f\ufeff]*[=+@\-＝＋＠－]/.test(s) ? "'" : ''
    return '"' + prefix + s.replaceAll('"', '""') + '"'
  }
  const p = plans[b.current]
  const rows: (string | number)[][] = [
    ['公司', '账期 UTC+8', '模拟套餐', '下月套餐', '币种', '模型账本'],
    [
      company,
      b.period,
      p.name,
      plans[b.renewal].name,
      'USD',
      b.ledger ? '已连接快照' : '无快照，仅列已知费用',
    ],
    [],
    [
      '月费（模拟）',
      '平台请求',
      '套餐内次数上限',
      '超出次数',
      '超出单价',
      '超出费用',
      '商店订单',
      '模拟合计',
    ],
    [
      usd(b.fee),
      b.ledger ? b.calls.length : '',
      p.included,
      b.ledger ? b.usage.excess : '',
      usd(p.extra),
      b.ledger ? usd(b.usage.amount) : '',
      usd(b.purchases),
      usd(b.total),
    ],
    [],
    ['记录编号', '时间 UTC+8', '事件', '名称', '本次模拟金额（月费变更已计入月费）', '员工编号'],
    ...b.events.map((e) => [
      e.id,
      stamp(e.at),
      isPlan(e.key) ? '套餐变更' : '商店订单',
      label(e.key),
      usd(e.amount),
      e.staff,
    ]),
    [],
    ['模型费另列', '已核账', '估算', '未知笔数'],
    [
      '未计入模拟合计',
      b.ledger ? usd(b.actual) : '',
      b.ledger ? usd(b.estimated) : '',
      b.ledger ? b.unknown : '',
    ],
    ['请求编号', '时间 UTC+8', '模型', '员工', 'Token', '状态', '模型金额'],
    ...b.calls.map((r) => [
      r.id,
      stamp(r.at),
      r.model,
      r.owner,
      r.tokens ?? '',
      r.status,
      r.status === '未知' ? '' : usd(r.amount),
    ]),
  ]
  return '\ufeff' + rows.map((row) => row.map(cell).join(',')).join('\r\n')
}
