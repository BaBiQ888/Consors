import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { watchDigest } from '../backend/dist/modules/workforce/application/schedule.js'
import { load } from './load.mjs'

const [plan, model, m13, m29, duty, cloud, work] = await Promise.all(
  ['shared/domain/employees/scheduling.ts', 'shared/domain/office/model.ts', 'shared/domain/collaboration/teamwork.ts', 'shared/domain/platform/backgroundTeams.ts', 'frontend/modules/platform/application/duty.ts', 'frontend/modules/platform/application/cloud.ts', 'shared/domain/platform/work.ts'].map((name) => load(name)),
)
const now = +new Date(2026, 11, 18, 8, 0)
const day = 86400000
const client = 'a'.repeat(48)
const settings = config({ CONSORS_MODEL: 'test' })
const company = () => model.makeCompany('清水', true)
const example = (c) => ({
  focus: 'urgent',
  lead: c.staff[1].id,
  cross: false,
  selected: [],
  notes: { name: '虚构示例.md', text: work.sampleText, goal: '列出行动、要点和风险' },
})
const request = (db, c, cmd = {}) => db.request({ action: 'sync', client, company: c.id, ...cmd })
const ticketFor = (c, input = example(c)) => plan.authorize(c, input, plan.propose(c, input), true)
const submit = (ticket) => ({ action: 'team', operation: 'create', ticket })
function open(t, options = {}) {
  const db = openDuty({
    path: ':memory:',
    settings,
    transport: () => assert.fail('本机调度不得调用任何模型'),
    ...options,
  })
  t.after(() => db.close())
  return db
}
async function until(fn) {
  for (let i = 0; i < 250; i++) {
    const value = fn()
    if (value) return value
    await wait(15)
  }
  assert.fail('没有收到预期状态')
}

test('M35 · 按目标和期限自动调整排序，区分相对时间与未确定期限，核账优先', () => {
  const c = company()
  assert.equal(plan.deadline('明早 9 点', now), now + day + 3600000 + 59999)
  assert.equal(plan.deadline('2026-12-19T09:00', now), now + day + 3600000 + 59999)
  assert.equal(plan.deadline('2026-02-30', now), undefined)
  assert.equal(plan.deadline('周五前', now), undefined)
  c.tasks = [
    { id: 'a', title: '交付', state: 'review', owner: c.staff[0].id, work: { body: '不要泄露' } },
    { id: 'b', title: '需补引语', state: 'blocked' },
    { id: 'c', title: '已结单', state: 'done' },
    { id: 'm35generated', title: '调度成果', state: 'review', work: { plan: {} } },
  ]
  assert.equal(plan.scan(c, 'review', now)[0].target, 'a')
  assert.equal(plan.scan(c, 'urgent', now)[0].target, 'b')
  c.projects = [
    { id: 'p', title: '新刊', stage: 'writing', due: '明早 9 点', created: now - 2 * day },
    { id: 'other', title: '结束', stage: 'archived', due: '明早 9 点', created: now - 2 * day },
  ]
  c.duty = {
    ledger: {
      jobs: [
        { id: 'uncertain1', status: 'uncertain' },
        { id: 'uncertain2', status: 'uncertain', actual: 0 },
      ],
    },
  }
  c.m16 = {
    meetings: [
      {
        id: 'm',
        title: '排期',
        issues: [
          { title: '初稿', resolution: { at: now, task: 'a', due: '今天 9 点' } },
          { title: '签约' },
        ],
      },
    ],
  }
  const rows = plan.scan(c, 'due', now)
  assert.deepEqual(
    rows.map((s) => s.target),
    ['uncertain1', 'p', 'a', 'b', 'm-1'],
  )
  assert.match(rows[1].reason, /逾期/)
  assert.match(rows[2].reason, /24 小时内/)
  assert.doesNotMatch(JSON.stringify(rows), /不要泄露|已结单|调度成果/)
})

