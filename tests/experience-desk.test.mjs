import { historicalOrder } from './desk-order-fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'

const client = 'e'.repeat(48)
const method = '逐项核对不同版本的差异，并保留出处。'
async function until(check) {
  for (let n = 0; n < 250; n++) {
    if (check()) return
    await wait()
  }
  assert.fail('等待员工经验界面超时')
}

async function desk(t, fixture) {
  const settings = config(fixture ? { CONSORS_MODEL: 'controlled' } : {}, true)
  const forbid = () => assert.fail('经验界面回归不调用外部模型')
  const duty = openDuty({ settings, path: ':memory:', transport: forbid })
  const harness = openHarness({ path: ':memory:', settings, duty, transport: forbid, env: {} })
  t.after(() => {
    harness.close()
    duty.close()
  })
  const calls = []
  const board = { employees: [], tasks: [], sessions: [] }
  let initialized = false
  const ui = await run(t, undefined, {
    client,
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const data = JSON.parse(options.body)
      if (url === '/api/duty') {
        if (fixture && !initialized) {
          duty.request({
            client,
            company: data.company,
            action: 'limit',
            target: '',
            calls: 12,
            usd: null,
          })
          initialized = true
        }
        return Response.json(duty.request(data))
      }
      assert.equal(url, '/api/harness')
      calls.push(data)
      if (fixture && data.op === 'memoryIndex')
        return Response.json({
          items: data.members.map((m) => ({ ...m, revision: '0'.repeat(32), titles: [] })),
        })
      if (fixture && ['read', 'submit'].includes(data.op)) {
        if (data.op === 'submit' && data.experience) {
          // The desk follows the new order id. A response containing only
          // earlier tasks must never display an unrelated delivery.
          board.tasks.push({
            ...board.tasks.find((t) => t.owner === data.owner),
            id: data.id,
            root: data.id,
            team: data.employees.map((e) => e.id),
            experienceOwners: data.experience.map((g) => g.owner),
          })
        }
        return Response.json(board)
      }
      if (fixture && ['experience', 'remember', 'forget'].includes(data.op))
        return Response.json(await fixture(data, options.signal))
      return Response.json(await harness.request(data))
    },
  })
  const people = ui.company().staff.slice(0, 2)
  if (fixture) {
    board.sessions = people.map(({ id }, i) => ({
      owner: id,
      id: 'session' + i,
      turns: 1,
      created: 1,
      updated: 1,
    }))
    board.tasks = people.map(({ id }, i) => ({
      owner: id,
      id: 'job' + i,
      root: 'job' + i,
      session: board.sessions[i].id,
      goal: '核对版本',
      engine: 'model',
      phase: 'done',
      team: [id],
      created: 1,
      updated: 1,
      result: '已核对',
      limit: 12,
      attempts: 2,
      usage: { input: 0, output: 0, unknown: 0 },
      history: [
        {
          type: 'error',
          call: 'failed',
          name: 'propose_experience',
          at: 1,
          text: '未通过',
          args: { text: '错误提议' },
        },
        {
          type: 'tool',
          call: 'propose',
          name: 'propose_experience',
          at: 2,
          text: '待确认',
          args: { text: method },
        },
        { type: 'tool', name: 'recall_experience', at: 3, text: '已查阅' },
      ],
    }))
  }
  await ui.click('经营工作台', 'nav button')
  await ui.click('自主派工', '.ws-menu button')
  const field = (name) => ui.d.querySelector('.hr-panel [aria-label="' + name + '"]')
  const press = (name) => ui.click(name, '.hr-panel button')
  const toggle = async (name) => {
    field(name).click()
    await wait()
  }
  const set = async (name, value) => {
    const el = field(name)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(
      new ui.w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
    )
    await wait()
  }
  await until(() => field('授权本工作单'))
  return {
    ui,
    press,
    field,
    toggle,
    set,
    people,
    commands: (op) => calls.filter((d) => d.op === op),
    harness,
  }
}

