import { test } from 'node:test'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3 } from 'three'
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
const { patrolHit, greeting } = await load(app + 'patrolAim.ts')
const { deskReport } = await load(app + 'deskReport.ts')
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
  assert.ok(Math.hypot(p.x - c.items[0].x, p.z - c.items[0].z) >= 2.5)
  const view = tour.pose()
  tour.frameSpeaker(new Vector3(-2, 1.8, -1), 0.1, true)
  assert.ok(tour.camera.zoom > 1)
  tour.frameSpeaker(undefined, 0.1, true)
  assert.equal(tour.camera.zoom, 1)
  assert.deepEqual(tour.pose(), view)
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
  assert.equal(get().querySelector('.desk-discuss'), null)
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
  assert.equal(calls[0].command.historyOwner, c.staff[0].id)
  assert.deepEqual(calls[0].command.owners, c.staff.map(p => p.id).sort())
  assert.match(text(), /后台新交稿/)
  await ui.click('下一位员工')
  assert.doesNotMatch(text(), /后台新交稿/)
  assert.equal(calls.at(-1).command.historyOwner, c.staff[1].id)
  assert.equal(calls.at(-1).command.ifRevision, undefined)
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

test('A22 准星和点击只选中可见的人或显示器，阻挡、距离与桌面不触发', () => {
  const scene = new Scene(), desk = new Group(), actor = new Group()
  const entities = new Map([[desk, {kind: 'item', id: 'desk'}], [actor, {kind: 'staff', id: 'e2'}]])
  const cube = () => new Mesh(new BoxGeometry(1, 1, 0.1), new MeshBasicMaterial())
  const display = cube(), person = cube(), wall = cube()
  scene.add(desk, actor, wall)
  display.name = 'display'
  desk.add(display)
  desk.position.z = -4
  actor.add(person)
  actor.position.z = -3
  wall.position.z = -2
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1))
  function hit() {
    scene.updateMatrixWorld(true)
    return patrolHit(ray, scene, entities, id => id === 'desk' ? 'e1' : undefined)
  }
  assert.equal(hit(), undefined)
  wall.visible = false
  assert.deepEqual(hit(), {owner:'e2',kind:'person'})
  actor.position.x = 2
  assert.deepEqual(hit(), {owner:'e1',kind:'screen'})
  display.name = 'worktop'
  assert.equal(hit(), undefined)
  display.name = 'display'
  desk.position.z = -6
  assert.equal(hit(), undefined)
  desk.position.x = 3
  assert.equal(hit(), undefined)
  for (const m of [display, person, wall]) { m.geometry.dispose(); m.material.dispose() }
})

test('A22 快走不穿人，交谈时椅子和头部协调转向，越过正后方时不反转', () => {
  const { c } = sample()
  const p = new Patrol(patrolSpace({...c, items: []}), undefined)
  p.camera.position.set(0, 2, 2)
  p.press('w', true)
  p.step(0.1)
  const walk = 2 - p.camera.position.z
  p.press('shift', true)
  p.step(0.1)
  assert.ok(2 - p.camera.position.z > 2 * walk)
  for (let i = 0; i < 6; i++) p.step(1, [{ x: 0, z: 0 }])
  assert.ok(p.camera.position.z >= 0.9)
  const glance = greeting(-2.1, false), talk = greeting(-2.1, true)
  assert.ok(Math.abs(talk.swivel) > Math.abs(glance.swivel))
  assert.ok(Math.abs(talk.neck + talk.swivel + 2.1) < 1e-6)
  assert.ok(greeting(3.13, true, -2.1).swivel < 0)
})

