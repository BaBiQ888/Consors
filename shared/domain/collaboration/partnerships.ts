import type { Company } from '../office/model'
import { uid } from '../office/journal'
import { profileOf, validateAccess } from '../employees/agent'
import { collect, clip } from '../platform/brief'
import { reserved } from './project'
import { occupiedBy } from '../office/people'
import { validateSource } from '../platform/work'

export const sampleRequest = {
  title: '首发校对与上线核查',
  brief: '请按原文行号整理首发安排、负责人和风险各一项。仅供内部评审，不得发布。',
}
export const sampleSource = {
  name: '首发排期摘录.md',
  text: '春季新品将在周五上午亮相。\n阿禾负责在周四前核对官网配图。\n客户引语尚未获书面授权，发布前需删去。',
}
export const actions = {
  post: '委托方发送需求',
  quote: '承接方提交报价',
  sign: '委托方确认合同',
  cancel: '委托方撤回需求',
  decline: '承接方婉拒需求',
  grant: '委托方授权指定资料',
  revoke: '委托方收回资料',
  read: '承接方临时摘录',
  submit: '承接方交稿',
  revise: '委托方退回修改',
  accept: '委托方验收并结束授权',
}
type Event = { kind: keyof typeof actions; at: number }
type Permission = { id: string; name: string; start: number; end: number }
type Source = { order: string; grant: string; text: string }
type Delivery = {
  at: number
  body: string
  author: string
  change?: { at: number; note: string }
}
export type Order = {
  id: string
  client: string
  provider: string
  title: string
  brief: string
  created: number
  offer?: { cents: number; due: string; at: number }
  signed?: number
  cancelled?: number
  accepted?: number
  permission?: Permission
  versions: Delivery[]
  trail: Event[]
}
export type M23Data = { orders: Order[]; sources: Source[] }
export type Draft =
  | { mode: 'manual'; body: string }
  | { mode: 'extract'; worker: string; grant: string; note: string }

export const phases = {
  open: '待报价',
  priced: '待签约',
  active: '待交付',
  review: '待验收',
  done: '已验收',
  closed: '已关闭',
}
export function phase(o: Order): keyof typeof phases {
  if (o.cancelled !== undefined) return 'closed'
  if (o.accepted !== undefined) return 'done'
  const latest = o.versions.at(-1)
  if (latest && !latest.change) return 'review'
  if (o.signed !== undefined) return 'active'
  return o.offer ? 'priced' : 'open'
}

// Copies have new company IDs. Neither a live connection nor a private source
// belongs in a transferable snapshot, even after a contract has closed.
export function snapshotM23(_c: Company): M23Data | undefined {
  return undefined
}
const id = (v: unknown) => typeof v === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(v)
const text = (v: unknown, n: number) =>
  typeof v === 'string' && !!v.trim() && v.length <= n && !v.includes('\0')
const stamp = (v: number) => Number.isSafeInteger(v) && v >= 0 && v <= 8640000000000000
const fields = (v: unknown, allowed: string) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).every((k) => allowed.split(' ').includes(k))
const amountOK = (v: number) => Number.isSafeInteger(v) && v > 0 && v <= 100000000
const week = 7 * 24 * 60
const maxVersions = 20
const maxOrders = 100

