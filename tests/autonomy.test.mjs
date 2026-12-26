import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
const { needsConfirmation, rememberConsent, rememberFree, forget, autonomyOf, maxRunCalls } =
  await load('shared/application/autonomy.ts')
const { makeCompany, restore, backup } = await load('shared/domain/office/model.ts')

const route = (alias, destination = 'api.example.test', prices = [1, 2]) => ({ alias, model: alias + '-model', destination, prices })
function company({ calls = 200, usd = null, used = 0, unknown = 0, amount = 0, prices = [1, 2] } = {}) {
  const c = makeCompany('合成公司', true)
  c.duty = { pending: [], ack: [], ledger: {
    limits: { '': { calls, usd } }, totals: { used, held: 0, amount, unknown }, prices, jobs: [],
  } }
  return c
}
const kinds = reasons => reasons.map(r => r.kind)

test('M118 只读和本公司内可改回的操作直接办理，其余影响和未登记的操作要确认', () => {
  const c = company()
  assert.deepEqual(needsConfirmation(c, ['read', 'local', 'local']), [])
  assert.deepEqual(kinds(needsConfirmation(c, ['external', 'external', 'delete', 'authority', undefined])),
    ['external', 'delete', 'authority', 'unknown'])
})

test('M118 预算内、已同意服务商且有单价时派工不打断；额度不足、首次服务商、无单价要确认', () => {
  const c = company()
  const spend = { turns: 24, routes: [route('fast')] }
  assert.deepEqual(kinds(needsConfirmation(c, ['local'], spend)), ['consent'])
  rememberConsent(c, 'api.example.test')
  assert.deepEqual(needsConfirmation(c, ['local'], spend), [])
  assert.match(c.events[0].text, /已记住.*api\.example\.test/)

  const low = company({ calls: 30, used: 10 })
  rememberConsent(low, 'api.example.test')
  const [budget] = needsConfirmation(low, [], spend)
  assert.deepEqual([budget.kind, budget.needed, budget.left, budget.raisable], ['calls', maxRunCalls, 20, true])
  // A project limit is raised in the details, not from the card.
  low.duty.ledger.limits.p = { calls: 5, usd: null }
  const [project] = needsConfirmation(low, [], { ...spend, target: 'p' })
  assert.deepEqual([project.left, project.raisable], [5, false])
  assert.match(project.text, /项目额度只剩 5 次/)
  assert.match(budget.text, new RegExp('最多可能用 ' + maxRunCalls + ' 次调用，额度只剩 20 次'))
  assert.deepEqual(needsConfirmation(low, [], { ...spend, turns: 8 }), [])

  const unpriced = { turns: 4, routes: [route('local', 'api.example.test', null)] }
  const [price] = needsConfirmation(c, [], unpriced)
  assert.deepEqual([price.kind, price.route], ['price', 'local'])
  rememberFree(c, 'local')
  assert.deepEqual(needsConfirmation(c, [], unpriced), [])
  // The service prices its default model with the default rate.
  assert.deepEqual(needsConfirmation(company(), [], { turns: 4, routes: [route('main', 'x', null)], defaultModel: 'main' })
    .map(r => r.kind), ['consent'])
})

test('M118 设了金额上限时按保守估算判断，未知费用和无单价不能记住为免费', () => {
  const c = company({ usd: 1_000_000, amount: 999_000 })
  rememberConsent(c, 'api.example.test')
  const over = needsConfirmation(c, [], { turns: 24, routes: [route('fast', 'api.example.test', [1, 1])] })
  assert.deepEqual(kinds(over), ['budget'])
  assert.match(over[0].text, /预计最多 .*金额上限只剩/)
  assert.deepEqual(needsConfirmation(company({ usd: 10_000_000_000 }), [], { turns: 2, routes: [] }), [])
  const unknown = company({ usd: 10_000_000, unknown: 1 })
  assert.match(needsConfirmation(unknown, [], { turns: 2, routes: [] })[0].text, /未核实金额/)
  const capped = company({ usd: 10_000_000 })
  rememberConsent(capped, 'api.example.test')
  rememberFree(capped, 'local')
  const reasons = needsConfirmation(capped, [], { turns: 2, routes: [route('local', 'api.example.test', null)] })
  assert.deepEqual(kinds(reasons), ['budget'])
  assert.match(reasons[0].text, /没有单价/)
})

test('M118 没有账本时要确认；撤回后重新询问；导出和恢复的副本不带授权', () => {
  const offline = makeCompany('合成公司', true)
  assert.deepEqual(kinds(needsConfirmation(offline, [], { turns: 1, routes: [] })), ['ledger'])
  const c = company()
  rememberConsent(c, 'api.example.test')
  rememberFree(c, 'local')
  assert.equal(JSON.parse(backup(c)).company.autonomy, undefined)
  const copy = restore(JSON.stringify({ format: 'consors-company', version: 1, company: structuredClone(c) }), [])
  assert.equal(copy.autonomy, undefined)
  forget(c, { destination: 'api.example.test' })
  assert.deepEqual(autonomyOf(c), { providers: [], free: ['local'] })
  forget(c, { alias: 'local' })
  assert.equal(c.autonomy, undefined)
  assert.deepEqual(kinds(needsConfirmation(c, [], { turns: 1, routes: [route('fast')] })), ['consent'])
  c.autonomy = { providers: 'api.example.test', free: [] }
  assert.deepEqual(autonomyOf(c), { providers: [], free: [] })
})
