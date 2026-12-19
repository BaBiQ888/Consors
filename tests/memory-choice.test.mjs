import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const client = 'e'.repeat(48)
const { firstSave } = await load('shared/domain/office/model.ts')
const revision = 'a'.repeat(32)
const index = ({ members }, titles = ['先核对日期', '保留出处']) => ({
  items: members.map((member, i) => ({ ...member, revision, titles: titles[i] ? [titles[i]] : [] })),
})

async function until(check) {
  for (let n = 0; n < 150; n++) {
    if (check()) return
    await wait()
  }
  assert.fail('等待派工记忆目录超时')
}

async function desk(t, respond) {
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
    await ui.click('自主派工', '.hr-intro button')
    await until(() => consent() && !consent().disabled)
    await press('员工模型')
  }
  assert.equal(queries.length, 0)
  await open()
  return { ui, people, queries, orders, open, press, field, consent, memory, text, tick }
}

test('M79 批量只取标题，按人排除跨工具页和人员变更保留，派工只提交版本', async (t) => {
  const { ui, people, queries, orders, press, field, consent, memory, text, tick } =
    await desk(t, (data) => index(data))
  await until(() => memory(1)?.checked)
  assert.ok(memory(0).checked)
  assert.match(text(), /先核对日期.*保留出处/)
  assert.equal(queries.length, 1)
  const members = people.map(({ id }, i) => ({ owner: id, session: 'session' + i }))
  assert.deepEqual(queries[0], { client, company: ui.company().id, op: 'memoryIndex', members })
  await tick(consent())
  await tick(memory(1))
  assert.equal(consent().checked, false)
  assert.equal(queries.length, 1)
  await tick(consent())
  await press('配置工具授权')
  await press('回到自主派工')
  await until(() => memory(0)?.checked)
  assert.equal(memory(1).checked, false)
  assert.equal(consent().checked, false)
  const colleague = '允许' + people[1].name + '参与'
  await tick(field(colleague))
  await until(() => memory(0)?.checked && !memory(1))
  assert.deepEqual(queries.at(-1).members, members.slice(0, 1))
  await tick(field(colleague))
  await until(() => memory(1))
  assert.equal(memory(1).checked, false)
  await tick(consent())
  await press('授权并派工')
  await until(() => orders.length === 1)
  assert.deepEqual(orders[0].memories, [{ ...members[0], revision }])
  assert.doesNotMatch(JSON.stringify([orders[0], ui.state()]), /先核对日期|保留出处/)
  await press('进入自主派工')
  await until(() => memory(1)?.checked)
  assert.equal(consent().checked, false)
})

test('M79 目录刷新失败、串会话和超范围内容阻止授权，重试保留原排除选择', async (t) => {
  const { press, consent, memory, text, tick } = await desk(t, (data, n) => {
    const result = index(data)
    if (n === 2) result.items[0].session = 'another'
    if (n === 3) result.items[0].text = '越权内容'
    if (n === 4) result.items.reverse()
    if (n === 5) result.items[0].titles = Array.from({ length: 9 }, (_, i) => '条目' + i)
    return result
  })
  await until(() => memory(1)?.checked)
  await tick(memory(1))
  await tick(consent())
  await press('刷新记忆目录')
  for (let i = 0; i < 4; i++) {
    await until(() => text().includes('不匹配'))
    assert.ok(consent().disabled && !consent().checked)
    assert.doesNotMatch(text(), /先核对日期|越权内容|保留出处|条目/)
    await press('重试读取记忆目录')
  }
  await until(() => memory(0)?.checked)
  assert.equal(memory(1).checked, false)
  assert.ok(!consent().disabled && !consent().checked)
})

test('M79 旧服务不支持目录时显式跳过，本单不带记忆授权', async (t) => {
  const { orders, queries, press, consent, text, tick } = await desk(t, () =>
    Response.json({ error: '不支持的操作。' }, { status: 400 }),
  )
  await until(() => text().includes('无法读取'))
  assert.ok(consent().disabled)
  await press('本单不使用长期记忆')
  await press('配置工具授权')
  await press('回到自主派工')
  await until(() => text().includes('已跳过'))
  assert.equal(queries.length, 1)
  await tick(consent())
  await press('授权并派工')
  await until(() => orders.length === 1)
  assert.ok(!('memories' in orders[0]))
})

test('M79 离开工作台取消旧请求，同号员工切换公司后不显示迟到标题', async (t) => {
  let release, signal
  const { ui, open, queries, memory, consent, text } = await desk(t, (data, n, ctrl) => {
    if (n > 1) return index(data, ['新公司的方法'])
    signal = ctrl
    return new Promise((resolve) => {
      release = () => resolve(index(data, ['旧公司的方法']))
    })
  })
  await until(() => signal && consent().disabled)
  await ui.click('关闭工作台')
  if (ui.all('button').some((btn) => btn.textContent.trim() === '放弃修改并离开'))
    await ui.click('放弃修改并离开')
  await until(() => signal.aborted)
  ui.d.querySelector('.brand').click()
  await wait()
  ui.all('.row.company').find((row) => row.textContent.includes('另一家公司')).click()
  await until(() => ui.company().id === 'other')
  await open()
  await until(() => memory(0)?.checked)
  release()
  await wait()
  assert.equal(queries.at(-1).company, 'other')
  assert.deepEqual(queries[0].members, queries.at(-1).members)
  assert.match(text(), /新公司的方法/)
  assert.doesNotMatch(text(), /旧公司的方法/)
  assert.ok(!consent().checked && !memory(1))
})