function validOrder(o: Order, company: string) {
  if (
    !fields(
      o,
      'id client provider title brief created offer signed cancelled accepted permission versions trail',
    ) ||
    !id(o.id) ||
    !id(o.client) ||
    !id(o.provider) ||
    o.client === o.provider ||
    ![o.client, o.provider].includes(company) ||
    !text(o.title, 80) ||
    !text(o.brief, 1500) ||
    !stamp(o.created) ||
    !Array.isArray(o.trail) ||
    !o.trail.length ||
    o.trail.length > 80 ||
    !Array.isArray(o.versions) ||
    o.versions.length > maxVersions
  )
    return false
  let prev = o.created
  for (const e of o.trail) {
    if (
      !fields(e, 'kind at') ||
      typeof e.kind !== 'string' ||
      !Object.hasOwn(actions, e.kind) ||
      !stamp(e.at) ||
      e.at < prev
    )
      return false
    prev = e.at
  }
  let at = o.created
  if (o.offer !== undefined) {
    const q = o.offer
    if (
      !fields(q, 'cents due at') ||
      !amountOK(q.cents) ||
      !text(q.due, 80) ||
      !stamp(q.at) ||
      q.at < at
    )
      return false
    at = q.at
  }
  if (
    o.cancelled !== undefined &&
    (!stamp(o.cancelled) || o.cancelled < at || o.cancelled > prev || o.signed !== undefined)
  )
    return false
  if (o.signed !== undefined) {
    if (!o.offer || !stamp(o.signed) || o.signed < at) return false
    at = o.signed
  } else if (o.versions.length || o.permission !== undefined) return false
  if (o.permission !== undefined) {
    const p = o.permission
    if (
      !fields(p, 'id name start end') ||
      !id(p.id) ||
      !text(p.name, 100) ||
      !stamp(p.start) ||
      p.start < at ||
      p.start > prev ||
      !stamp(p.end) ||
      p.end <= p.start ||
      p.end - p.start > week * 60000 ||
      o.accepted !== undefined
    )
      return false
  }
  for (const [index, v] of o.versions.entries()) {
    if (
      !fields(v, 'at body author change') ||
      !stamp(v.at) ||
      v.at < at ||
      !text(v.body, 8000) ||
      !text(v.author, 40)
    )
      return false
    at = v.at
    if (v.change !== undefined) {
      if (
        !fields(v.change, 'at note') ||
        !stamp(v.change.at) ||
        v.change.at < at ||
        !text(v.change.note, 600) ||
        index === maxVersions - 1
      )
        return false
      at = v.change.at
    } else if (index !== o.versions.length - 1) return false
  }
  if (
    o.accepted !== undefined &&
    (!stamp(o.accepted) ||
      o.accepted < at ||
      o.accepted > prev ||
      !o.versions.length ||
      !!o.versions.at(-1)?.change)
  )
    return false
  return at <= prev
}

export function validM23(value: unknown, c: Company): boolean {
  const data = value as M23Data
  if (
    !fields(data, 'orders sources') ||
    !Array.isArray(data.orders) ||
    !Array.isArray(data.sources) ||
    data.orders.length > maxOrders ||
    data.sources.length > data.orders.length ||
    !data.orders.every((o) => validOrder(o, c.id)) ||
    new Set(data.orders.map((o) => o.id)).size !== data.orders.length
  )
    return false
  const expected = data.orders.filter((o) => o.client === c.id && o.permission)
  return (
    expected.length === data.sources.length &&
    data.sources.every(
      (s) =>
        fields(s, 'order grant text') &&
        text(s.text, 12000) &&
        expected.some((o) => o.id === s.order && o.permission?.id === s.grant),
    ) &&
    new Set(data.sources.map((s) => s.order)).size === data.sources.length
  )
}

export function postRequest(
  client: Company,
  provider: Company,
  input: { title: string; brief: string },
  now = Date.now(),
  key = uid(),
) {
  if (!id(client.id) || !id(provider.id) || client.id === provider.id)
    throw Error('请选择另一家公司。')
  if (!id(key) || !stamp(now)) throw Error('请重新打开外包工作单。')
  if (!text(input.title, 80) || !text(input.brief, 1500)) throw Error('请填写项目名称和验收要求。')
  for (const c of [client, provider]) {
    if ((c.m23?.orders.length ?? 0) >= maxOrders) throw Error('本地协作台账最多容纳 100 单。')
    if (c.m23?.orders.some((o) => o.id === key)) throw Error('需求已发送，请勿重复操作。')
  }
  const order: Order = {
    id: key,
    client: client.id,
    provider: provider.id,
    title: input.title.trim(),
    brief: input.brief.trim(),
    created: now,
    versions: [],
    trail: [{ kind: 'post', at: now }],
  }
  for (const c of [client, provider]) {
    const m: M23Data = (c.m23 ??= { orders: [], sources: [] })
    m.orders.unshift(structuredClone(order))
  }
  return order.id
}

function linked(client: Company, provider: Company, key: string, now: number) {
  const a = client.m23?.orders.find((o) => o.id === key)
  const b = provider.m23?.orders.find((o) => o.id === key)
  if (
    !a ||
    !b ||
    client.id === provider.id ||
    a.client !== client.id ||
    a.provider !== provider.id ||
    !validOrder(a, client.id) ||
    JSON.stringify(a) !== JSON.stringify(b)
  )
    throw Error('合同身份或双方记录不一致，请重新核对合作公司。')
  if (!stamp(now) || now < a.trail.at(-1)!.at) throw Error('本机时间与合同记录不符。')
  return structuredClone(a)
}

