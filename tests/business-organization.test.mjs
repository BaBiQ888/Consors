import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { load } from './load.mjs'

const base = 'frontend/modules/employees/application/business/'
const { organization } = await load(base + 'organization.ts')
const { inputFor } = await load(base + 'contracts.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const signal = new AbortController().signal

function fixture() {
  const initial = makeCompany('合成组织', true)
  let state = { active: initial.id, companies: [initial] }
  const read = () => state.companies.find(c => c.id === state.active)
  const ports = { read, current: () => true, workspace: { current: () => state, save: next => { state = next } } }
  async function prepare(id, op, args = {}) {
    const item = organization.find(row => row.id === id).actions[op]
    const c = structuredClone(read())
    const draft = { company: c, changes: [], shelf: null }
    const plan = await item.run({ c, draft, ports, signal }, inputFor(item, JSON.stringify(args)))
    return { ...plan, draft }
  }
  async function perform(id, op, args) {
    const step = await prepare(id, op, args)
    await step.verify?.(signal)
    if (step.execute) {
      assert.ok(step.preview.length)
      return step.execute(signal)
    }
    if (step.draft.changes.length) Object.assign(read(), step.draft.company)
    return step.observation
  }
  return { ports, read, prepare, perform, switchCompany: id => { state.active = id } }
}

test('业务 M20 M21 真实生活记录和来访，活动去重、在用房间及存档约束', async () => {
  const { perform, prepare, read } = fixture()
  const [first, second] = read().staff
  const name = first.name
  await perform(20, 'preferences', { name, birthday: '02-29', style: 'quiet' })
  const { today } = await perform(20, 'calendar', { name })
  const activity = { name, peer: second.name, scene: today.at(-1).scene, choice: 'note' }
  await perform(20, 'interact', activity)
  await assert.rejects(perform(20, 'interact', activity), /保存/)
  assert.equal(read().m20.memories.length, 1)
  const floor = await prepare(21, 'add', { name: '研习部' })
  assert.equal(read().m21, undefined)
  assert.equal(floor.draft.changes[0].effect, 'local')
  await perform(21, 'add', { name: '研习部' })
  await perform(21, 'decorate', { level: '2', theme: 'sea' })
  await perform(21, 'visit', { level: '2', room: 'A', name })
  await assert.rejects(perform(21, 'remove', { level: '2' }), /来访/)
  await assert.rejects(perform(21, 'search', { name, query: '核对' }), /图书馆/)
  const loaded = restore(backup(read()), [])
  assert.equal(loaded.m21.floors[0].rooms[0].visitors[0], first.id)
  await perform(21, 'leave', { name })
  await perform(21, 'remove', { level: '2' })
  assert.equal(read().m21.floors.length, 0)
})

test('业务 M24 M25 录用、安装和建司隔离，禁止模型追加审批字段', async () => {
  const { perform, prepare, read, ports } = fixture()
  const original = read().id
  await assert.rejects(prepare(24, 'install', { sku: 'intake', approved: 'true' }), /字段/)
  await perform(24, 'install', { sku: 'intake' })
  assert.deepEqual(read().m14.installed[0].owners, [])
  await assert.rejects(perform(24, 'install', { sku: 'intake' }), /已安装/)
  await perform(24, 'hire', { sku: 'growth', name: '小叶' })
  assert.equal(read().staff.at(-1).name, '小叶')
  const plan = await prepare(25, 'create', { name: '门店', template: 'software' })
  assert.equal(ports.workspace.current().companies.length, 1)
  await plan.execute(signal)
  await assert.rejects(plan.execute(signal), /已处理/)
  assert.equal(read().id, original)
  const next = ports.workspace.current().companies[1]
  assert.equal(next.m25.template, 'software')
  await assert.rejects(prepare(25, 'switch', { name: '门店' }), /无法切换/)
  ports.workspace.switchTo = company => { ports.workspace.current().active = company.id; return true }
  const enter = await prepare(25, 'switch', { name: '门店' })
  assert.equal(read().id, original)
  next.name = '已更名'
  await assert.rejects(enter.execute(signal), /唯一/)
  assert.equal(read().id, original)
  await perform(25, 'switch', { name: '已更名' })
  assert.equal(read().id, next.id)
})

test('业务 M23 按本机公司身份双写，拒绝过期确认和改版，交付不传模型', async () => {
  const { prepare, perform, read, ports, switchCompany } = fixture()
  const client = read().id
  await perform(25, 'create', { name: '合作方', template: 'content' })
  const provider = ports.workspace.current().companies[1].id
  const post = { partner: '合作方', title: '检查记录', brief: '写明日期' }
  const inactive = await prepare(23, 'post', post)
  switchCompany(provider)
  await assert.rejects(inactive.execute(signal), /变化|切换/)
  switchCompany(client)
  await perform(23, 'post', post)
  const id = read().m23.orders[0].id
  await assert.rejects(perform(23, 'quote', { id, amount: '12', due: '周三' }))
  switchCompany(provider)
  await perform(23, 'quote', { id, amount: '12', due: '周三' })
  switchCompany(client)
  const old = await prepare(23, 'sign', { id })
  await perform(23, 'sign', { id })
  await assert.rejects(old.execute(signal), /变化/)
  await perform(23, 'grant', { id, name: '日期', text: '内部日程仅委托方有原文。', minutes: '5' })
  switchCompany(provider)
  assert.equal(read().m23.sources.length, 0)
  await perform(23, 'deliver', { id, version: '1', body: '交付正文核对' })
  switchCompany(client)
  assert.doesNotMatch(JSON.stringify(await perform(23, 'list')), /内部日程|交付正文/)
  const review = await prepare(23, 'review', { id, version: '1', decision: 'accept' })
  assert.match(review.preview.join(' '), /交付正文/)
  await review.execute(signal)
  const [a, b] = ports.workspace.current().companies
  assert.deepEqual(a.m23.orders, b.m23.orders)
  assert.equal(a.m23.sources.length, 0)
  assert.ok(a.m23.orders[0].accepted)
  await perform(23, 'transfer', { id, version: '1', target: 'knowledge', reader: read().staff[0].name })
  assert.equal(read().m15.docs[0].audience.id, read().staff[0].id)
  await perform(23, 'transfer', { id, version: '1', target: 'document' })
  assert.equal(read().m18.files[0].versions[0].content.text, '交付正文核对')
})

function replace(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { value, configurable: true })
  t.after(() => original ? Object.defineProperty(globalThis, name, original) : Reflect.deleteProperty(globalThis, name))
}
test('业务 M22 M40 M41 M59 M60 M61 同一登录访问内存同步站，账号变化撤销待确认操作', async t => {
  const hub = openHub({ path: ':memory:' })
  t.after(() => hub.close())
  const { prepare, perform, ports } = fixture()
  const auth = { username: '沙盒甲', password: 'synthetic-station-example' }
  ports.cloudAuth = () => auth
  const calls = []
  replace(t, 'document', { querySelector: () => ({ dataset: { token: 'fixture' } }) })
  replace(t, 'fetch', async (_, { body }) => {
    const request = JSON.parse(body)
    calls.push(request.action)
    try { return Response.json(await hub.request(request)) }
    catch (error) { return Response.json({ error: error.message }, { status: error.status || 400 }) }
  })
  const registration = await prepare(22, 'register')
  assert.doesNotMatch(JSON.stringify(registration), /synthetic-station-example/)
  auth.username = '沙盒乙'
  await assert.rejects(registration.execute(signal), /改变/)
  assert.equal(calls.length, 0)
  await perform(22, 'register')
  await perform(22, 'push')
  const [snapshot] = await perform(22, 'list')
  const inspection = { id: snapshot.id, version: String(snapshot.version) }
  await perform(22, 'queue', { ...inspection, delay: '60' })
  await perform(22, 'cancel', inspection)
  assert.equal((await perform(22, 'inspect', inspection)).job.status, 'cancelled')
  await perform(22, 'queue', inspection)
  const report = await prepare(22, 'inspect', { ...inspection, report: 'yes' })
  assert.doesNotMatch(JSON.stringify(report.observation), /工作交付/)
  assert.match(await report.execute(signal), /工作交付/)
  await perform(22, 'pull', { id: snapshot.id })
  assert.equal(ports.workspace.current().companies.length, 2)
  const source = { title: '核查', goal: '整理合成材料', text: '合成材料不放入观察。' }
  await perform(40, 'create', { ...source, delay: '3600' })
  const [job] = await perform(40, 'list')
  assert.equal(job.state, 'queued')
  await perform(40, 'stop', { id: job.id })
  await perform(41, 'create', source)
  const { items: [order] } = await perform(41, 'list')
  const command = { id: order.id, version: String(order.version), text: '本周三' }
  await perform(41, 'comment', command)
  await assert.rejects(perform(41, 'comment', command), /版本/)
  assert.doesNotMatch(JSON.stringify(await perform(41, 'inspect', { id: order.id })), /合成材料|本周三/)
  const details = view => perform(41, 'inspect', { id: order.id, view })
  assert.match(await details('history'), /本周三/)
  assert.match(await details('material'), /合成材料/)
  const guest = await hub.request({ action: 'register', username: '协作甲', password: 'collab-synthetic-password' })
  const current = async () => {
    const { id, version } = await perform(41, 'inspect', { id: order.id })
    return { id, version: String(version) }
  }
  await perform(41, 'invite', { ...await current(), role: 'editor', username: guest.username })
  const { pending } = await perform(41, 'inspect', { id: order.id })
  await assert.rejects(prepare(41, 'cancelInvite', { ...await current(), invitation: order.id }), /pending/)
  const revoke = await prepare(41, 'cancelInvite', { ...await current(), invitation: pending[0].id })
  assert.ok(revoke.preview.includes(guest.username) && revoke.preview.includes('editor'))
  const editor = (op, args) => hub.request({ action: 'collab', session: guest.session, op, ...args })
  const repeatInvite = async () => prepare(41, 'invite', { ...await current(), role: 'editor', username: guest.username })
  await assert.rejects(repeatInvite(), /待处理的邀请/)
  await editor('join', { id: pending[0].id })
  await assert.rejects(repeatInvite(), /已经加入/)
  await assert.rejects(prepare(41, 'assign', { ...await current(), username: '编辑' + guest.username }), /members/)
  await perform(41, 'assign', { ...await current(), username: guest.username })
  await editor('submit', { id: order.id, version: Number((await current()).version), text: '测试交付稿' })
  await assert.rejects(perform(41, 'document', await current()), /验收/)
  assert.match(await details('draft'), /测试交付稿/)
  await perform(41, 'approve', await current())
  await perform(41, 'document', await current())
  assert.equal(ports.read().m18.files[0].versions[0].content.text, '测试交付稿')
  await perform(59, 'create', { name: '分发组织' })
  const { tenants: [org] } = await perform(59, 'list')
  const tenant = org.id
  assert.equal((await perform(59, 'list', { name: '分发' })).tenants[0].id, tenant)
  assert.deepEqual((await perform(59, 'list', { name: '另一组织' })).tenants, [])
  await perform(59, 'department', { tenant, version: String(org.version), name: '值班部' })
  const tenantState = await perform(59, 'inspect', { tenant })
  assert.equal(tenantState.departments[0].name, '值班部')
  await perform(59, 'invite', { tenant, version: String(tenantState.version), username: guest.username, role: 'viewer' })
  const invited = await perform(59, 'inspect', { tenant })
  const ref = { tenant, version: String(invited.version) }
  await assert.rejects(prepare(59, 'cancel', { ...ref, invitation: tenant }), /pending/)
  const withdrawal = await prepare(59, 'cancel', { ...ref, invitation: invited.pending[0].id })
  assert.ok(withdrawal.preview.includes(guest.username) && withdrawal.preview.includes('viewer'))
  await withdrawal.execute(signal)
  assert.equal((await perform(59, 'inspect', { tenant })).pending.length, 0)
  await perform(60, 'submit', { tenant, kind: 'summary', name: '总结', goal: source.goal, text: source.text })
  const queue = await perform(60, 'list', { tenant })
  assert.doesNotMatch(JSON.stringify(queue), /合成材料/)
  await perform(60, 'local', { tenant, job: queue.next })
  assert.equal((await perform(61, 'summary', { tenant })).units, 1)
  assert.equal((await perform(61, 'estimate', { units: '102' })).over, 2)
  const stale = await prepare(40, 'delete', { id: job.id })
  await perform(22, 'logout')
  await assert.rejects(stale.execute(signal), /改变/)
  await assert.rejects(perform(59, 'list'), /登录/)
})

