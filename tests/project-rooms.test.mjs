import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { call } from './work-order-fixture.mjs'

const { firstSave, backup, restore } = await load('shared/domain/office/model.ts')
const { validM21, addFloor } = await load('shared/domain/office/expansion.ts')
const { depart } = await load('shared/domain/office/talent.ts')
const { startGoalProject } = await load('shared/domain/collaboration/project.ts')
const { designRoom, joinRoom, leaveRoom, projectRooms, bindProject, postRoom, deleteRoom, clearDiscussion } =
  await load('shared/domain/office/projectRooms.ts')
const { discuss, discussionSource } = await load('frontend/modules/office/application/roomDiscussion.ts')
const design = { name: '产品设计', layout: 'circle', color: 'mint', board: false, plants: true }
const first = 'firstroom'

test('M21 会议室与办公楼层并存，旧存档只读预览，跨组、离岗、恢复和非法成员检查', () => {
  const c = firstSave().companies[0]
  const original = structuredClone(c)
  assert.equal(projectRooms(c)[0].id, first)
  assert.deepEqual(c, original)
  addFloor(c)
  const [a, b] = c.staff
  const id = designRoom(c, '', design)
  assert.throws(() => designRoom(c, first, design), /同名/)
  assert.throws(() => joinRoom(c, id, 'unknown'), /本公司/)
  joinRoom(c, id, a.id)
  joinRoom(c, first, a.id)
  assert.throws(() => joinRoom(c, first, a.id), /已经/)
  const room = projectRooms(c)[1]
  postRoom(c, id, room.revision, a.id, '初稿已讨论')
  joinRoom(c, id, b.id)
  assert.doesNotMatch(discussionSource(c, room), /初稿/)
  assert.equal(c.m21.floors.length, 1)
  assert.deepEqual(restore(backup(c), []).m21, c.m21)
  for (const patch of [{ id: first }, { members: [a.id, a.id] }, { layout: 'constructor' },
    { sharedFrom: 4 }, { project: 'missing' }, { posts: [{ ...room.posts[0], by: 'unknown' }] }]) {
    const bad = structuredClone(c.m21)
    Object.assign(bad.projectRooms[1], patch)
    assert.equal(validM21(bad, c), false)
  }
  depart(c, a.id, 'suspend', '')
  assert.deepEqual(projectRooms(c).map(r => r.members), [[], [b.id]])
  assert.deepEqual(restore(backup(c), []).m21, c.m21)
  assert.throws(() => clearDiscussion(c, id, room.revision - 1), /有新消息/)
  clearDiscussion(c, id, room.revision)
  assert.equal(room.posts.length, 0)
})

test('M21 项目只绑定一个房间，恢复、解绑和删除房间不删除项目，满座仍可退组', () => {
  const c = firstSave().companies[0]
  const [a] = c.staff
  const id = designRoom(c, '', design)
  const p = startGoalProject(c, { title: '设计', goal: '完善设计', owner: a.id, material: '' })
  assert.throws(() => bindProject(c, id, p), /负责人/)
  joinRoom(c, id, a.id)
  joinRoom(c, first, a.id)
  bindProject(c, id, p)
  assert.throws(() => bindProject(c, first, p), /已有会议室/)
  assert.equal(restore(backup(c), []).m21.projectRooms[1].project, p)
  bindProject(c, id, '')
  bindProject(c, first, p)
  const room = projectRooms(c)[0]
  assert.throws(() => deleteRoom(c, first, room.revision - 1), /已变化/)
  deleteRoom(c, first, room.revision)
  assert.equal(c.goalProjects[0].id, p)
  for (let i = 1; i <= 6; i++) c.staff.push({ ...a, id: 'extra' + i })
  for (let i = 1; i <= 5; i++) joinRoom(c, id, 'extra' + i)
  assert.throws(() => joinRoom(c, id, 'extra6'), /已满/)
  leaveRoom(c, id, a.id)
  joinRoom(c, id, 'extra6')
  assert.equal(projectRooms(c)[0].members.length, 6)
})

