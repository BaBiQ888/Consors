import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [model, floor, hr] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/office/expansion.ts', 'shared/domain/office/talent.ts'].map((name) => load(name)),
)
const make = () => model.makeCompany('松林工作室', true)
const restore = (c) => model.restore(model.backup(c), [])
const structure = (c) =>
  structuredClone({
    items: c.items,
    staff: c.staff,
    layout: c.layout,
    tasks: c.tasks,
    duty: c.duty,
  })

test('M21 楼层独立装修、分区改建、命名、扩建上限与顶层撤回均不改变 1F 工位和任务', () => {
  const c = make()
  assert.equal(restore(c).m21, undefined)
  assert.equal(floor.groundTheme(c), undefined)
  model.addTask(c, c.staff[0].id, '原工位任务', Date.now())
  const before = structure(c)
  assert.equal(floor.addFloor(c), 2)
  assert.equal(floor.addFloor(c), 3)
  assert.deepEqual(
    c.m21.floors[0].rooms.map((r) => r.kind),
    ['training', 'library', 'server', 'empty'],
  )
  floor.decorate(c, 1, 'tea')
  floor.decorate(c, 2, 'rose')
  floor.decorate(c, 3, 'sea')
  assert.deepEqual(floor.groundTheme(c), {
    floor: floor.themes.tea.floor,
    wall: floor.themes.tea.wall,
  })
  floor.renameFloor(c, 2, '  设计中心  ')
  floor.fitRoom(c, 2, 3, 'library')
  assert.equal(c.m21.floors[0].name, '设计中心')
  assert.equal(c.m21.floors[0].rooms[3].kind, 'library')
  assert.equal(c.m21.floors[1].rooms[3].kind, 'empty')
  assert.throws(() => floor.renameFloor(c, 2, ' '), /名称/)
  assert.throws(() => floor.fitRoom(c, 1, 0, 'empty'), /楼层/)
  assert.throws(() => floor.fitRoom(c, 3, -1, 'empty'), /房间/)
  assert.throws(() => floor.fitRoom(c, 3, 0, '__proto__'), /用途/)
  assert.throws(() => floor.decorate(c, 2, 'toString'), /主题/)
  assert.throws(() => floor.removeTop(c, 1), /楼层/)
  assert.throws(() => floor.removeTop(c, 2), /顶层/)
  for (let n = 4; n <= 8; n++) assert.equal(floor.addFloor(c), n)
  assert.throws(() => floor.addFloor(c), /八层/)
  assert.deepEqual(restore(c).m21, c.m21)
  for (let n = 8; n >= 2; n--) floor.removeTop(c, n)
  floor.decorate(c, 1, 'oak')
  assert.equal(floor.groundTheme(c), undefined)
  assert.deepEqual(structure(c), before)
})

test('M21 一层主题改变三维场景墙面和地板的顶点颜色', async () => {
  const { Color } = await import('three')
  const { architecture, free, disposeArt } = await load('frontend/modules/office/application/art.ts')
  const c = make()
  function contains(room, hex) {
    const rgb = new Color(hex).toArray()
    let found = false
    room.traverse((node) => {
      const colors = node.geometry?.getAttribute('color')?.array
      if (found || !colors) return
      for (let i = 0; i < colors.length; i += 3) {
        if (rgb.every((value, n) => Math.abs(value - colors[i + n]) < 1e-6)) {
          found = true
          break
        }
      }
    })
    return found
  }
  const before = architecture('day', floor.groundTheme(c))
  floor.decorate(c, 1, 'sea')
  const after = architecture('day', floor.groundTheme(c))
  try {
    for (const color of [floor.themes.sea.floor, floor.themes.sea.wall]) {
      assert.equal(contains(before, color), false)
      assert.equal(contains(after, color), true)
    }
  } finally {
    free(before)
    free(after)
    disposeArt()
  }
})