test('业务 M62 离线主框架复核状态，本机服务窗口逐次核准且无原生桥权限', async t => {
  const { prepare, perform } = fixture()
  const calls = []
  const host = { location: { protocol: 'https:' } }
  host.top = host.self = host
  let notifications = false
  host.webkit = { messageHandlers: { consors: { postMessage: async op => {
    calls.push(op)
    if (op === 'notifications') notifications = !notifications
    return { notifications, updates: false, version: 'example' }
  } } } }
  replace(t, 'window', host)
  replace(t, 'document', { querySelector: () => ({ content: 'example' }) })
  await assert.rejects(perform(62, 'hide'), /离线/)
  assert.deepEqual(calls, [])
  host.location.protocol = 'file:'
  const plan = await prepare(62, 'notifications', { enabled: 'yes' })
  assert.deepEqual(calls, ['status'])
  notifications = true
  await assert.rejects(plan.execute(signal), /变化/)
  assert.deepEqual(calls, ['status', 'status'])
  await perform(62, 'notifications', { enabled: 'no' })
  assert.equal(notifications, false)
  await assert.rejects(perform(62, 'update'), /更新源/)
  await assert.rejects(perform(62, 'test'), /提醒/)
  const count = calls.length
  const prompts = []
  host.location = new URL('http://127.0.0.1:4399/')
  host.navigator = { userAgent: 'Chrome' }
  host.confirm = () => true
  let receipt = true
  host.prompt = (command, value) => { prompts.push([command, value]); return receipt }
  await assert.rejects(perform(62, 'hide'), /普通网页/)
  host.navigator.userAgent = 'AppleWebKit ConsorsService/example ConsorsReview/1'
  assert.deepEqual(await perform(62, 'status'), { native: false, macReview: true, service: true })
  assert.deepEqual(await perform(62, 'service'), { service: true })
  const pending = await prepare(62, 'hide')
  assert.deepEqual(prompts, [])
  host.top = {}
  await assert.rejects(pending.execute(signal), /变化/)
  host.top = host
  await assert.rejects(perform(62, 'hide'), /未确认/)
  receipt = 'ConsorsReview/1/hide/example/cancelled'
  await assert.rejects(perform(62, 'hide'), /取消/)
  receipt = 'ConsorsReview/1/enable/example/accepted'
  await assert.rejects(perform(62, 'hide'), /未确认/)
  assert.match(await perform(62, 'notifications', { enabled: 'yes' }), /已受理/)
  assert.deepEqual(prompts.at(-1), ['ConsorsReview/1/enable', ''])
  assert.equal(calls.length, count)
})

