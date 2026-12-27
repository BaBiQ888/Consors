import { test } from 'node:test'
import { Group } from 'three'
import assert from 'node:assert/strict'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { runtimeCommands } from '../backend/dist/modules/runtime/commands.js'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { busyTask, readyForReview } from './office-work.mjs'

const app = 'frontend/modules/office/application/'
const { firstSave } = await load('shared/domain/office/model.ts')
const { addFloor, assignFloor } = await load('shared/domain/office/expansion.ts')
const { floorScene } = await load(app + 'floorScene.ts')
const { Patrol, patrolSpace } = await load(app + 'patrol.ts')
const { deskWork, deskReply } = await load(app + 'deskWork.ts')

function sample() {
  const save = firstSave(), c = save.companies[0]
  const task = busyTask(c.staff[0].id)
  readyForReview(task)
  task.work.body = '交付正文 <img src="bad"> 28 人'
  task.work.finished = 32
  c.tasks.push(task)
  return { c, save, task }
}

test('A22 巡视从空闲过道进入，沿墙滑动，门洞可过，长帧和停止均不会穿墙', () => {
  const { c } = sample()
  const space = patrolSpace(c), tour = new Patrol(space, c.layout)
  const before = structuredClone(c)
  assert.ok(tour.reset(c.items[0]))
  const p = tour.camera.position
  assert.ok(space.clear(p.x, p.z))
  assert.ok(!space.clear(7, -2))
  assert.ok(space.clear(7, 1.2))
  assert.ok(!space.clear(13, 1.2))
  assert.ok(!space.clear(-7.5, 0))
  assert.ok(!space.clear(c.items[0].x, c.items[0].z))
  assert.equal(tour.target([['owner', { x: -2.2, z: 0 }]]), 'owner')
  tour.press('w', true)
  for (let i = 0; i < 20; i++) {
    tour.step(2)
    assert.ok(space.clear(p.x, p.z))
  }
  tour.stop()
  const stopped = p.clone()
  tour.step(0.1)
  assert.deepEqual(p.toArray(), stopped.toArray())
  const pose = tour.pose()
  tour.look(Math.PI, 15)
  assert.ok(Math.abs(tour.camera.rotation.x) < Math.PI / 2)
  assert.ok(tour.resume(pose))
  assert.deepEqual(tour.pose(), pose)
  assert.equal(tour.resume({ ...pose, x: 900 }), false)
  tour.resize(600, 300)
  assert.equal(tour.camera.aspect, 2)
  assert.deepEqual(c, before)
  c.items = []
  c.layout = { walls: [{ x: -3, z: 1, id: 'wall', length: 6, axis: 'x', style: 'oak', door: true }],
    expanded: false, areas: [] }
  const corridor = patrolSpace(c)
  assert.ok(corridor.clear(0, 1))
  assert.ok(!corridor.clear(2, 1))
  const walk = new Patrol(corridor, c.layout)
  walk.camera.position.set(2, 2, 2)
  walk.press('w', true)
  walk.press('d', true)
  walk.step(20)
  assert.ok(walk.camera.position.z > 1.75 && walk.camera.position.x > 2)
  walk.press('d', false)
  for (let i = 0; i < 6; i++) walk.step(0.1)
  assert.ok(walk.camera.position.z > 1.2)
  walk.camera.position.set(0, 2, 2)
  for (let i = 0; i < 6; i++) walk.step(0.1)
  assert.ok(walk.camera.position.z < 0.3)
})

test('A22 旋转工位、扩建边界和楼上工位按各自楼层碰撞', () => {
  const { c } = sample()
  c.layout = { walls: [], areas: [], expanded: true, strips: { east: 1 } }
  c.items[0].rotation = 1
  const floor = patrolSpace(c)
  assert.ok(floor.clear(0, 9))
  assert.ok(floor.clear(13, 1.2))
  assert.ok(!floor.clear(14, 7))
  assert.ok(!floor.clear(-2, 0.7))
  addFloor(c)
  assignFloor(c, c.staff[0].id, 2)
  const view = floorScene(c, 2), annex = c.m21.floors[0]
  const area = patrolSpace(view, annex)
  assert.ok(!area.clear(11, 1.2))
  const tour = new Patrol(area, view.layout, true)
  assert.ok(tour.reset(view.items[0]))
  assert.ok(area.clear(tour.camera.position.x, tour.camera.position.z))
})

test('A02 工位按本人区分在办和交付，保留版本与封面，忽略历史空单及原始资料', () => {
  const { c, task } = sample()
  const [a,b,d] = c.staff
  task.work.prompt = '绝不显示的输入'
  task.fileVersions = [{ body: task.work.body, at: 32 }, { body: '新版', at: 55, approved: false }]
  task.state = 'done'
  const active = busyTask(a.id, 'next')
  active.work.body = '未交稿的草稿'
  c.tasks.push(active, { owner: b.id, title: '旧任务' })
  c.projects = [{
    id: 'p', title: '展览', stage: 'review', created: 40, decision: { route: 'story' },
    tasks: { editor: { owner: b.id, output: '# 预告' }, designer: { owner: d.id, output: '预告' } },
  }]
  const rows = deskWork(c, [])
  assert.equal(rows.get(a.id).active.step, '授权检查')
  assert.equal(rows.get(a.id).result.step, 'V2 · 新版待审')
  assert.equal(rows.get(a.id).result.body, '新版')
  assert.equal(rows.get(b.id).result.body, '# 预告')
  assert.equal(rows.get(d.id).result.cover, 'story')
  assert.doesNotMatch(JSON.stringify([...rows]), /绝不显示|未交稿的草稿|旧任务/)
  const reply = { version: 1, revision: 'b'.repeat(64), items: [
    { root: 'order', owner: a.id, label: '自主派工', step: '已验收', updated: 60, excerpt: '本人最新交稿', source: '丢弃' },
  ] }
  const remote = deskReply(reply, [a.id])
  assert.ok(!('source' in remote.rows[0]))
  assert.equal(deskWork(c, remote.rows).get(a.id).result.body, '本人最新交稿')
  assert.throws(() => deskReply(reply, [b.id]))
  assert.throws(() => deskReply({ ...reply, items: [...reply.items, ...reply.items] }, [a.id]))
  assert.throws(() => deskReply({ ...reply, unchanged: true }, [a.id], reply.revision))
})