test('M75 本地演练从本人子单归纳经验，偏好仅生成草稿，遗忘需再次确认', async (t) => {
  const { ui, press, field, toggle, set, commands, harness } = await desk(t)
  const order = await historicalOrder(harness, client, ui.company())
  await press('进入员工后台')
  await press('刷新进度')
  await until(() => ui.d.querySelector('.hr-result'))
  assert.equal(commands('submit').length, 0)
  assert.equal(order.experience, undefined)
  await press('进入员工会话')
  ui.all('.hr-people button')[1].click()
  await wait()
  assert.equal(commands('experience').length, 0)
  await press('查看个人经验')
  await until(() => field('经验来源'))
  const source = field('经验来源').options[1].value
  assert.match(source, /^msg_/)
  await set('经验来源', source)
  await set('经验内容', method)
  assert.ok(ui.btn('保存经验').disabled)
  await toggle('确认经验内容')
  await press('保存经验')
  await until(() => field('个人工作经验').textContent.includes('复制到偏好草稿'))
  const [saved] = commands('remember')
  assert.equal(saved.owner, order.employees[1].id)
  assert.equal(saved.kind, 'manual')
  assert.equal(saved.source, source)
  assert.equal(saved.approved, true)
  assert.ok(!field('经验来源'))
  assert.ok(!JSON.stringify(ui.company()).includes(method))
  await set('长期工作偏好', '已有草稿')
  assert.ok(ui.btn('复制到偏好草稿').disabled)
  await press('放弃偏好修改')
  await press('复制到偏好草稿')
  assert.equal(field('长期工作偏好').value, method)
  assert.equal(commands('preference').length, 0)
  await press('遗忘经验')
  assert.match(field('个人工作经验').textContent, /停止.*工作单.*不会撤回/)
  await press('取消遗忘')
  assert.equal(commands('forget').length, 0)
  await press('遗忘经验')
  await press('确认遗忘')
  await until(() => field('个人工作经验').textContent.includes('暂无已确认经验'))
  assert.equal(commands('forget')[0].approved, true)
  assert.equal(field('长期工作偏好').value, method)
  assert.ok(!field('经验来源'))
})

const entry = ({ owner, session }, text = method) => ({
  owner,
  session,
  text,
  source: 'job' + session.at(-1),
  id: 'entry' + session.at(-1),
  created: 1,
  kind: 'proposal',
})

test('M75 切换员工取消旧请求，拒绝串会话数据，只有原样采纳成功工具提议才记录 proposal', async (t) => {
  let late, signal
  const { ui, press, field, set, toggle, commands } = await desk(t, (data, ctrl) => {
    if (data.op === 'remember') return { entries: [{ ...entry(data, data.text), kind: data.kind }] }
    if (!late)
      return new Promise((resolve) => {
        signal = ctrl
        late = () => resolve({ entries: [entry(data, '迟到的甲员工记录')] })
      })
    if (commands('experience').length === 2)
      return { entries: [{ ...entry(data, '错误的会话记录'), session: 'other' }] }
    return { entries: [] }
  })
  await press('进入员工会话')
  await press('查看个人经验')
  ui.all('.hr-people button')[1].click()
  await wait()
  assert.ok(signal.aborted)
  await press('查看个人经验')
  await until(() => field('个人工作经验').textContent.includes('不匹配'))
  late()
  await wait()
  assert.doesNotMatch(field('个人工作经验').textContent, /迟到的甲员工记录|错误的会话记录/)
  for (const i of [1, 0]) {
    if (!i) {
      ui.all('.hr-people button')[0].click()
      await wait()
    }
    await press('查看个人经验')
    await until(() => field('经验来源'))
    await set('经验来源', 'job' + i)
    assert.doesNotMatch(field('个人工作经验').textContent, /错误提议/)
    await set('经验内容', method)
    assert.match(field('个人工作经验').textContent, /手动归纳/)
    await press('采用提议')
    assert.equal(field('经验内容').value, method)
    assert.match(field('个人工作经验').textContent, /采纳员工提议/)
    await toggle('确认经验内容')
    if (!i) {
      await set('经验内容', '核对前先记录每份资料的版本。')
      assert.ok(!field('确认经验内容').checked && ui.btn('保存经验').disabled)
      assert.match(field('个人工作经验').textContent, /手动归纳/)
      // Returning to the exact original by hand is still a manual edit.
      await set('经验内容', method)
      await toggle('确认经验内容')
    }
    await press('保存经验')
    await until(() => !field('经验来源'))
  }
  assert.deepEqual(
    commands('remember').map((d) => [d.session, d.source, d.kind]),
    [
      ['session1', 'job1', 'proposal'],
      ['session0', 'job0', 'manual'],
    ],
  )
})

