import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM, VirtualConsole } from 'jsdom'
const html = await readFile('Consors.html', 'utf8')
const wait = () => new Promise((r) => setTimeout(r, 16))
async function run(t, initial) {
  const errors = [],
    requests = [],
    console = new VirtualConsole()
  console.on('jsdomError', (e) => errors.push(e.detail?.message || e.message))
  let time = 1_800_000_000_000,
    frame,
    tick
  const dom = new JSDOM(html, {
    url: 'https://offline.invalid/',
    runScripts: 'dangerously',
    virtualConsole: console,
    pretendToBeVisual: true,
    beforeParse(w) {
      if (initial) w.localStorage.setItem('consors:workspaces:v1', JSON.stringify(initial))
      w.structuredClone = structuredClone
      w.Date.now = () => time
      w.ResizeObserver = class {
        observe() {}
        disconnect() {}
      }
      w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true
      }
      w.HTMLDialogElement.prototype.close = function () {
        this.open = false
      }
      w.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({
        width: 700,
        height: 540,
        top: 0,
        left: 0,
      })
      w.HTMLCanvasElement.prototype.setPointerCapture = () => {}
      w.HTMLCanvasElement.prototype.getContext = (kind) =>
        kind === '2d'
          ? {
              createImageData: (x, y) => ({ data: new Uint8ClampedArray(x * y * 4) }),
              putImageData() {},
            }
          : null
      w.fetch = (...args) => requests.push(args)
      w.XMLHttpRequest.prototype.open = (...args) => requests.push(args)
      w.requestAnimationFrame = (fn) => {
        frame = fn
        return 1
      }
      w.setInterval = (fn) => {
        tick = fn
        return 1
      }
    },
  })
  t.after(() => {
    dom.window.close()
    assert.deepEqual(errors, [])
    assert.deepEqual(requests, [])
  })
  const w = dom.window,
    d = w.document
  const all = (s) => [...d.querySelectorAll(s)]
  const btn = (name, selector = 'button') => {
    const b = all(selector).find(
      (o) => o.textContent.trim() === name || o.getAttribute('aria-label') === name,
    )
    assert.ok(
      b,
      name +
        ' not found: ' +
        all('button')
          .map((i) => i.textContent.trim())
          .join(', '),
    )
    return b
  }
  const click = async (name, selector) => {
    btn(name, selector).click()
    await wait()
  }
  const val = (key, v) => {
    const input = d.querySelector('[name="' + key + '"]')
    assert.ok(input, key)
    input.value = v
    input.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  const state = () => JSON.parse(w.localStorage.getItem('consors:workspaces:v1'))
  const company = () => state().companies.find((c) => c.id === state().active)
  const advance = async (ms) => {
    time += ms
    tick()
    await wait()
  }
  await wait()
  await wait()
  assert.deepEqual(errors, [])
  frame(200)
  await wait()
  return { d, w, btn, all, click, val, state, company, advance, render: (ts) => frame(ts) }
}
test('create a blank company, set up staff, edit and switch without mixing data', async (t) => {
  const { d, click, val, company, all } = await run(t)
  assert.equal(all('.pin').length, 4)
  await click('创建公司')
  val('name', '早安科技')
  all('.templates button')[1].click()
  await wait()
  await click('创建并进入')
  assert.equal(company().staff.length, 0)
  await click('创建部门')
  val('name', '技术部')
  await click('确认创建')
  await click('招聘员工')
  val('name', '阿树')
  val('role', '技术主管')
  await click('确认入职')
  assert.equal(company().staff[0].seat, 'D1')
  await click('员工', 'nav button')
  await click('招聘员工')
  val('name', '小乔')
  val('role', '工程师')
  val('boss', company().staff[0].id)
  await click('确认入职')
  assert.equal(company().staff[1].boss, company().staff[0].id)
  await click('编辑档案')
  val('role', '前端工程师')
  await click('保存档案')
  assert.equal(company().staff[1].role, '前端工程师')
  d.querySelector('.brand').click()
  await wait()
  all('.company')[0].click()
  await wait()
  assert.equal(company().name, '小满工作室')
  assert.equal(company().staff.length, 4)
})
test('select employee, assign, pause, reload, resume, return for revision and approve', async (t) => {
  let ui = await run(t)
  await ui.click('查看阿言')
  await ui.click('给阿言派发任务')
  ui.val('title', '请写一篇公众号首发文章')
  await ui.click('确认派发')
  assert.equal(ui.company().tasks.length, 1)
  assert.match(ui.btn('查看阿言').textContent, /工作中/)
  await ui.advance(16000)
  await ui.click('暂停任务')
  ui = await run(t, ui.state())
  await ui.click('项目', 'nav button')
  const row = ui.d.querySelector('.task-row')
  assert.match(row.textContent, /已暂停/)
  row.click()
  await wait()
  await ui.click('继续任务')
  await ui.advance(30500)
  await ui.click('退回修改')
  assert.equal(ui.company().tasks[0].round, 2)
  await ui.advance(46000)
  await ui.click('验收通过')
  assert.equal(ui.company().tasks[0].state, 'done')
})
test('desk collision, undo, add decoration and reload, camera controls and pet actions', async (t) => {
  const ui = await run(t)
  await ui.click('布置', 'nav button')
  await ui.click('向右')
  assert.equal(ui.company().items[0].x, -1.75)
  await ui.click('向右')
  await ui.click('向右')
  assert.equal(ui.company().items[0].x, -1.5)
  assert.match(ui.d.querySelector('.toast').textContent, /位置重叠/)
  await ui.click('撤销')
  assert.equal(ui.company().items[0].x, -1.75)
  await ui.click('添加绿植')
  assert.equal(ui.company().items.length, 5)
  await ui.click('完成布置')
  const restored = await run(t, ui.state())
  assert.equal(restored.company().items[0].x, -1.75)
  assert.equal(restored.company().items.length, 5)
  await restored.click('放大')
  assert.match(restored.d.querySelector('.camera').textContent, /116%/)
  restored.d.querySelector('.brand').click()
  await wait()
  await restored.click('摸摸橘子')
  assert.match(restored.d.querySelector('.toast').textContent, /呼噜声/)
  await restored.click('逗逗豆包')
  assert.match(restored.d.querySelector('.toast').textContent, /豆包/)
})
test('3D ray picks, dragging the desktop, panning, and pet reactions use the actual scene', async (t) => {
  const ui = await run(t)
  const canvas = ui.d.querySelector('canvas')
  const point = (x, y, z) => {
    const a = 0.483,
      cos = Math.cos(a),
      sin = Math.sin(a),
      elevation = 0.633
    const px = Math.min(
      700 / (cos * 14.4 + sin * 11.4 + 0.9),
      540 / ((sin * 14.4 + cos * 11.4) * Math.sin(elevation) + 4.5 * Math.cos(elevation) + 1.1),
    )
    return [
      350 + (x * cos - z * sin) * px,
      270 + ((x * sin + z * cos) * Math.sin(elevation) - (y - 1.49) * Math.cos(elevation)) * px,
    ]
  }
  async function gesture(from, to = from) {
    for (const [name, pos] of [
      ['pointerdown', from],
      ['pointermove', to],
      ['pointerup', to],
    ]) {
      canvas.dispatchEvent(
        new ui.w.MouseEvent(name, { clientX: pos[0], clientY: pos[1], bubbles: true, button: 0 }),
      )
    }
    await wait()
  }
  await gesture(point(-2, 1.65, 1.94))
  assert.equal(ui.d.querySelector('.identity h2')?.textContent, '阿言')
  await gesture(point(4.42, 0.59, 3.15))
  assert.match(ui.d.querySelector('.toast').textContent, /豆包/)
  await gesture(point(-4.23, 0.53, 4.02))
  assert.match(ui.d.querySelector('.toast').textContent, /橘子/)
  await ui.click('布置', 'nav button')
  await gesture(point(-2, 0.99, -0.2), point(-1.5, 0.99, -0.2))
  assert.equal(ui.company().items[0].x, -1.5)
  await ui.click('完成布置')
  ui.render(500)
  const original = ui.btn('查看阿言').style.left
  await gesture([38, 75], [99, 91])
  ui.render(800)
  assert.notEqual(ui.btn('查看阿言').style.left, original)
  await ui.click('重置视角')
  ui.render(1050)
  assert.equal(ui.btn('查看阿言').style.left, original)
})
test('idle behaviour can be interrupted by a new assignment without a model call', async (t) => {
  const ui = await run(t)
  for (let i = 1; i <= 38; i++) ui.render(200 + i * 250)
  await wait()
  assert.match(ui.btn('查看小满').textContent, /走动中|冲咖啡/)
  await ui.click('查看小满')
  await ui.click('给小满派发任务')
  ui.val('title', '整理资料')
  await ui.click('确认派发')
  ui.render(10000)
  await wait()
  assert.match(ui.btn('查看小满').textContent, /工作中/)
  await ui.click('取消任务')
  await ui.click('确认取消')
  assert.equal(ui.company().tasks.length, 0)
})