test('M35 · 已选事项最小化，审批前资料、公司、权限、状态变化均不能派工', () => {
  const c = company()
  const a = model.addTask(c, c.staff[0].id, '核对界面', now)
  c.tasks[0].state = 'review'
  c.tasks[0].work = { body: '内部原文' }
  const b = model.addTask(c, c.staff[3].id, '另一份保密计划', now)
  c.tasks[0].state = 'review'
  const input = { ...example(c), notes: undefined, selected: ['task-' + a] }
  const shown = plan.propose(c, input)
  assert.equal(shown.order.authorized, false)
  assert.doesNotMatch(JSON.stringify(shown), /内部原文|保密计划/)
  assert.throws(() => plan.authorize(c, input, shown, false), /授权/)
  assert.throws(() => plan.authorize(company(), input, shown, true), /公司/)
  assert.throws(() => plan.authorize(c, { ...input, selected: ['task-' + b] }, shown, true), /变化/)
  c.staff[2].agent = { model: null, system: '', tools: [] }
  assert.throws(() => plan.authorize(c, input, shown, true), /员工/)
  delete c.staff[2].agent
  c.tasks[1].state = 'done'
  assert.throws(() => plan.authorize(c, input, shown, true), /仍待/)
  assert.equal(c.m35, undefined)
  const notes = { name: 'a', text: '这里是只有正文的介绍。', goal: '提炼风险' }
  const source = { ...notes, text: '\n这里仍有风险。' }
  assert.equal(plan.propose(c, { ...input, notes: source }).order.source.text, source.text)
  assert.throws(() => plan.propose(c, { ...input, notes }), /缺少/)
})

test('M35 · 本地团队分工，关闭通讯后按原编号重试，归档与同步不继承调度权', async (t) => {
  const db = open(t)
  const c = company()
  const order = ticketFor(c)
  assert.equal(order.order.engine, 'extract')
  assert.equal(order.order.allowSkills, false)
  assert.equal(plan.validM35(c.m35, c), true)
  assert.equal(plan.validM35({ ...c.m35, token: 'x' }, c), false)
  assert.equal(plan.validM35({ receipts: [{ ...c.m35.receipts[0], grant: true }] }, c), false)
  assert.doesNotMatch(JSON.stringify(c.m35), /引语|虚构|authorized/)
  request(db, c, submit(order))
  const again = ticketFor(c)
  assert.deepEqual(again, order)
  const first = request(db, c, submit(again))
  assert.equal(first.teams.length, 1)
  assert.equal(request(db, c, { client: 'b'.repeat(48) }).teams, undefined)
  const result = await until(() => request(db, c).teamDeliveries)
  assert.equal(result.length, 1)
  assert.equal(result[0].run.calls, 0)
  assert.equal(result[0].run.status, 'review')
  const sync = request(db, c)
  duty.reconcile(c, sync, [])
  duty.reconcile(c, sync, [])
  assert.equal(c.tasks.length, 1)
  assert.match(c.tasks[0].work.body, /第 4 行/)
  assert.equal(c.tasks[0].work.plan.parts.length, 3)
  model.transition(c, c.tasks[0], 'accept', Date.now())
  assert.throws(() => ticketFor(c), /原单/)
  assert.equal(plan.scan(c, 'urgent').length, 0)
  const backup = model.backup(c)
  assert.equal(JSON.parse(backup).company.m35, undefined)
  assert.equal(JSON.parse(cloud.prepareSnapshot(c).raw).company.m35, undefined)
  assert.equal(model.restore(backup, []).tasks[0].state, 'done')
  const ack = [order.id]
  request(db, c, { ack })
  assert.equal(request(db, c, submit(again)).teamDeliveries, undefined)
})

test('M35 · 可停止未完成协作，重新确认后才产生下一轮，单文件模式离线交付', async (t) => {
  const db = open(t),
    c = company(),
    ticket = ticketFor(c)
  request(db, c, submit(ticket))
  const stopped = request(db, c, { action: 'team', id: ticket.id, operation: 'stop' })
  duty.reconcile(c, stopped, [])
  assert.equal(c.m13.runs[0].status, 'stopped')
  assert.equal(c.tasks.length, 0)
  const other = ticketFor(c)
  assert.notEqual(other.id, ticket.id)
  const result = await m29.runTeam(
    other,
    Date.now(),
    new AbortController().signal,
    () => assert.fail(),
    () => {},
  )
  m13.saveRun(c, result)
  assert.equal(c.tasks[0].state, 'review')
  assert.equal(plan.stateOf(c, other.id).task.id, other.id)
})