test('M16 全组与点名使用相同项目预算，只共享当期讨论，换人或取消后拒收迟到回复', async () => {
  let c = firstSave().companies[0]
  const [a, b] = c.staff
  joinRoom(c, first, a.id)
  postRoom(c, first, 1, '', '旧组记录')
  joinRoom(c, first, b.id)
  const p = startGoalProject(c, { title: '品牌', goal: '完善设计', owner: b.id, material: '另行授权资料' })
  bindProject(c, first, p)
  const ledger = { totals: { used: 0, held: 0 }, limits: { '': { calls: 8 }, [p]: { calls: 1 } }, jobs: [] }
  c.duty = { ledger }
  const room = () => projectRooms(c)[0]
  const sent = []
  let action = () => {}
  const ctl = new AbortController()
  const session = {
    read: () => c, canWrite: () => true,
    model: async (id, prompt, input, signal, kind, target) => {
      assert.equal(kind, 'reply')
      assert.equal(target, p)
      assert.equal(signal, ctl.signal)
      assert.match(input, /完善设计/)
      assert.doesNotMatch(input, /旧组记录|另行授权资料/)
      sent.push({ id, input })
      action()
      return '来自' + id
    },
  }
  const write = fn => { const copy = structuredClone(c); fn(copy); c = copy; return true }
  const send = audience => discuss(c, room(), '请评价色彩', audience, session, write, ctl.signal,
    () => {}, () => {}, (_, r) => r.members.map(id => ({ id, name: id })))
  await assert.rejects(send('all'), /额度不足/)
  assert.equal(room().posts.length, 1)
  ledger.limits[p].calls = 6
  await send('all')
  assert.deepEqual(sent.map(s => s.id), [a.id, b.id])
  assert.ok(sent[1].input.includes('来自' + a.id))
  await send(b.id)
  assert.equal(sent.length, 3)
  assert.equal(sent[2].id, b.id)
  action = () => write(team => leaveRoom(team, first, b.id))
  await assert.rejects(send('all'), /已变化/)
  assert.equal(sent.length, 4)
  assert.equal(room().posts.at(-1).by, '')
  action = () => ctl.abort()
  await assert.rejects(send(a.id), { name: 'AbortError' })
  assert.equal(room().posts.at(-1).by, '')
})

function pointer(ui, pin, name, x = 20, y = 60) {
  const e = new ui.w.MouseEvent(name, { bubbles: true, clientX: x, clientY: y, button: 0 })
  Object.defineProperties(e, { pointerId: { value: 7 }, pointerType: { value: 'touch' } })
  pin.dispatchEvent(e)
}

test('M1 大厅长按名牌进组，不变工位、不发消息，轻点仍在本人头上单聊', async t => {
  const save = firstSave()
  const c = save.companies[0]
  const a = c.staff[0]
  const ui = await run(t, save)
  const pin = ui.d.querySelector('.pin[data-office-owner="' + a.id + '"]')
  pointer(ui, pin, 'pointerdown')
  await delay(430)
  const drop = ui.d.querySelector('[data-room-drop]')
  assert.ok(drop)
  ui.d.elementFromPoint = () => drop
  pointer(ui, pin, 'pointermove', 130, 160)
  assert.ok(drop.hasAttribute('data-receiving'))
  pointer(ui, pin, 'pointerup', 130, 160)
  await wait()
  assert.equal(ui.d.querySelector('[data-room-drop]'), null)
  const room = projectRooms(ui.company())[0]
  assert.deepEqual(room.members, [a.id])
  assert.deepEqual(room.posts, [])
  assert.deepEqual(ui.company().tasks, c.tasks)
  assert.equal(ui.w.sessionStorage.getItem('consors:seats:v1:' + c.id), null)
  assert.equal(ui.d.querySelector('.employee-panel'), null)
  await ui.click('进入会议室层')
  await ui.click('大厅', '.meeting-tools button')
  ui.render(600)
  pin.click()
  await wait()
  assert.ok(ui.d.querySelector('.employee-panel'))
})

