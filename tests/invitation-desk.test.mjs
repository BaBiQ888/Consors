import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const { workTimeline } = await load('frontend/modules/employees/hooks/harnessClient.ts')
const { invitationThreads } = await load('frontend/modules/employees/hooks/invitations.ts')
const names = { a: '小林', b: '小蒋', c: '小陆', d: '小丁', e: '小禾' }
const team = Object.keys(names)
const job = (id, owner, history, parent, phase = 'waiting') => ({
  id,
  owner,
  parent,
  phase,
  history,
  team,
  root: 'main',
  engine: 'model',
  attempts: 2,
  limit: 24,
  created: 1,
  updated: 1,
  goal: '核对活动安排',
  result: '',
  usage: { input: 10, output: 5, unknown: 0 },
})
const entry = (version, type, part, peer, text) => ({
  type,
  part,
  peer,
  text,
  version,
  call: 'batch' + version,
  name: 'invite_work',
  at: 1,
})
const invite = (version, reason) => entry(version, 'invitation', undefined, undefined, reason)
const send = (version, part, peer) => ({
  ...entry(version, 'sent', part, peer, '核实' + part),
  expires: 120001,
})
const accept = (version, part, peer) => [
  { ...send(version, part, peer), type: 'received' },
  { ...entry(version, 'answer', part, peer, '我接手'), name: 'respond_invite', decision: 'accept' },
]
const reply = (version, part, peer, decision, text, outcome = 'help') => ({
  ...entry(version, 'reply', part, peer, text),
  decision,
  outcome,
})
const snapshot = (tasks) => invitationThreads(tasks, workTimeline(tasks))

async function desk(t, tasks) {
  const settings = config({}, true)
  const duty = openDuty({ settings, path: ':memory:', transport: assert.fail })
  t.after(() => duty.close())
  const commands = []
  const ui = await run(t, undefined, {
    client: 'c'.repeat(48),
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const data = JSON.parse(options.body)
      if (url === '/api/duty') return Response.json(duty.request(data))
      assert.equal(url, '/api/harness')
      commands.push(data.op)
      return Response.json({
        tasks,
        sessions: [],
        employees: team.map((id) => ({ id, name: names[id], role: '编辑' })),
      })
    },
  })
  await ui.click('经营工作台', 'nav button')
  await ui.click('员工后台', '.ws-menu button')
  for (let i = 0; i < 100 && !ui.d.querySelector('.hr-invites'); i++) await wait()
  assert.ok(ui.d.querySelector('.hr-invites'), '未看到协作邀请')
  return { ui, commands }
}

test('M82 邀请按发起任务、版本、调用、员工和分项关联，未接受不能计为完成', () => {
  const root = job('main', 'a', [
    invite(1, '确认两项'),
    send(1, '日期', 'b'),
    send(1, '场地', 'c'),
    reply(1, '场地', 'c', 'decline', '资料不完整'),
    reply(1, '日期', 'b', 'accept', '周三', 'done'),
    invite(2, '更换场地核对人'),
    send(2, '场地', 'd'),
    reply(1, '场地', 'c', 'accept', '过期', 'done'),
    { ...reply(2, '场地', 'd', 'accept', '错批', 'done'), call: 'batch1' },
    reply(2, '场地', 'b', 'accept', '错人', 'done'),
    reply(2, '日期', 'd', 'accept', '错项', 'done'),
    reply(2, '场地', 'd', undefined, '未接受', 'done'),
  ])
  const child = job('sub', 'd', accept(2, '场地', 'a'), 'main')
  const tasks = [child, root]
  const before = structuredClone(tasks)
  const [thread] = snapshot(tasks)
  assert.equal(thread.rounds.length, 2)
  assert.equal(thread.current.get('日期').reply.text, '周三')
  assert.equal(thread.current.get('场地').reply, undefined)
  assert.equal(thread.current.get('场地').received.accepted, true)
  assert.deepEqual(tasks, before)
  child.history[1].at = child.history[0].expires
  assert.equal(snapshot(tasks)[0].current.get('场地').received.accepted, false)
  root.history.push(reply(2, '场地', 'd', 'accept', '礼堂', 'done'))
  root.history.push(reply(2, '场地', 'd', 'counter', '重复回信'))
  assert.equal(snapshot(tasks)[0].current.get('场地').reply.text, '礼堂')
})