test('M21 每人仅占一个席位，空房、满员、越权、在用改建和误关楼层均被拒绝', () => {
  const c = make()
  const old = structure(c)
  floor.addFloor(c)
  floor.addFloor(c)
  const [a, b, d, e] = c.staff.map((s) => s.id)
  assert.throws(() => floor.beginFloorVisit(c, 2, 0, make().staff[0].id), /在职/)
  assert.throws(() => floor.beginFloorVisit(c, 2, 3, a), /设置/)
  for (const id of [a, b, d]) floor.beginFloorVisit(c, 3, 1, id)
  assert.throws(() => floor.beginFloorVisit(c, 3, 1, e), /满/)
  assert.throws(() => floor.beginFloorVisit(c, 2, 1, b), /已在/)
  assert.throws(() => floor.fitRoom(c, 3, 1, 'empty'), /结束/)
  assert.throws(() => floor.removeTop(c, 3), /结束/)
  assert.deepEqual(floor.visiting(restore(c), a), { level: 3, slot: 1 })
  floor.endFloorVisit(c, b)
  floor.endFloorVisit(c, b)
  floor.beginFloorVisit(c, 2, 2, b)
  assert.deepEqual(floor.visiting(c, b), { level: 2, slot: 2 })
  assert.deepEqual(structure(c), old)
})

test('M21 来访登记和结束可追溯，离岗自动释放只记一次，记录可恢复', () => {
  const c = make()
  const s = c.staff[0]
  floor.addFloor(c)
  floor.beginFloorVisit(c, 2, 0, s.id)
  hr.train(c, s.id, 'careful')
  hr.depart(c, s.id, 'suspend', '')
  floor.endFloorVisit(c, s.id)
  const copy = restore(c)
  const visits = copy.events.filter((e) => e.text.includes('来访'))
  assert.equal(visits.length, 2)
  assert.ok(visits.every((e) => e.text.includes(s.name) && e.text.includes('2F A 培训室')))
  assert.match(visits[0].text, /结束来访/)
  assert.match(visits[1].text, /登记来访/)
  assert.ok(copy.m17.records.some((r) => r.id === s.id && r.text.includes('完成培训')))
  assert.equal(floor.visiting(copy, s.id), undefined)
})

test('M21 空公司可装修，员工停用或离职释放席位，复职不会恢复来访', () => {
  const empty = model.makeCompany('空办公室', false)
  floor.addFloor(empty)
  floor.fitRoom(empty, 2, 3, 'server')
  assert.ok(floor.validM21(empty.m21, empty))
  assert.throws(() => floor.beginFloorVisit(empty, 2, 3, 'new'), /在职/)
  const c = make()
  const s = c.staff[2]
  floor.addFloor(c)
  floor.beginFloorVisit(c, 2, 0, s.id)
  hr.depart(c, s.id, 'suspend', '')
  assert.equal(floor.visiting(restore(c), s.id), undefined)
  hr.reactivate(c, s.id, s.seat)
  assert.equal(floor.visiting(c, s.id), undefined)
  floor.beginFloorVisit(c, 2, 1, s.id)
  hr.depart(c, s.id, 'resign', '')
  assert.equal(floor.visiting(restore(c), s.id), undefined)
})

test('M21 备份校验拒绝任意颜色、异常楼层、虚构员工、重复来访和畸形房间', () => {
  const c = make()
  floor.addFloor(c)
  const a = c.staff[0].id
  floor.beginFloorVisit(c, 2, 0, a)
  for (const tamper of [
    (m) => (m.ground = 'url(javascript:bad)'),
    (m) => (m.ground = ['oak']),
    (m) => (m.floors[0].theme = 'constructor'),
    (m) => (m.floors[0].name = 'A\nB'),
    (m) => m.floors[0].rooms.pop(),
    (m) => (m.floors[0].rooms[0] = null),
    (m) => (m.floors[0].rooms[0].kind = 'empty'),
    (m) => m.floors[0].rooms[0].visitors.push('ghost'),
    (m) => m.floors[0].rooms[1].visitors.push(a),
    (m) => (m.floors[0].rooms[0].visitors = c.staff.map((s) => s.id)),
    (m) => (m.floors[0].rooms[1].grant = true),
    (m) => (m.floors = Array(8).fill(m.floors[0])),
  ]) {
    const bad = structuredClone(c)
    tamper(bad.m21)
    assert.equal(floor.validM21(bad.m21, bad), false)
    assert.throws(() => restore(bad), /存档/)
  }
})