test('A02 交稿按真实格式识别，未勾选事项、表格值和代码保持原样，外链只作文字', () => {
  const view = body => deskReport({ body })
  const data = view('# 投票\n| 姓名 | 票数 |\n| --- | --- |\n| 甲 | 17 |\n| 乙 | 24 |')
  assert.equal(data.kind, '数据表')
  assert.equal(data.max, 24)
  assert.equal(data.series[0].label, '17')
  assert.equal(view('城市,人数\n北京,8\n上海,12').kind, '数据表')
  assert.equal(view('- [ ] 甲\n- [x] 乙').done, 1)
  assert.equal(view('~~~ts\nconst k = 42\nreturn k\n~~~\n后记').preview, 'const k = 42\nreturn k')
  assert.equal(view('~~~csv\n城市,人数\n北京,8\n上海,12\n~~~').series[1].label, '12')
  assert.equal(view('PASS 稿件\nFAIL 链接').kind, '测试记录')
  assert.equal(view('![图](https://example.invalid/image.png)').kind, '文稿')
  assert.equal(view('![图](data:image/svg+xml;base64,not-data)').kind, '文稿')
  assert.equal(view('![图](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=)').kind, '图片')
})

test('A02 同一员工翻阅交稿、还原格式和比较版本，切换员工清空选择', async t => {
  const { task, save } = sample()
  task.work.body = '| 场次 | 人数 |\n| --- | --- |\n| 上午 | 28 |'
  task.fileVersions = [
    {body: '原定 21 人', at: 32, parent: 0, author: 'owner', approved: false},
    {body: task.work.body, at: 46, parent: 1, author: 'ceo', approved: false},
  ]
  const ui = await run(t, save)
  await ui.click('查看员工电脑')
  const panel = () => ui.d.querySelector('.desk-reader')
  assert.equal(panel().querySelector('.desk-sheet td:last-child').textContent, '28')
  await ui.click('原文', '.desk-reader button')
  assert.equal(panel().querySelector('pre').textContent, task.work.body)
  await ui.click('对比 V1', '.desk-reader button')
  assert.match(panel().querySelector('[data-change="remove"]').textContent, /原定 21 人/)
  panel().dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'd', bubbles: true, isComposing: true }))
  await wait()
  assert.match(panel().querySelector('[data-change="remove"]').textContent, /原定 21 人/)
  panel().dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'd', bubbles: true }))
  await wait()
  assert.equal(panel().querySelector('pre').textContent, '原定 21 人')
  await ui.click('上一份成果')
  assert.ok(panel().querySelector('.desk-sheet'))
  await ui.click('下一份成果')
  assert.equal(panel().querySelector('pre').textContent, '原定 21 人')
  await ui.click('下一位员工')
  assert.doesNotMatch(panel().textContent, /原定 21 人|28/)
  await ui.click('上一位员工')
  assert.ok(panel().querySelector('.desk-sheet'))
  assert.deepEqual(ui.company().tasks, [task])
})

test('A22 第三人称用人物到目标的距离和视线复核，镜头绕过隔板也不能穿墙交互', () => {
  const scene = new Scene(), person = new Group()
  const cube = () => new Mesh(new BoxGeometry(0.6, 1, 0.2), new MeshBasicMaterial())
  const head = cube(), partition = cube()
  person.add(head)
  scene.add(person, partition)
  person.position.z = -4
  partition.position.set(0.6, 0, -2)
  scene.updateMatrixWorld(true)
  const entities = new Map([[person, { kind: 'staff', id: 'e1' }]])
  const ray = new Raycaster(new Vector3(0, 0, 3), new Vector3(0, 0, -1), 0, 10)
  const eyes = new Vector3(1.2, 0, 0)
  const aim = () => patrolHit(ray, scene, entities, () => undefined, eyes)
  assert.equal(aim(), undefined)
  partition.visible = false
  assert.deepEqual(aim(), { kind: 'person', owner: 'e1' })
  eyes.z = 1
  assert.equal(aim(), undefined)
  for (const piece of [head, partition]) { piece.geometry.dispose(); piece.material.dispose() }
})

test('A22 巡视者按实际位移迈步，顶墙、复位和减少动态效果时不空摆', async () => {
  const { PatrolGait } = await load(app + 'patrolPlayer.ts')
  const gait = new PatrolGait(), at = new Vector3(3, 2, 0)
  const step = () => gait.step(at, 0, 0.1, false)
  assert.equal(step(), 0)
  at.z -= 0.31
  assert.equal(step(), 0.31)
  assert.ok(gait.swing > 0.4)
  const stride = gait.pace
  at.x += 0.5
  step()
  assert.ok(gait.turn < -0.9 && gait.pace > stride)
  for (let i = 0; i < 12; i++) assert.equal(step(), 0)
  assert.ok(Math.abs(gait.swing) < 0.001)
  at.x = -9
  gait.reset()
  assert.equal(step(), 0)
  at.z = -2
  assert.equal(gait.step(at, 0, 0.1, true), 0)
  assert.equal(gait.pace, 0)
})