test('A02 工位贴图按交稿内容刷新，换人清除上一份内容，离座释放资源', async t => {
  const { DeskDisplays } = await load(app + 'deskDisplay.ts')
  const screens = new DeskDisplays()
  const desk = new Group(), monitor = new Group()
  monitor.name = 'display'
  desk.add(monitor)
  const lines = []
  const context = {
    fillRect() {}, beginPath() {}, arc() {}, fill() {},
    fillText: text => lines.push(text),
    measureText: text => ({ width: text.length * 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
  }
  const previous = globalThis.document
  globalThis.document = { createElement: () => ({ getContext: () => context }) }
  t.after(() => {
    screens.dispose()
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })
  const { c } = sample()
  const file = deskWork(c, []).get(c.staff[0].id)
  screens.update(desk, '甲', '编辑', file)
  const panel = monitor.getObjectByName('desk-screen')
  const texture = panel.material.map
  assert.match(lines.join(''), /交付正文/)
  lines.length = 0
  screens.update(desk, '甲', '编辑', structuredClone(file))
  assert.deepEqual(lines, [])
  file.result.body = '新版已提交'
  screens.update(desk, '甲', '编辑', file)
  assert.match(lines.join(''), /新版已提交/)
  lines.length = 0
  screens.update(desk, '乙', '设计', {})
  assert.match(lines.join(''), /乙暂无交稿/)
  assert.doesNotMatch(lines.join(''), /新版已提交/)
  assert.equal(monitor.children.length, 1)
  assert.equal(panel.material.map, texture)
  let disposed = 0
  texture.addEventListener('dispose', () => disposed++)
  panel.material.addEventListener('dispose', () => disposed++)
  screens.remove(desk)
  assert.equal(monitor.children.length, 0)
  assert.equal(disposed, 2)
})

test('A02 无 WebGL 时保留俯视和员工电脑，纯文本阅读、换人、打开原文件、Esc 均不派工', async t => {
  const { save, task } = sample()
  const ui = await run(t, save)
  const get = () => ui.d.querySelector('.desk-reader')
  assert.equal(ui.d.querySelector('.walk-in'), null)
  await ui.click('查看员工电脑')
  assert.equal(get().querySelector('pre').textContent, task.work.body)
  assert.equal(get().querySelector('img'), null)
  await ui.click('下一位员工')
  assert.match(get().textContent, /暂无可预览/)
  assert.doesNotMatch(get().textContent, /28 人/)
  ui.w.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape' }))
  await wait()
  assert.equal(get(), null)
  await ui.click('查看员工电脑')
  await ui.click('打开交付文件')
  assert.equal(get(), null)
  assert.ok(ui.d.querySelector('dialog[aria-label="交付文件"]'))
  assert.deepEqual(ui.company().tasks, [task])
})

test('A02、A101 工位只在查看时拉取后台节选，错误清空、重试恢复、关闭取消迟到响应', async t => {
  const { c, save } = sample()
  const settings = config({}, true)
  const duty = openDuty({ path: ':memory:', settings, transport: assert.fail })
  t.after(() => duty.close())
  const calls = []
  let mode = 'success'
  const delayed = Promise.withResolvers()
  const { agentRuntime } = runtimeCommands(duty, {
    async request(command, signal) {
      if (command.op === 'workStatus')
        return { version: 1, revision: 'a'.repeat(64), items: [], more: false, nextCursor: null }
      if (command.op === 'sessions') return { sessions: [] }
      calls.push({ command, signal })
      if (mode === 'failed') return { version: 1, revision: 'invalid' }
      if (mode === 'wait') await delayed.promise
      return { version: 1, revision: 'b'.repeat(64), items: [{
        owner: c.staff[0].id, root: 'new', updated: 100, step: '待验收',
        label: '自主派工', excerpt: '后台新交稿',
      }] }
    },
  })
  const ui = await run(t, save, {
    client: 'a'.repeat(48), html: gatewayPage(html, settings, true, false, true),
    async fetch(_, opts) {
      return Response.json(await agentRuntime(JSON.parse(opts.body), opts.signal))
    },
  })
  const text = () => ui.d.querySelector('.desk-reader')?.textContent
  assert.equal(calls.length, 0)
  await ui.click('查看员工电脑')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].command.op, 'deskScreens')
  assert.deepEqual(calls[0].command.owners, c.staff.map(p => p.id).sort())
  assert.match(text(), /后台新交稿/)
  await ui.click('下一位员工')
  assert.doesNotMatch(text(), /后台新交稿/)
  await ui.click('上一位员工')
  mode = 'failed'
  await ui.click('刷新工位')
  assert.match(text(), /仅显示本地记录/)
  assert.doesNotMatch(text(), /后台新交稿/)
  mode = 'success'
  await ui.click('刷新工位')
  assert.match(text(), /后台新交稿/)
  mode = 'wait'
  await ui.click('刷新工位')
  await ui.click('关闭电脑')
  assert.ok(calls.at(-1).signal.aborted)
  delayed.resolve()
  await wait()
  assert.equal(text(), undefined)
  assert.doesNotMatch(JSON.stringify(ui.state()), /后台新交稿/)
})