test('M118 助手调整员工外观、添置和移走家具、修改公司名称', async () => {
  const { perform, prepare, read } = fixture()
  const [first] = read().staff
  await assert.rejects(prepare(20, 'look', { name: first.name }), /要调整的外观/)
  await assert.rejects(prepare(20, 'look', { name: first.name, hair: 'mohawk' }), /可选值/)
  await assert.rejects(prepare(20, 'look', { name: first.name, topColor: 'red' }), /#RRGGBB/)
  const look = await prepare(20, 'look', { name: first.name, hair: 'curly', glasses: 'round', topColor: '#336699' })
  assert.equal(look.draft.changes[0].effect, 'local')
  await perform(20, 'look', { name: first.name, hair: 'curly', glasses: 'round', topColor: '#336699' })
  const appearance = read().staff[0].appearance
  assert.deepEqual([appearance.hair, appearance.glasses, appearance.topColor], ['curly', 'round', '#336699'])
  const plants = () => read().items.filter((i) => i.kind === 'plant').length
  const before = plants()
  await perform(21, 'furniture', { operation: 'add', kind: 'plant', count: '2' })
  assert.equal(plants(), before + 2)
  await perform(21, 'furniture', { operation: 'remove', kind: 'plant' })
  assert.equal(plants(), before + 1)
  const desks = read().items.filter((i) => i.kind === 'desk')
  if (desks.every((d) => read().staff.some((s) => s.seat === d.id)))
    await assert.rejects(prepare(21, 'furniture', { operation: 'remove', kind: 'desk' }), /没人使用|有人/)
  await assert.rejects(prepare(21, 'furniture', { operation: 'add', kind: 'piano' }), /可选值/)
  await assert.rejects(prepare(25, 'rename', { name: read().name }), /已经叫/)
  await perform(25, 'rename', { name: '新名字工作室' })
  assert.equal(read().name, '新名字工作室')
  assert.match(read().events[0].text, /公司更名为「新名字工作室」/)
})