// Write only the shared schema to the second company. Original text is never
// assigned to its ledger. Both sides move together in the host's exchange().
function commit(
  client: Company,
  provider: Company,
  o: Order,
  kind: Event['kind'],
  at: number,
  source?: Source,
) {
  o.trail = [...o.trail.slice(-79), { kind, at }]
  if (!validOrder(o, client.id)) throw Error('合同内容不完整，请检查后重试。')
  const data = client.m23!
  if (!o.permission || source) data.sources = data.sources.filter((s) => s.order !== o.id)
  if (source) data.sources.push(source)
  for (const m of [data, provider.m23!]) {
    m.orders = [structuredClone(o), ...m.orders.filter((x) => x.id !== o.id)]
  }
}

export function quote(
  provider: Company,
  client: Company,
  key: string,
  input: { amount: string; due: string },
  now = Date.now(),
) {
  const o = linked(client, provider, key, now)
  if (phase(o) !== 'open') throw Error('需求已关闭或报过价。')
  const raw = input.amount.trim()
  if (!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,2})?$/.test(raw))
    throw Error('请按美元填写报价，最多两位小数。')
  const [whole, part = ''] = raw.split('.')
  const cents = Number(whole) * 100 + Number(part.padEnd(2, '0'))
  if (!amountOK(cents) || !text(input.due, 80))
    throw Error('请设置 0.01 至 1,000,000 美元的报价及交期。')
  o.offer = { cents, due: input.due.trim(), at: now }
  commit(client, provider, o, 'quote', now)
}
export function sign(client: Company, provider: Company, key: string, now = Date.now()) {
  const o = linked(client, provider, key, now)
  if (phase(o) !== 'priced') throw Error('合同当前无法签约。')
  o.signed = now
  commit(client, provider, o, 'sign', now)
}
export function closeRequest(self: Company, partner: Company, key: string, now = Date.now()) {
  const issuing = self.m23?.orders.find((o) => o.id === key)?.client === self.id
  const [client, provider] = issuing ? [self, partner] : [partner, self]
  const o = linked(client, provider, key, now)
  if (phase(o) !== 'open' && phase(o) !== 'priced') throw Error('只能关闭尚未签约的需求。')
  o.cancelled = now
  commit(client, provider, o, issuing ? 'cancel' : 'decline', now)
}

export function grantSource(
  client: Company,
  provider: Company,
  key: string,
  input: { name: string; text: string; minutes: number },
  now = Date.now(),
) {
  const o = linked(client, provider, key, now)
  if (phase(o) !== 'active') throw Error('仅待交付的合同可授权资料。')
  if (o.permission && o.permission.end > now) throw Error('请先撤销当前资料授权。')
  if (
    !text(input.name, 100) ||
    !text(input.text, 12000) ||
    !Number.isInteger(input.minutes) ||
    input.minutes < 1 ||
    input.minutes > week
  )
    throw Error('请指定资料、原文（最多 12,000 字）和 1 分钟至 7 天的授权期限。')
  const grant = uid()
  validateSource({ id: grant, name: input.name, text: input.text })
  o.permission = {
    id: grant,
    name: input.name.trim(),
    start: now,
    end: now + input.minutes * 60000,
  }
  commit(client, provider, o, 'grant', now, { order: key, grant, text: input.text })
  return grant
}
export function revokeSource(
  client: Company,
  provider: Company,
  key: string,
  grant: string,
  now = Date.now(),
) {
  const o = linked(client, provider, key, now)
  if (!o.permission || o.permission.id !== grant) throw Error('授权已失效。')
  delete o.permission
  commit(client, provider, o, 'revoke', now)
}

export function canExtract(c: Company, member: string) {
  const person = c.staff.find((s) => s.id === member)
  return (
    !!person &&
    profileOf(person).tools.includes('build_brief') &&
    !reserved(c, member) &&
    !c.tasks.some((t) => occupiedBy(t, member))
  )
}