test('M75 员工模型逐人按需选择，换人撤销确认，派工只发标识且记录可查', async (t) => {
  const { ui, press, field, set, toggle, commands, people } = await desk(t, (data) => ({
    entries: [
      entry(data),
      { ...entry(data), id: 'alt', source: 'other', text: '逐行校对后汇总。' },
    ],
  }))
  const label = (i) => '给' + people[i].name + '授权工作经验'
  const select = async (i) => {
    await press('查看' + people[i].name + '的经验')
    await until(() => field(label(i)))
    assert.equal(field(label(i)).value, '')
    await set(label(i), 'entry' + i)
  }
  await set('工作目标', '对比版本')
  await toggle('允许' + people[1].name + '参与')
  await until(() => !field('授权本工作单').disabled)
  assert.equal(commands('experience').length, 0)
  await toggle('授权本工作单')
  await select(1)
  assert.equal(field('授权本工作单').checked, false)
  await toggle('授权本工作单')
  await toggle('允许' + people[1].name + '参与')
  assert.equal(field('授权本工作单').checked, false)
  await toggle('允许' + people[1].name + '参与')
  assert.ok(!field(label(1)))
  await select(0)
  await set(label(0), 'alt')
  await select(1)
  await toggle('授权本工作单')
  await press('授权并派工')
  await until(() => commands('submit').length === 1)
  const [order] = commands('submit')
  assert.deepEqual(order.experience, [
    { owner: people[0].id, session: 'session0', id: 'alt' },
    { owner: people[1].id, session: 'session1', id: 'entry1' },
  ])
  assert.ok(!JSON.stringify(order).includes(method))
  assert.ok(!JSON.stringify(order).includes('逐行校对后汇总。'))
  await until(() => ui.d.querySelector('.hr-events'))
  assert.equal(field('选择后台工作单').value, order.id)
  assert.ok(
    ui.d
      .querySelector('.hr-panel details')
      .textContent.includes('派工时获准查阅个人经验 · ' + people.map((p) => p.name).join('、')),
  )
  assert.match(ui.d.querySelector('.hr-events').textContent, /查阅个人经验 · recall_experience/)
  await press('进入自主派工')
  await set('工作目标', '独立核对其他稿件')
  await until(() => !field('授权本工作单').disabled)
  await toggle('授权本工作单')
  await press('授权并派工')
  await until(() => commands('submit').length === 2)
  assert.equal(commands('submit')[1].experience, undefined)
})

test('M75 仅本人当前会话且已交稿的来源，排除根单已停、未转交及其后代', async () => {
  const { completedSources } = await load('frontend/modules/employees/hooks/useExperience.ts')
  const root = {
    id: 'a',
    root: 'a',
    session: 's',
    owner: 'worker',
    phase: 'done',
    history: [
      { type: 'reply', call: 'one', peer: 'worker', outcome: 'withheld' },
      { type: 'reply', call: 'two', peer: 'worker', outcome: 'done' },
    ],
  }
  const hidden = {
    ...root,
    id: 'hidden',
    parent: 'a',
    history: [
      { type: 'received', call: 'one' },
      { type: 'reply', call: 'child', peer: 'worker', outcome: 'done' },
    ],
  }
  const child = { ...hidden, id: 'child', history: [{ type: 'received', call: 'two' }] }
  const sources = completedSources(
    [
      root,
      hidden,
      child,
      {
        ...child,
        id: 'grandchild',
        parent: 'hidden',
        history: [{ type: 'received', call: 'child' }],
      },
      { ...child, id: 'stopped', phase: 'stopped' },
      { ...child, id: 'old', session: 'old' },
      { ...root, id: 'ended', root: 'ended', phase: 'stopped' },
      { ...child, id: 'late', root: 'ended', parent: 'ended' },
      { ...root, id: 'other', root: 'other', owner: 'other' },
    ],
    { owner: 'worker', id: 's' },
  )
  assert.deepEqual(
    sources.map((t) => t.id),
    ['child', 'a'],
  )
})
