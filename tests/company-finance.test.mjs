import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { config } from '../backend/dist/http/gateway.js'
import { load } from './load.mjs'
const { budgetTool, reportCompany, financeEntry } = await load('frontend/modules/employees/application/companyFinance.ts')
const { makeCompany } = await load('shared/domain/office/model.ts')
const { startGoalProject } = await load('shared/domain/collaboration/project.ts')

test('M109 项目和员工的已核实金额、估算、未知及退回比例可分辨，不暴露交付正文', () => {
  const c = makeCompany('合成公司', true)
  const owner = c.staff[0].id
  const target = startGoalProject(c, { title: '复核', owner, goal: '复核日期', material: '不得公开的原书' })
  const jobs = [{ actual: 0 }, { actual: 15, estimate: 45 }, { estimate: 24 }, { reserveUSD: 518 }, {}]
    .map((r, id) => ({ id: String(id), owner, target, status: 'done', called: 1, ...r }))
  jobs.push({ ...jobs[1], owner: c.staff[1].id, target: 'elsewhere' })
  c.duty = { ledger: { limits: { '': { calls: 10 } }, jobs, totals: { used: 6, held: 0 } } }
  const orders = ['returned','accepted',undefined].map(review => ({ owner, phase: 'done', review,
    result: '交付正文禁止进入观察', origin: { kind: 'team', id: target, version: 'v' } }))
  const report = reportCompany(c, orders, { project: '复核' })
  assert.equal(report.employees.length, 1)
  assert.equal(report.projects[0].quality.returned, 1)
  assert.equal(report.quality.pending, 1)
  assert.equal(report.billing.confirmedUSD, '$0.000015')
  assert.equal(report.billing.estimateUSD, '$0.000024')
  assert.equal(report.billing.unknown, 2)
  assert.doesNotMatch(JSON.stringify(report), /交付正文禁止|不得公开/)
  const draft = { company: c, changes: [] }
  financeEntry(draft, { action: 'income', amount: '10.90', note: '合成业务' })
  // Bookkeeping stays with the owner; a void cannot be taken back (M118).
  assert.equal(draft.changes[0].effect, 'authority')
  financeEntry(draft, { action: 'void', id: c.m19.entries[0].id })
  assert.equal(draft.changes[1].effect, 'delete')
  assert.equal(reportCompany(c, orders, {}).companyBooks.income, '$0.00')
})

test('M109 真实账本超额暂停，增额不能自动恢复，只继续逐单核准的任务', async t => {
  const c = makeCompany('合成公司', true)
  const owner = c.staff[0].id
  const target = startGoalProject(c, { title: '检查', owner, goal: '检查', material: '' })
  const scope = { client: 'f'.repeat(48), company: c.id }
  let called = 0
  const duty = openDuty({ settings: config({ CONSORS_MODEL: 'fixture' }), path: ':memory:',
    transport: async () => {
      called++
      return Response.json({ choices: [{ message: { content: '合成交付' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
    } })
  t.after(() => duty.close())
  function send(command) {
    c.duty = { ledger: duty.request({ ...scope, ...command }) }
    return true
  }
  const sync = () => send({ action: 'sync' })
  const state = id => c.duty.ledger.jobs.find(j => j.id === id).status
  send({ action: 'limit', target: '', calls: 6, usd: null })
  send({ action: 'limit', target, calls: 0, usd: null })
  for (const id of ['first','second']) {
    send({ action: 'submit', ticket: { id, target, kind: 'private', engine: 'model', name: 'fixture', role: '核对员',
      prompt: '复核', source: { id: 'doc', name: '文档', text: '检查日期' },
      scope: { company: c.id, owner, source: 'doc', task: target } } })
  }
  sync()
  assert.equal(state('first'), 'budget')
  const change = budgetTool(c, { action: 'set', project: '检查', calls: '2' }, send)
  assert.equal(c.duty.ledger.limits[target].calls, 0)
  const active = new AbortController().signal
  await change.execute(active)
  assert.equal(state('second'), 'budget')
  assert.equal(called, 0)
  await budgetTool(c, { action: 'resume', id: 'first' }, send).execute(active)
  for (let n = 0; n < 90 && state('first') !== 'done'; n++) { await wait(8); sync() }
  assert.equal(state('first'), 'done')
  assert.equal(state('second'), 'budget')
  assert.equal(called, 1)
  assert.throws(() => budgetTool(c, { action: 'resume', id: 'first' }, send))
})
