import { historicalOrder, editOrder } from './desk-order-fixture.mjs'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { html, run, wait } from './browser-fixture.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

export const summary = '先核对确认函，遇到日期不一致时请委托人核实。'
export const list = ({ owner, session }, entries = [], version = 0) => ({
  owner, session, entries, revision: String(version).repeat(32),
})

export async function until(check) {
  for (let n = 0; n < 250; n++) {
    if (check()) return
    await wait()
  }
  assert.fail('等待长期记忆界面超时')
}

// Omit respond to exercise real local admission and storage. A responder
// supplies synthetic journal entries to test stale or mismatched replies.
export async function memoryDesk(t, respond) {
  const settings = config({}, true)
  const transport = () => assert.fail('记忆管理不得调用外部服务')
  const duty = openDuty({ settings, path: ':memory:', transport })
  const harness = openHarness({ path: ':memory:', settings, duty, transport, env: {} })
  t.after(() => {
    harness.close()
    duty.close()
  })
  const board = { employees: [], tasks: [], sessions: [] }
  const calls = []
  const ui = await run(t, undefined, {
    client: '8'.repeat(48),
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const d = JSON.parse(options.body)
      if (url === '/api/duty') return Response.json(duty.request(d))
      assert.equal(url, '/api/harness')
      if (d.op === 'read' && respond) return Response.json(board)
      if (['memory', 'saveMemory', 'forgetMemory'].includes(d.op)) {
        calls.push(d)
        if (respond) return Response.json(await respond(d, options.signal))
      }
      return Response.json(await harness.request(d))
    },
  })
  if (respond) {
    for (const [i, { id: owner }] of ui.company().staff.slice(0, 2).entries()) {
      const session = 'session' + i
      const id = 'job' + i
      board.sessions.push({ id: session, owner, turns: 1, created: 1, updated: 1 })
      board.tasks.push({
        id, root: id, owner, session, team: [owner], engine: 'model', goal: '核对日期',
        phase: 'done', result: '受限的交稿原文', attempts: 2, limit: 6, created: 1, updated: 1,
        usage: { input: 0, output: 0, unknown: 0 },
        history: [
          { type: 'error', call: 'failed', name: 'propose_experience', text: '未通过', at: 1,
            args: { text: '错误的提议' } },
          { type: 'tool', call: 'ok', name: 'propose_experience', at: 2,
            text: '已提出工作方法，等待用户确认，尚未生效。', args: { text: summary } },
        ],
      })
    }
  }
  const field = (name) => ui.d.querySelector('.hr-panel [aria-label="' + name + '"]')
  const panel = () => field('员工长期记忆')?.textContent || ''
  const press = (name) => ui.click(name, '.hr-panel button')
  const set = async (name, value) => {
    const el = field(name)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new ui.w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    await wait()
  }
  await ui.click('经营工作台', 'nav button')
  if (!respond) await historicalOrder(harness, '8'.repeat(48), ui.company())
  await ui.click('员工后台', '.ws-menu button')
  if (!respond) await until(() => ui.d.querySelector('.hr-result'))
  await press('进入员工会话')
  await until(() => field('员工长期记忆'))
  assert.deepEqual(calls, [])
  return { ui, field, panel, press, set, calls }
}

export const client = 'e'.repeat(48)
export async function memoryChoice(t, respond) {
  const { firstSave } = await load('shared/domain/office/model.ts')
  const initial = firstSave()
  const first = initial.companies[0]
  // Simulate a workspace copy whose staff and session identifiers overlap.
  initial.companies.push({ ...structuredClone(first), id: 'other', name: '另一家公司' })
  const people = first.staff.slice(0, 2)
  const sessions = people.map(({ id }, i) => ({
    owner: id, id: 'session' + i, turns: 1, created: 1, updated: 1,
  }))
  const settings = config({ CONSORS_MODEL: 'controlled' }, true)
  const duty = openDuty({ path: ':memory:', settings, transport: assert.fail })
  t.after(() => duty.close())
  const initialized = new Set()
  const queries = []
  const orders = []
  const ui = await run(t, initial, {
    client,
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const data = JSON.parse(options.body)
      if (url === '/api/duty') {
        if (!initialized.has(data.company)) {
          duty.request({
            client, company: data.company, action: 'limit', target: '', calls: 12, usd: null,
          })
          initialized.add(data.company)
        }
        return Response.json(duty.request(data))
      }
      assert.equal(url, '/api/harness')
      if (data.op === 'memoryIndex') {
        queries.push(data)
        const reply = await respond(data, queries.length, options.signal)
        return reply instanceof Response ? reply : Response.json(reply)
      }
      if (data.op === 'submit') orders.push(data)
      return Response.json({ sessions, tasks: [], employees: [] })
    },
  })
  const press = (name) => ui.click(name, '.hr-panel button')
  const field = (name) => ui.d.querySelector('.hr-panel [aria-label="' + name + '"]')
  const consent = () => field('授权本工作单')
  const memory = (i) => field('允许' + people[i].name + '查阅长期记忆')
  const text = () => field('本单长期记忆')?.textContent ?? ''
  async function tick(el) {
    assert.ok(el && !el.disabled)
    el.click()
    await wait()
  }
  async function open() {
    await ui.click('经营工作台', 'nav button')
    await ui.click('工具授权', '.ws-menu button')
    await tick(field('允许' + people[1].name + '参与'))
    await press('回到自主派工')
    await editOrder(ui, '工作目标', '核对开放日期')
  }
  assert.equal(queries.length, 0)
  await open()
  return { ui, people, queries, orders, open, press, field, consent, memory, text, tick }
}
