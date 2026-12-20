import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { renderPage } from '../shared/dist/contracts/session.js'
import { load } from './load.mjs'

const { readEntry, checkGoalProject, verifyAccepted, updateEntry, supportsEntries } = await load(
  'frontend/modules/employees/hooks/entryClient.ts',
)
const origin = { kind: 'meeting', id: 'meeting1', topic: 1, version: 'a'.repeat(64) }
const revision = 'b'.repeat(64)
const deliveryVersion = 'c'.repeat(64)
const item = {
  id: 'job',
  owner: 'author',
  origin,
  goal: '核对通知',
  result: '周五开馆',
  phase: 'done',
  open: false,
  created: 11,
  updated: 12,
  used: 2,
  limit: 4,
  next: '核对结果',
  usage: { input: 21, output: 1, unknown: 0 },
  deliveryVersion,
}
const page = (...items) => ({ version: 1, revision, items, more: false })

function browser(t) {
  const session = { token: 'page', duty: true, entryWork: 1 }
  const w = new JSDOM(renderPage('<head></head>', session), { url: 'https://consors.invalid/' })
    .window
  w.localStorage.setItem('consors:duty:v1', 'd'.repeat(48))
  const calls = []
  const ctx = { calls, reply: page(item), signal: new AbortController().signal }
  const fetch = async (_, { body }) => {
    calls.push(JSON.parse(body))
    return ctx.reply instanceof Response ? ctx.reply : Response.json(ctx.reply)
  }
  const globals = { document: w.document, localStorage: w.localStorage, fetch }
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else delete globalThis[name]
    })
  }
  t.after(() => w.close())
  return ctx
}

test('M81 网页只按已声明的能力展示入口，来源查询不发送交稿或源版本', async (t) => {
  const ctx = browser(t)
  assert.equal(supportsEntries(), true)
  const { items } = await readEntry('office', origin)
  assert.equal(items[0].result, item.result)
  assert.deepEqual(ctx.calls[0].origin, { kind: 'meeting', id: 'meeting1', topic: 1 })
  ctx.reply = { version: 1, revision, unchanged: true }
  assert.ok((await readEntry('office', origin, { ifRevision: revision })).unchanged)
  await assert.rejects(readEntry('office', origin), /不匹配/)
  document.querySelector('meta[name="consors-duty"]').removeAttribute('data-entry-work')
  assert.equal(supportsEntries(), false)
})

test('M81 入口拒绝错议题、重号、超量、未决交稿和超限响应', async (t) => {
  const ctx = browser(t)
  for (const reply of [
    page({ ...item, origin: { ...origin, topic: 0 } }),
    page(item, item),
    page(...Array.from({ length: 9 }, (_, n) => ({ ...item, id: 'job' + n }))),
    page({ ...item, open: true }),
    page({ ...item, truncated: true }),
    page({ ...item, result: '字'.repeat(30001) }),
  ]) {
    ctx.reply = reply
    await assert.rejects(readEntry('office', origin), /不匹配/)
  }
  ctx.reply = new Response(' '.repeat(2 * 1024 * 1024 + 1))
  await assert.rejects(readEntry('office', origin), /超限/)
})

test('M81 验收核对短回执，采用前重读指定单号、来源版本、正文和验收结果', async (t) => {
  const ctx = browser(t)
  ctx.reply = { accepted: true, id: item.id, deliveryVersion: revision }
  await assert.rejects(updateEntry('office', item, 'accept', ctx.signal), /不匹配/)
  const accepted = { ...item, review: { decision: 'accepted', at: 13 } }
  for (const patch of [
    { id: 'other' },
    { owner: 'other' },
    { goal: '已换目标' },
    { result: '已换正文' },
    { deliveryVersion: revision },
    { origin: { ...origin, version: revision } },
    { review: undefined },
  ]) {
    ctx.reply = page({ ...accepted, ...patch })
    await assert.rejects(verifyAccepted('office', item, ctx.signal), /不匹配|变化/)
  }
  ctx.reply = page(accepted)
  assert.equal((await verifyAccepted('office', item, ctx.signal)).result, item.result)
  assert.ok(ctx.calls.slice(1).every((req) => req.op === 'entry' && req.id === item.id))
})

test('M82 来源只接收有界的当前邀请计数，拒绝多余字段、负数或超量', async (t) => {
  const ctx = browser(t)
  const invitations = {
    waiting: 0,
    accepted: 0,
    done: 2,
    decline: 0,
    counter: 0,
    expired: 0,
    blocked: 0,
  }
  ctx.reply = page({ ...item, invitations })
  assert.deepEqual((await readEntry('office', origin)).items[0].invitations, invitations)
  for (const patch of [{ text: '私有建议' }, { done: -1 }, { waiting: 24 }, { accepted: 0.5 }]) {
    ctx.reply = page({ ...item, invitations: { ...invitations, ...patch } })
    await assert.rejects(readEntry('office', origin), /不匹配/)
  }
})

test('M89 来源只接收当前异议计数，已取舍不再标为阻塞或同事交稿', async (t) => {
  const ctx = browser(t)
  const dissent = { pending: 0, adopt: 1, overrule: 1, reassign: 0 }
  ctx.reply = page({ ...item, dissent })
  const [summary] = (await readEntry('office', origin)).items
  assert.deepEqual(summary.dissent, dissent)
  assert.equal(summary.invitations, undefined)
  for (const patch of [{ text: '依据' }, { adopt: -1 }, { overrule: 23 }, { pending: 1 }, { reassign: 1 }]) {
    ctx.reply = page({ ...item, dissent: { ...dissent, ...patch } })
    await assert.rejects(readEntry('office', origin), /不匹配/)
  }
})

test('M81 旧服务或错项目回执不提供预算能力，交接拒绝错单、重号和异常状态', async (t) => {
  const ctx = browser(t)
  const project = { kind: 'team', id: 'goal-library' }
  const check = () => checkGoalProject('office', project.id, ctx.signal)
  const empty = { version: 1, revision, items: [], more: false }
  ctx.reply = empty
  assert.equal((await readEntry('office', project)).projectBudget, undefined)
  await assert.rejects(check(), /不匹配/)
  ctx.reply = { ...empty, projectBudget: 'goal-other', outstanding: [] }
  assert.equal((await readEntry('office', project)).projectBudget, undefined)
  await assert.rejects(check(), /不匹配/)
  const row = { id: 'work', owner: 'author', state: 'active' }
  ctx.reply = { version: 1, revision, projectBudget: project.id, outstanding: [row, row] }
  await assert.rejects(check(), /不匹配/)
  ctx.reply.outstanding = [{ ...row, state: 'unknown' }]
  await assert.rejects(check(), /不匹配/)
  ctx.reply.outstanding = [row]
  assert.deepEqual((await check()).rows, [row])
})