test('A22 肩后镜头只收放观察距离，窄处收至双手视角，移开后回到身后', async () => {
  const { ShoulderCamera } = await load(app + 'patrolPlayer.ts')
  const follow = new ShoulderCamera()
  const scene = new Scene()
  const wall = new Mesh(new BoxGeometry(8, 7, 0.1), new MeshBasicMaterial())
  scene.add(wall)
  const { c } = sample()
  const p = new Patrol(patrolSpace(c), c.layout)
  p.resize(1200, 800)
  p.camera.position.set(0, 2.28, 0)
  p.camera.updateMatrixWorld()
  const before = p.pose()
  function move(z) {
    wall.position.z = z
    return follow.follow(p.camera, scene, 0.1, false)
  }
  const far = move(6)
  assert.equal(far, follow.view)
  const distance = far.position.z
  assert.ok(distance > 2.9)
  assert.ok(move(1.9).position.z < 1.8)
  assert.equal(move(0.4), p.camera)
  const extending = move(6)
  assert.equal(extending, follow.view)
  assert.ok(extending.position.z < distance)
  p.resize(390, 844)
  assert.equal(move(6).aspect, 390 / 844)
  assert.deepEqual(p.pose(), before)
  wall.geometry.dispose()
  wall.material.dispose()
})

test('A22 双手前景使用独立深度，角色、视线、姿态和公司数据在切换与交流后可恢复', async t => {
  const { PatrolPlayer } = await load(app + 'patrolPlayer.ts')
  const { loadStudio } = await load(app + 'showroom/geometry.ts')
  const studio = loadStudio()
  t.after(() => studio.dispose())
  const { c } = sample()
  const original = structuredClone(c)
  const p = new Patrol(patrolSpace(c), c.layout)
  assert.ok(p.reset(c.items[0]))
  p.resize(1240, 760)
  const pose = p.pose()
  const player = new PatrolPlayer(studio)
  const advance = (third, reading = false, chatting = false) =>
    player.update(p.camera, studio.scene, third, reading, chatting, 2.4, 1 / 30, false, 'day')
  let overlay = 0, clear = 0, positioned = [], disposed = 0
  const renderer = {
    autoClear: true,
    clearDepth() { clear++ },
    render(scene, camera) {
      overlay++
      assert.equal(this.autoClear, false)
      assert.equal(camera.aspect, p.camera.aspect)
      const arms = scene.children.filter(item => item.isGroup)
      assert.equal(arms.length, 2)
      assert.ok(arms[0].position.x < 0 && arms[1].position.x > 0)
      assert.ok(arms.every(arm => arm.children.length > 10))
      positioned.push(arms[0].position.y)
      if (overlay === 1) arms[0].children[0].geometry.addEventListener('dispose', () => disposed++)
    },
  }
  assert.equal(advance(false), p.camera)
  player.overlay(renderer)
  assert.ok(renderer.autoClear)
  assert.equal(player.body.root.visible, false)
  assert.notEqual(advance(true), p.camera)
  const actor = player.body.root
  assert.equal(actor.visible, true)
  assert.deepEqual(actor.position.toArray(), [pose.x, 0, pose.z])
  player.overlay(renderer)
  assert.equal(advance(true, true, true), p.camera)
  player.overlay(renderer)
  assert.equal(actor.visible, false)
  assert.equal(overlay, 1)
  assert.notEqual(advance(true), p.camera)
  assert.equal(actor.visible, true)
  assert.deepEqual(p.pose(), pose)
  p.press('w', true)
  p.step(0.1)
  advance(false)
  player.overlay(renderer)
  assert.equal(clear, 2)
  assert.notEqual(positioned[0], positioned[1])
  player.dispose()
  assert.equal(disposed, 1)
  assert.equal(actor.parent, null)
  assert.deepEqual(c, original)
})