test('M21 实际页面添加、布置、拖人、点击邀请、留言、立项、改名与删除，房间间隔离', async t => {
  const save = firstSave()
  const ui = await run(t, save)
  const { d, btn, click, fill, company } = ui
  const [a, b] = company().staff
  await click('进入会议室层')
  await click('添加会议室')
  await fill('[aria-label="会议室名称"]', design.name)
  await click('围坐')
  await click('海蓝')
  d.querySelectorAll('.room-form input[type=checkbox]')[1].click()
  await wait()
  await click('创建会议室')
  const second = () => projectRooms(company())[1]
  assert.equal(second().color, 'sea')
  assert.equal(second().board, false)
  assert.equal(second().layout, 'circle')
  await click('返回会议室层')
  const target = btn('进入' + design.name)
  d.elementFromPoint = () => target.querySelector('canvas')
  const pin = btn('选择员工' + a.name)
  pointer(ui, pin, 'pointerdown')
  pointer(ui, pin, 'pointermove', 100, 120)
  await wait()
  assert.equal(target.dataset.receiving, 'true')
  pointer(ui, pin, 'pointerup', 100, 120)
  await wait()
  await click('选择员工' + b.name)
  target.click()
  await wait()
  assert.deepEqual(second().members, [a.id, b.id])
  await click('进入' + design.name)
  await fill('[aria-label="会议室消息"]', '本周画草图')
  await click('发送', '.room-chat button')
  assert.equal(second().posts[0].text, '本周画草图')
  await click('项目', '.room-tabs button')
  await fill('.room-form textarea', '设计面向新人入职的界面')
  await click('创建项目')
  assert.equal(second().project, company().goalProjects[0].id)
  assert.match(d.querySelector('.room-work').textContent, /设计面向新人入职的界面/)
  await click('布置', '.room-tabs button')
  await fill('[aria-label="会议室名称"]', '产品体验')
  await click('保存布置')
  assert.match(d.querySelector('.room-thread').textContent, /本周画草图/)
  await click('返回会议室层')
  await click('进入第一会议室')
  assert.doesNotMatch(d.querySelector('.room-thread').textContent, /本周画草图/)
  await click('返回会议室层')
  await click('进入产品体验')
  await click('移出' + b.name)
  assert.deepEqual(second().members, [a.id])
  await click('布置', '.room-tabs button')
  await click('删除会议室')
  await click('确认删除')
  assert.equal(projectRooms(company()).length, 1)
  assert.equal(company().goalProjects.length, 1)
})