function extract(
  provider: Company,
  client: Company,
  o: Order,
  worker: string,
  grant: string,
  now: number,
) {
  const p = o.permission
  if (phase(o) !== 'active' || !p || p.id !== grant || p.end <= now || p.start > now)
    throw Error('资料授权已到期或已撤销，请向委托方申请新授权。')
  const employee = provider.staff.find((s) => s.id === worker)
  if (!employee || !canExtract(provider, worker))
    throw Error('请选择空闲且有私聊摘录权限的在职员工。')
  validateAccess(profileOf(employee), 'private', 'extract')
  const source = client.m23?.sources.find((s) => s.order === o.id && s.grant === grant)
  if (!source) throw Error('未找到本单授权的资料。')
  const groups = collect(o.brief, { id: grant, name: p.name, text: source.text }, true)
  const body = [
    ['要点', groups.facts],
    ['行动', groups.actions],
    ['风险', groups.risks],
  ] as const
  const parts = body.flatMap(([label, lines]) =>
    lines
      .slice(0, 2)
      .map(
        (line) =>
          label +
          ' · 第 ' +
          line.line +
          ' 行　' +
          clip(line.value.slice(0, 280)) +
          (line.value.length > 280 ? '…' : ''),
      ),
  )
  if (!parts.length) throw Error('请委托方提供包含正文的资料。')
  return { author: employee.name, body: '依据《' + clip(p.name) + '》\n\n' + parts.join('\n\n') }
}

export function preview(
  provider: Company,
  client: Company,
  key: string,
  worker: string,
  grant: string,
  now = Date.now(),
) {
  const o = linked(client, provider, key, now)
  const output = extract(provider, client, o, worker, grant, now)
  commit(client, provider, o, 'read', now)
  return output.body
}
export function deliver(
  provider: Company,
  client: Company,
  key: string,
  version: number,
  draft: Draft,
  now = Date.now(),
) {
  const o = linked(client, provider, key, now)
  if (phase(o) !== 'active' || version !== o.versions.length + 1 || version > maxVersions)
    throw Error('请核对合同状态和交付版本。')
  let body: string, author: string
  if (draft.mode === 'manual') {
    body = draft.body.trim()
    author = '承接方自撰'
  } else if (draft.mode === 'extract') {
    const output = extract(provider, client, o, draft.worker, draft.grant, now)
    author = output.author
    body = output.body + (draft.note.trim() ? '\n\n补充说明\n' + draft.note.trim() : '')
  } else throw Error('请选择有效的交付方式。')
  if (!text(body, 8000)) throw Error('交付正文须为 1 至 8,000 字。')
  o.versions.push({ body, author, at: now })
  commit(client, provider, o, 'submit', now)
}
export function review(
  client: Company,
  provider: Company,
  key: string,
  version: number,
  decision: { kind: 'accept' } | { kind: 'revise'; note: string },
  now = Date.now(),
) {
  const o = linked(client, provider, key, now)
  if (phase(o) !== 'review' || version !== o.versions.length)
    throw Error('请核对待验收版本，已处理的版本不能重复操作。')
  if (decision.kind === 'accept') {
    o.accepted = now
    delete o.permission
  } else if (decision.kind === 'revise') {
    if (version >= maxVersions) throw Error('已到版本上限，请核对最后一次交付。')
    if (!text(decision.note, 600)) throw Error('请填写 1 至 600 字的修改意见。')
    o.versions.at(-1)!.change = { at: now, note: decision.note.trim() }
  } else throw Error('请选择有效的验收动作。')
  commit(client, provider, o, decision.kind, now)
}

export function contractText(o: Order, clientName: string, providerName: string) {
  const lines = [
    '# ' + clip(o.title),
    '合同号 ' + o.id,
    '委托方 ' + clip(clientName) + '（' + o.client + '）',
    '承接方 ' + clip(providerName) + '（' + o.provider + '）',
    '当前进度 ' + phases[phase(o)],
    '验收要求',
    clip(o.brief),
  ]
  if (o.offer)
    lines.push('报价 USD ' + (o.offer.cents / 100).toFixed(2) + '　交期 ' + clip(o.offer.due))
  if (o.signed !== undefined) lines.push('签约时间 ' + new Date(o.signed).toLocaleString('zh-CN'))
  if (o.accepted !== undefined)
    lines.push(
      '验收通过 v' + o.versions.length + '　' + new Date(o.accepted).toLocaleString('zh-CN'),
    )
  for (const [i, v] of o.versions.entries()) {
    lines.push(
      '## 交付 v' + (i + 1) + ' · ' + v.author + '　' + new Date(v.at).toLocaleString('zh-CN'),
      v.body,
    )
    if (v.change) lines.push('修改意见　' + clip(v.change.note))
  }
  lines.push(
    '## 最近往来',
    o.trail
      .map((e) => '- ' + new Date(e.at).toLocaleString('zh-CN') + '　' + actions[e.kind])
      .join('\n'),
  )
  lines.push('本机协作记录，不触发支付、结算或外部发布。')
  return lines.join('\n\n')
}