test('M35 · 巡检只看本人的回执，不读材料，已补救或已核账的不再提醒', () => {
  const r = {
    owner: 'A',
    target: 'id',
    kind: 'private',
    updated: now,
    status: 'failed',
    message: '隐私内容',
  }
  const rows = [
    { ...r, id: 'new', status: 'done' },
    { ...r, id: 'old' },
    { ...r, id: 'other', target: '2', owner: 'B' },
    { ...r, id: 'cycle', target: '3', cycle: { id: 'x' } },
    { ...r, id: 'retry', target: '4', status: 'uncertain' },
    { ...r, id: 'paid', target: '5', status: 'uncertain', actual: 0 },
    { ...r, id: 'budget', target: '6', status: 'budget' },
  ]
  const d = watchDigest(rows, 'A', now)
  assert.equal(d.count, 2)
  assert.match(d.text, /retry.*先核账/)
  assert.doesNotMatch(d.text, /old|other|cycle|paid|隐私/)
  assert.equal(watchDigest(rows, 'C', now).count, 0)
})

test('M35 · 同一员工巡检只授权一次，无异常不出单，关页执行、重启去重、暂停与撤销', async (t) => {
  const c = company(),
    owner = c.staff[1].id
  const dir = await mkdtemp(join(tmpdir(), 'consors-watch-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let clock = Date.now() + 5000
  const opts = { clock: () => clock, path: join(dir, 'watch.sqlite') }
  const db = open(t, opts)
  const id = 'watchA'
  assert.throws(() => plan.watchOrder(c, owner, '08:30', id, false), /授权/)
  const grant = plan.watchOrder(c, owner, '08:30', id, true)
  assert.throws(
    () => request(db, c, { ...grant, input: { ...grant.input, text: 'forbidden' } }),
    /周期任务/,
  )
  assert.equal(request(db, c, grant).schedules.length, 1)
  assert.equal(request(db, c, grant).schedules.length, 1)
  assert.throws(() => request(db, c, { ...grant, id: 'again' }), /已有巡检/)
  clock = request(db, c).schedules[0].next
  db.tick()
  assert.equal(request(db, c).jobs.length, 0)
  function blocked(db, id) {
    request(db, c, { action: 'limit', calls: 0, usd: null, target: '' })
    const snapshot = request(db, c, {
      action: 'submit',
      ticket: {
        id,
        target: id,
        kind: 'private',
        engine: 'model',
        name: 'test',
        role: '主管',
        prompt: '试跑',
        source: { name: '原始材料', id: 'a', text: '绝对不能进入报告的材料' },
        scope: { company: c.id, owner, task: id, source: 'a' },
      },
    })
    assert.equal(snapshot.jobs.find((r) => r.id === id).status, 'budget')
  }
  blocked(db, 'b1')
  clock = request(db, c).schedules[0].next
  db.tick()
  const report = await until(() => request(db, c).jobs.find((r) => r.cycle && r.result))
  assert.match(report.result.output.body, /核对预算/)
  assert.doesNotMatch(report.result.output.body, /原始材料|不能进入报告/)
  db.close()
  clock += 4 * day
  const again = open(t, opts)
  const count = () => request(again, c).jobs.filter((r) => r.cycle).length
  assert.equal(count(), 1)
  blocked(again, 'b2')
  clock += day
  again.tick()
  await until(() => request(again, c).jobs.filter((r) => r.cycle && r.result).length === 2)
  const command = (operation) => request(again, c, { action: 'schedule', id, operation })
  command('pause')
  blocked(again, 'b3')
  clock += day
  again.tick()
  assert.equal(count(), 2)
  command('resume')
  assert.equal(command('revoke').schedules.length, 0)
  clock += day
  again.tick()
  assert.equal(count(), 2)
  assert.equal(request(again, c).totals.used, 0)
})

test('M35 · 面板录入资料需本次授权，交付只收一张，已验收正文可转交调研', async (t) => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
    import {createRoot} from 'react-dom/client'
    import M35 from './frontend/modules/employees/views/SchedulingPanel'
    import {makeCompany, transition} from './shared/domain/office/model'
    let c=makeCompany('本地工作室',true)
    const root=createRoot(document.querySelector('main'))
    const render=()=>root.render(<M35 c={c} notify={()=>{}} canWrite={()=>window.writable}
      mutate={fn=>{const next=structuredClone(c);fn(next);c=next;render();return true}}
      openTask={id=>{transition(c,c.tasks.find(t=>t.id===id),'accept',Date.now());render()}}
      share={(...args)=>window.shared=args} />)
    window.writable=true
    window.read=()=>c
    render()`,
    },
    jsx: 'automatic',
    bundle: true,
    write: false,
    format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const errors = [],
    dom = new JSDOM('<main></main>', {
      url: 'https://example.invalid/',
      runScripts: 'outside-only',
      virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
    })
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, { TextEncoder, TextDecoder, AbortController, AbortSignal, structuredClone })
  w.eval(outputFiles[0].text)
  const button = (name) =>
    [...d.querySelectorAll('button')].find((n) => n.textContent.trim() === name)
  const click = async (name) =>
    (await until(() => button(name) && !button(name).disabled && button(name))).click()
  await click('指定资料')
  assert.equal(button('载入首发示例'), undefined)
  async function fill(label, value) {
    const el = await until(() => d.querySelector('[aria-label="' + label + '"]'))
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait(12)
  }
  await fill('本单目标', '整理首发文章要点、行动清单和风险')
  await fill('授权正文', work.sampleText)
  await until(() => button('按计划派工'))
  assert.ok(button('按计划派工').disabled)
  const grant = () =>
    [...d.querySelectorAll('input[type=checkbox]')]
      .find((n) => n.parentNode.textContent.includes('仅授权'))
      .click()
  grant()
  w.writable = false
  await click('按计划派工')
  await until(() => d.querySelector('[role=alert]'))
  assert.equal(w.read().m35, undefined)
  w.writable = true
  assert.ok(button('按计划派工').disabled)
  grant()
  await click('按计划派工')
  await until(() => button('打开验收'))
  assert.equal(w.read().tasks.length, 1)
  assert.equal(button('转交调研交付'), undefined)
  await click('打开验收')
  await click('转交调研交付')
  assert.equal(w.shared[0], -1)
  assert.equal(w.shared[2], w.read().tasks[0].work.body)
  await click('指定资料')
  await click('已有同一份计划，查看原单')
  assert.equal(w.read().tasks.length, 1)
})

test('M35 · 派工和巡检都必须收到明确的布尔确认', () => {
  const c = company()
  const input = example(c)
  const preview = plan.propose(c, input)
  for (const malformed of ['false', 'true', 1, {}]) {
    assert.throws(() => plan.authorize(c, input, preview, malformed), /授权/)
    assert.throws(() => plan.watchOrder(c, input.lead, '08:30', 'watchA', malformed), /授权/)
  }
  assert.equal(c.m35, undefined)
})

test('M35 · 普通材料与自动巡检稿同名时仍要进入待办', () => {
  const c = company()
  const work = { sourceName: '本人异常巡检.md', name: '本地 Pi' }
  const task = { id: 'manual', owner: c.staff[1].id, title: '待审原稿', state: 'review', work }
  c.tasks = [
    task,
    { ...task, id: 'sc123', work: { ...work, name: '周期任务 · 本地 Pi' } },
  ]
  assert.deepEqual(plan.scan(c, 'review').map((r) => r.target), ['manual'])
})

test('M35 · 同一任务的新未核账回执取代旧失败，但不能抹去更早的未核费用', () => {
  const job = { owner: 'A', target: 'task', updated: now, kind: 'private' }
  const digest = watchDigest([
    { ...job, id: 'latest', status: 'uncertain' },
    { ...job, id: 'failed', status: 'failed' },
    { ...job, id: 'older', status: 'uncertain' },
  ], 'A', now)
  assert.equal(digest.count, 2)
  assert.match(digest.text, /latest/)
  assert.match(digest.text, /older/)
  assert.doesNotMatch(digest.text, /failed/)
})