test('M107 本机协议下按成员排队回复，项目仅预选组员，派工仍需单独授权', async t => {
  const { config, createHandler } = await import('../backend/dist/http/gateway.js')
  const { openDuty } = await import('../backend/dist/modules/workforce/application/duty.js')
  const { openHarness } = await import('../backend/dist/modules/employees/runtime.js')
  const save = firstSave()
  const c = save.companies[0]
  const [a, b, other] = c.staff
  joinRoom(c, first, a.id)
  joinRoom(c, first, b.id)
  const id = startGoalProject(c, { title: '展览', goal: '一起办展', owner: a.id, material: '独立项目材料' })
  bindProject(c, first, id)
  const settings = config({ CONSORS_MODEL: 'room-fixture' })
  const calls = [], tickets = [], orders = []
  const duty = openDuty({ path: ':memory:', settings, transport: async (_, req) => {
    calls.push(JSON.parse(req.body).messages)
    return Response.json({ choices: [{ message: { content: '建议增加展板' + calls.length } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } })
  } })
  const harness = openHarness({ settings, path: ':memory:', duty, env: {},
    async transport(_, req) {
      const input = JSON.parse(JSON.parse(req.body).messages.at(-1).content)
      assert.doesNotMatch(JSON.stringify(input), /独立项目材料|建议增加展板/)
      return call('finish', { text: '推荐入口放置导览图。' })
    },
  })
  t.after(() => { harness.close(); duty.close() })
  const client = 'a'.repeat(48)
  duty.request({ client, company: c.id, action: 'limit', target: '', calls: 8, usd: null })
  const handle = createHandler(settings, html, assert.fail, duty, undefined, harness)
  const { origin } = settings
  const host = new URL(origin).host
  const ui = await run(t, save, {
    html: await (await handle(new Request(origin, { headers: { host } }))).text(),
    client,
    fetch(path, init) {
      const { command } = JSON.parse(init.body)
      if (command?.ticket) tickets.push(command.ticket)
      if (command?.op === 'submit') orders.push(command)
      return handle(new Request(origin + path, { ...init, headers: { ...init.headers, host, origin } }))
    },
  })
  await ui.click('进入会议室层')
  await ui.click('进入第一会议室')
  const field = name => ui.d.querySelector('[aria-label="' + name + '"]')
  assert.equal(field('选择回复成员').options[1].disabled, false)
  await ui.fill(field('选择回复成员'), 'all')
  await ui.fill(field('会议室消息'), '怎么安排？')
  await ui.click('发送', '.room-chat button')
  for (let i = 0; i < 180 && ui.all('.room-message').length < 3 && !ui.d.querySelector('.room-chat .error'); i++)
    await wait()
  assert.equal(ui.all('.room-message').length, 3, ui.d.querySelector('.room-chat').textContent)
  assert.deepEqual(tickets.map(x => [x.scope.owner, x.target, x.kind]), [[a.id, id, 'reply'], [b.id, id, 'reply']])
  assert.equal(calls.length, 2)
  assert.match(JSON.stringify(calls[1]), /建议增加展板1/)
  assert.doesNotMatch(JSON.stringify(calls), /独立项目材料/)
  await ui.click('项目', '.room-tabs button')
  const details = ui.d.querySelector('[data-entry-kind="team"]')
  if (details && !details.open) details.querySelector('summary').click()
  await wait()
  assert.ok(field('允许' + b.name + '参与本单')?.checked, ui.d.querySelector('.room-work').textContent.slice(-390))
  assert.equal(field('允许' + other.name + '参与本单'), null)
  assert.equal(field('附带本次资料').checked, false)
  assert.equal(field('授权本次自主工作').checked, false)
  assert.deepEqual(orders, [])
  async function until(predicate) {
    for (let i = 0; i < 150; i++) {
      if (predicate()) return
      if (i === 20) ui.d.querySelector('.entry-tools button')?.click()
      await wait()
    }
    assert.fail(ui.d.querySelector('.room-work').textContent.slice(-380))
  }
  await until(() => field('授权本次自主工作')?.disabled === false)
  field('授权本次自主工作').click()
  await wait()
  await ui.click('授权并自主执行')
  await until(() => field('确认验收本单'))
  assert.equal(orders.length, 1)
  assert.equal(orders[0].origin.id, id)
  assert.equal(orders[0].owner, a.id)
  assert.equal(orders[0].employees.length, 2)
  assert.equal(orders[0].source, '')
  assert.deepEqual(orders[0].grants, [])
  field('确认验收本单').click()
  await wait()
  await ui.click('验收交稿')
  await until(() => ui.d.querySelector('.room-work').textContent.includes('另存到文件中心'))
  await ui.click('另存到文件中心')
  await until(() => ui.company().goalProjects[0].files.length === 1)
  assert.deepEqual(restore(backup(ui.company()), []).goalProjects[0].files, [orders[0].id])
})

test('M21 第五间会议室翻页，取消拖动、公司存档重开与未固定楼层互相独立', async t => {
  const save = firstSave()
  const c = save.companies[0]
  addFloor(c)
  for (let i = 2; i <= 5; i++) designRoom(c, '', { ...design, name: '设计 ' + i })
  const ui = await run(t, save)
  await ui.click('切换到 2F 研习中心')
  await ui.click('进入会议室层')
  assert.equal(ui.all('.meeting-suite').length, 4)
  await ui.click('下一组会议室')
  const target = ui.btn('进入设计 5')
  const pin = ui.btn('选择员工' + c.staff[0].name)
  ui.d.elementFromPoint = () => target
  pointer(ui, pin, 'pointerdown')
  pointer(ui, pin, 'pointermove', 80, 90)
  pointer(ui, pin, 'pointercancel')
  pointer(ui, pin, 'pointerup', 80, 90)
  await wait()
  assert.deepEqual(projectRooms(ui.company())[4].members, [])
  await ui.click('选择员工' + c.staff[0].name)
  target.click()
  await wait()
  await ui.click('大厅', '.meeting-tools button')
  assert.equal(ui.d.querySelector('.world').dataset.level, '2')
  const restored = await run(t, ui.state())
  await restored.click('进入会议室层')
  await restored.click('下一组会议室')
  assert.match(restored.btn('进入设计 5').textContent, /1\/6/)
})