test('M82 上级分项改派后，该分支发出的邀请只作历史', () => {
  const root = job('main', 'a', [
    invite(1, '确认日期'),
    send(1, '日期', 'b'),
    reply(1, '日期', 'b', 'accept', '日期有冲突'),
    invite(2, '改派日期'),
    send(2, '日期', 'c'),
  ])
  const child = job(
    'sub',
    'b',
    [
      ...accept(1, '日期', 'a'),
      invite(1, '核对日历'),
      send(1, '日历', 'd'),
      reply(1, '日历', 'd', 'decline', '尚无日历'),
    ],
    'main',
    'help',
  )
  const [current, past] = snapshot([child, root])
  assert.equal(current.historical, false)
  assert.equal(past.historical, true)
  assert.equal(past.current.get('日历').reply.text, '尚无日历')
})

test('M82 员工后台与协作页显示改派历史和子任务邀请，接受后等待最终回信', async (t) => {
  const root = job('main', 'a', [
    invite(1, '并行核对'),
    send(1, '日期', 'b'),
    send(1, '名额', 'c'),
    send(1, '场地', 'd'),
    reply(1, '场地', 'd', 'decline', '没有图纸'),
    reply(1, '名额', 'c', 'counter', '建议查确认函'),
    reply(1, '日期', 'b', 'accept', '周三开放', 'done'),
    invite(2, '只改派未解决的事项'),
    send(2, '名额', 'e'),
    send(2, '场地', 'c'),
    reply(2, '场地', 'c', 'expired', '协作邀请已超时。'),
  ])
  const nested = job(
    'sub',
    'e',
    [...accept(2, '名额', 'a'), invite(1, '请协助查证'), send(1, '确认函', 'b')],
    'main',
  )
  const { ui, commands } = await desk(t, [root, nested])
  const verify = () => {
    const [main, other] = ui.all('.hr-invites')
    assert.doesNotMatch(ui.d.querySelector('.hr-events').textContent, /已拒绝 · 需要帮助|邀请已超时 · 需要帮助/)
    assert.match(main.querySelector('h3').textContent, /小林发起/)
    assert.match(main.textContent, /第 2 版 · 只改派/)
    const bar = main.querySelector('progress')
    assert.equal(bar.value, 1)
    assert.equal(bar.max, 3)
    const [date, seats, venue] = main.querySelectorAll('article')
    assert.match(date.textContent, /已完成分项[\s\S]*沿用第 1 版[\s\S]*周三开放/)
    assert.match(seats.textContent, /小禾[\s\S]*已接受[\s\S]*小陆[\s\S]*改派/)
    assert.doesNotMatch(seats.textContent, /建议查确认函/)
    assert.match(venue.textContent, /邀请已超时/)
    assert.match(other.querySelector('h3').textContent, /小禾发起[\s\S]*名额/)
    assert.match(other.textContent, /确认函[\s\S]*等待回应[\s\S]*回应截止/)
    assert.equal(other.querySelector('progress').value, 0)
    const past = main.querySelector('details')
    const toggle = past.querySelector('summary')
    toggle.focus()
    assert.equal(ui.d.activeElement, toggle)
    toggle.click()
    assert.equal(past.open, true)
    assert.match(past.textContent, /提出其他方案[\s\S]*建议查确认函/)
    assert.match(past.textContent, /已拒绝[\s\S]*没有图纸/)
    assert.equal(date.querySelector('pre').tabIndex, 0)
    toggle.click()
  }
  verify()
  await ui.click('查看同事协作', '.hr-panel button')
  verify()
  assert.ok(commands.every((op) => op === 'read'))
})

test('M82 权限变化后不显示回执正文、子单答复和下游的邀请', async (t) => {
  const root = job(
    'main',
    'a',
    [
      invite(1, '确认地点'),
      send(1, '地点', 'c'),
      { ...reply(1, '地点', 'c', undefined, '受限回执', 'withheld'), args: { text: '受限参数' } },
    ],
    undefined,
    'help',
  )
  const child = job(
    'sub',
    'c',
    [
      ...accept(1, '地点', 'a'),
      invite(1, '受限建议'),
      send(1, '受限问题', 'b'),
      { type: 'finish', text: '受限交稿', at: 1 },
    ],
    'main',
    'done',
  )
  const grandchild = job('nested', 'b', accept(1, '受限问题', 'c'), 'sub')
  const group = [root, child, grandchild]
  assert.equal(snapshot(group).length, 1)
  assert.doesNotMatch(JSON.stringify(workTimeline(group)), /受限/)
  const { ui } = await desk(t, group)
  const verify = () => {
    assert.equal(ui.all('.hr-invites').length, 1)
    assert.match(ui.d.querySelector('.hr-invites').textContent, /权限变化，未转交/)
    assert.doesNotMatch(ui.d.querySelector('.hr-panel').textContent, /受限/)
  }
  verify()
  await ui.click('查看同事协作', '.hr-panel button')
  verify()
})