async function ui(t) {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  Object.assign(w, { structuredClone, TextEncoder, TextDecoder })
  w.fetch = () => {
    errors.push('意外发起网络请求')
    throw Error('unexpected fetch')
  }
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  const output = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import {useState} from 'react'
      import M21 from './frontend/modules/office/views/ExpansionPanel'
      import {makeCompany} from './shared/domain/office/model'
      import {install,localCatalog,setGrant} from './shared/domain/tools/skills'
      import {remember,reviseAccess} from './shared/domain/knowledge/library'
      const company = makeCompany('访客团队',true)
      const source=remember(company,{name:'内部说明',text:'客户引语仅可用于复盘。',origin:'手写笔记',audience:{kind:'employee',id:company.staff[0].id}})
      install(company,localCatalog[0])
      setGrant(company,localCatalog[0].id,company.staff[0].id,true)
      function Host(){
        const [c,save]=useState(company)
        window.c=c
        const mutate=fn=>{const next=structuredClone(c);fn(next);save(next);return true}
        window.revoke=()=>mutate(team=>reviseAccess(team,source,'disable'))
        window.ungrant=()=>mutate(team=>setGrant(team,localCatalog[0].id,team.staff[0].id,false))
        return <M21 c={c} mutate={mutate} navigate={id=>window.opened=id}/>
      }
      createRoot(document.querySelector('main')).render(<Host/>)
    `,
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  w.eval(output.outputFiles[0].text)
  const wait = () => new Promise((resolve) => setTimeout(resolve, 16))
  for (let n = 0; n < 80 && !d.querySelector('.m21-plan'); n++) await wait()
  async function click(name) {
    const el = [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
    assert.ok(el && !el.disabled, '找不到可操作的按钮 ' + name)
    el.click()
    await wait()
  }
  async function question() {
    const field = d.querySelector('form input')
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(
      field,
      '客户引语',
    )
    field.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait()
    await click('查阅原文')
  }
  return { w, d, click, wait, question }
}

test('M21 面板可从一层新增楼层，点图安排培训、改建空房并切换工作台', async (t) => {
  const { w, d, click, wait } = await ui(t)
  assert.equal(d.querySelectorAll('.m21-room').length, 0)
  await click('潮汐')
  await click('新增楼层')
  await click('陶土')
  assert.equal(w.c.m21.ground, 'sea')
  assert.equal(w.c.m21.floors[0].theme, 'rose')
  assert.equal(d.querySelectorAll('.m21-room').length, 4)
  await click('登记来访')
  await click('确认完成培训')
  assert.equal(w.c.staff[0].persona, 'careful')
  assert.match(w.c.m17.records[0].text, /完成培训/)
  await click('进入人才管理')
  assert.equal(w.opened, 17)
  await click('结束小满的来访')
  d.querySelectorAll('.m21-room')[3].dispatchEvent(
    new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
  )
  await wait()
  await click('启用房间')
  assert.equal(w.c.m21.floors[0].rooms[3].kind, 'training')
  await click('关闭顶层')
  await click('确认关闭顶层')
  assert.equal(w.c.m21.floors.length, 0)
  assert.equal(w.c.staff[0].persona, 'careful')
  assert.equal(w.c.duty, undefined)
})

test('M21 图书馆按访客重算引文，只展示机房中该员工当前授权的技能，撤权立即隐藏', async (t) => {
  const { w, d, click, wait, question } = await ui(t)
  await click('启用二层')
  d.querySelectorAll('.m21-room')[1].dispatchEvent(new w.MouseEvent('click', { bubbles: true }))
  await wait()
  await click('登记来访')
  await question()
  assert.match(d.querySelector('.m21-hit').textContent, /内部说明 · 第 1 行/)
  await click('登记来访')
  assert.equal(d.querySelector('.m21-hit'), null)
  await question()
  assert.match(d.querySelector('form').textContent, /没有匹配资料/)
  await click('小满 · 2F B 图书馆')
  await question()
  assert.match(d.querySelector('.m21-hit').textContent, /仅可用于复盘/)
  w.revoke()
  await wait()
  assert.equal(d.querySelector('.m21-hit'), null)
  await click('进入企业知识库')
  assert.equal(w.opened, 15)
  await click('结束小满的来访')
  await click('C · 机房')
  await click('登记来访')
  assert.match(d.querySelector('.m21-info').textContent, /会议行动清单/)
  w.ungrant()
  await wait()
  assert.doesNotMatch(d.querySelector('.m21-info').textContent, /会议行动清单/)
  await click('进入技能市场')
  assert.equal(w.opened, 14)
  assert.equal(w.c.duty, undefined)
})
