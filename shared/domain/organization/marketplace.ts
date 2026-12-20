import type { Company } from '../office/model'
import { install, type Definition } from '../tools/skills'
import { hire } from '../office/talent'
import { log } from '../office/journal'
import { designError, emptyLayout } from '../office/layout'

export const products = {
  growth: {
    kind: 'staff',
    name: '鹿遥',
    role: '品牌策划',
    candidate: 0,
    about: '围绕读者场景提炼切入点，优先给出备选标题。',
  },
  delivery: {
    kind: 'staff',
    name: '柏舟',
    role: '交付专员',
    candidate: 1,
    about: '追踪待办、交接对象和交付日期，优先列出行动项。',
  },
  quality: {
    kind: 'staff',
    name: '霁青',
    role: '内容质检',
    candidate: 2,
    about: '核对素材来源与使用限制，优先标记待核实的风险。',
  },
  research: {
    kind: 'staff',
    name: '沐杉',
    role: '用户研究员',
    candidate: 3,
    about: '从访谈中梳理可追溯的事实，再整理行动与风险。',
  },
  intake: {
    kind: 'skill',
    name: '需求澄清单',
    about: '从原始需求整理验收条件和待确认的问题。',
    body: '请根据以下内容列出目标、交付物、期限、验收条件，每项附一句原文。把没有说明的事项写成待客户确认的问题。\n\n{{input}}',
  },
  audit: {
    kind: 'skill',
    name: '引语核对表',
    about: '逐条标记引语出处和授权状态，找出缺失的依据。',
    body: '整理以下资料中的引语。表格列出引语原文、来源、授权证据与待核实事项。没有证据时标记“未见授权”，不要代替负责人批准。\n\n{{input}}',
  },
  handoff: {
    kind: 'skill',
    name: '交付交接单',
    about: '整理本轮完成项、阻塞点和下一位负责人的任务。',
    body: '请按已完成、待确认、需交接整理以下资料。每项保留原文中的负责人、期限和文件名，未知内容用“待确认”表示。\n\n{{input}}',
  },
  insight: {
    kind: 'skill',
    name: '访谈洞察卡',
    about: '区分原始反馈、待验证假设和后续访谈问题。',
    body: '整理以下访谈，分组列出场景、用户反馈原话、待验证假设和追问建议。不要把推测写成事实。\n\n{{input}}',
  },
} as const
export type Sku = keyof typeof products
// Read-only validation for existing v1 snapshots. New operations use the talent
// and skill records directly. No plan, price or order is created or renewed.
const legacyFees = { basic: 0, team: 4000000, studio: 9000000 }
const legacyPrices: Record<Sku, number> = {
  growth: 2000000,
  delivery: 2000000,
  quality: 3000000,
  research: 3000000,
  intake: 750000,
  audit: 1250000,
  handoff: 1000000,
  insight: 1500000,
}
type Plan = keyof typeof legacyFees
type Key = Plan | Sku
type Event = { id: string; at: number; key: Key; amount: number; staff: string }
export type M24Data = { version: 1; events: Event[] }
type Assignment = { name: string; dept: string; seat: string; rating: number; expand?: boolean }

const isPlan = (key: string): key is Plan => Object.hasOwn(legacyFees, key)
const isKey = (v: unknown): v is Key =>
  typeof v === 'string' && (isPlan(v) || Object.hasOwn(products, v))
const validDate = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < Date.UTC(2200, 0, 1)
const isId = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(s)
export const stamp = (ms: number) =>
  new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
const cycle = (ms: number) => stamp(ms).slice(0, 7)
export const skillId = (key: Sku) => 'skill-consors24' + key

type Terms = { period: string; current: Plan; renewal: Plan }
function roll(s: Terms, period: string) {
  if (s.period !== period) {
    s.period = period
    s.current = s.renewal
  }
}
function change(s: Terms, next: Plan) {
  const amount = Math.max(0, legacyFees[next] - legacyFees[s.current])
  if (amount > 0) s.current = next
  s.renewal = next
  return amount
}
function blank(): Terms {
  return { period: '', current: 'basic', renewal: 'basic' }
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
      if (e.amount !== (licenses.has(e.key) ? 0 : legacyPrices[e.key])) return false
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
  const matches = (s: Company['staff'][number]) =>
    product.kind === 'staff' &&
    (s.id === latest?.staff || (s.name === product.name && s.role === product.role))
  const active = c.staff.find(matches)
  const suspended = c.m17?.departed.some((s) => matches(s) && c.m17?.suspended.includes(s.id))
  const installed = c.m14?.installed.some(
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
  return { reason, active }
}

export function priorTemplates(c: Company) {
  return (c.m24?.events ?? []).flatMap((event) =>
    isPlan(event.key)
      ? []
      : [{ id: event.id, at: event.at, name: products[event.key].name, staff: event.staff }],
  )
}

// Confirmation belongs to this tab and company only. A reused form must not
// apply again, even if the skill is uninstalled before the next click.
export function reviewTemplate(c: Company, key: Sku) {
  if (typeof key !== 'string' || !Object.hasOwn(products, key)) throw Error('请选择有效的模板')
  const company = c.id
  const initial = availability(c, key)
  if (initial.reason) throw Error(initial.reason)
  let applied = false
  return Object.freeze({
    key,
    apply(current: Company, confirmed: boolean, assignment?: Assignment) {
      if (confirmed !== true) throw Error('请先确认操作')
      if (applied || current.id !== company) throw Error('操作已完成或公司已切换，请重新核对')
      const { reason } = availability(current, key)
      if (reason) throw Error(reason)
      const staff = applyTemplate(current, key, assignment)
      applied = true
      return staff
    },
  })
}
export type TemplateReview = ReturnType<typeof reviewTemplate>

function applyTemplate(c: Company, key: Sku, assignment?: Assignment) {
  const item = products[key]
  if (item.kind === 'staff') {
    if (!assignment) throw Error('请先确认入职信息')
    const { name, dept, seat, rating, expand } = assignment
    if (c.m17?.departed.some((s) => s.name === name.trim() && c.m17?.suspended.includes(s.id)))
      throw Error('同名员工已停用，请到人才管理复职')
    // Validate the extra floor space before applying any layout change.
    let office = c
    if (expand === true) {
      if (seat || c.layout?.expanded) throw Error('工位或扩建状态已改变，请重新核对')
      office = { ...c, layout: { ...(c.layout ?? emptyLayout), expanded: true } }
      const issue = designError(office, c)
      if (issue) throw Error(issue)
    }
    const staff = hire(office, item.candidate, { name, dept, seat, rating, role: item.role, boss: '' })
    if (office !== c) {
      Object.assign(c, office)
      log(c, '已向南扩建 84 平方米，增设新员工工位')
    }
    return staff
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
