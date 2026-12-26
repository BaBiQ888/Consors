import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { run, wait } from './browser-fixture.mjs'

async function office(t) {
  const ui = await run(t)
  const [a, b] = ui.all('.pin[data-office-owner]')
  const get = (selector) => ui.d.querySelector(selector)
  const canvas = get('.world canvas')
  const menu = () => get('.head-actions')
  function point(el, type, source = 'mouse', person = a) {
    const event = new ui.w.MouseEvent(type, {
      bubbles: true,
      clientX: parseFloat(person.style.left),
      clientY: parseFloat(person.style.top) + 22,
      buttons: type === 'pointerdown' ? 1 : 0,
      detail: type === 'click' ? 1 : 0,
    })
    Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: source } })
    el.dispatchEvent(event)
  }
  function key(el, key) {
    el.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  }
  async function select(action) {
    const control = get('.head-actions [data-action="' + action + '"]')
    assert.ok(control && !control.disabled, action)
    control.click()
    await wait()
  }
  return { ui, a, b, get, canvas, menu, point, key, select }
}

test('姓名牌悬停只给出操作，选择聊天才进入对应员工，不会派工', async (t) => {
  const { ui, a, b, get, menu, point, select } = await office(t)
  point(a, 'pointerover')
  await delay(180)
  assert.equal(menu()?.dataset.owner, a.dataset.officeOwner)
  assert.equal(get('#employee-message'), null)
  assert.equal(get('#employee-goal'), null)
  assert.equal(ui.all('.head-actions-grid button').length, 6)
  point(a, 'pointerout')
  point(b, 'pointerover')
  await delay(180)
  assert.equal(menu()?.dataset.owner, b.dataset.officeOwner)
  point(b, 'pointerout')
  point(menu(), 'pointerover')
  await delay(360)
  await select('chat')
  assert.equal(menu(), null)
  assert.ok(b.classList.contains('chosen'))
  assert.ok(get('#employee-message'))
  assert.equal(get('[aria-label="授权本次自主工作"]'), null)
  assert.equal(ui.company().tasks.length, 0)
})

test('姓名牌随员工走开时保留原位菜单，指针真正离开后才收起', async (t) => {
  const { ui, a, canvas, menu, select } = await office(t)
  let left = 60
  a.getBoundingClientRect = () => new ui.w.DOMRect(left, 100, 60, 28)
  const pointAt = (el, type, x, y, relatedTarget = null) =>
    el.dispatchEvent(
      new ui.w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, relatedTarget }),
    )
  pointAt(a, 'pointerover', 90, 110, canvas)
  await delay(180)
  assert.equal(menu()?.dataset.owner, a.dataset.officeOwner)
  const card = menu()
  const position = card.style.left

  // A moving projection can emit pointerout without a physical mouse move.
  left = 400
  pointAt(a, 'pointerout', 90, 110, canvas)
  await delay(360)
  assert.ok(menu() === card)
  assert.equal(menu().style.left, position)
  pointAt(canvas, 'pointermove', 92, 109)
  await delay(470)
  assert.ok(menu() === card)
  await select('more')
  assert.ok(card.querySelector('[data-action="profile"]'))
  assert.equal(card.querySelector('[data-action="delivery"]'), null)
  assert.equal(card.dataset.owner, a.dataset.officeOwner)
  pointAt(canvas, 'pointermove', 2, 2)
  await delay(470)
  assert.equal(menu(), null)
  assert.equal(ui.company().tasks.length, 0)
})

test('三维人物本体悬停与轻点均能选择，关闭姓名标签后仍可交代工作', async (t) => {
  const { ui, a, canvas, get, menu, point, select } = await office(t)
  await ui.click('姓名标签')
  assert.equal(get('.pin[data-office-owner]'), null)
  point(canvas, 'pointermove')
  await delay(180)
  assert.equal(menu()?.dataset.owner, a.dataset.officeOwner)
  point(canvas, 'pointerout')
  await delay(360)
  assert.equal(menu(), null)
  point(canvas, 'pointerdown', 'touch')
  point(canvas, 'pointerup', 'touch')
  await wait()
  assert.equal(menu()?.dataset.owner, a.dataset.officeOwner)
  await select('task')
  assert.ok(get('#employee-goal'))
  assert.equal(ui.company().tasks.length, 0)
})

test('键盘可打开、展开、取消和归还焦点，切换员工时不会保留旧操作', async (t) => {
  const { ui, a, b, menu, get, key, select } = await office(t)
  a.focus()
  key(a, 'ArrowDown')
  await wait()
  assert.equal(ui.d.activeElement?.dataset.action, 'chat')
  await select('more')
  assert.ok(get('[data-action="profile"]'))
  assert.ok(get('[data-action="preferences"]'))
  assert.ok(get('[data-action="edit"]'))
  key(ui.d.activeElement, 'Escape')
  await wait()
  assert.equal(menu(), null)
  assert.equal(ui.d.activeElement, a)
  b.focus()
  key(b, ' ')
  await wait()
  assert.equal(menu()?.dataset.owner, b.dataset.officeOwner)
  await select('collaborate')
  assert.ok(b.classList.contains('chosen'))
  const picker = get('[aria-label="邀请协作同事"]')
  assert.equal(picker.options[0].textContent, '请选择协作同事')
  assert.equal(get('#employee-goal'), null)
  assert.equal(get('[aria-label="添加便签资料"]'), null)
  await ui.fill(picker, a.dataset.officeOwner)
  assert.equal(get('#employee-goal').value, '')
  assert.match(get('.office-note').textContent, /协作目标/)
  await ui.fill('#employee-goal', '合写一份通知')
  await ui.fill(picker, '')
  assert.equal(get('#employee-goal'), null)
  await ui.click('改为独立完成')
  assert.equal(get('#employee-goal').value, '合写一份通知')
  assert.equal(ui.company().tasks.length, 0)
})

test('轻触姓名牌不会触发后续点击，点到外面关闭，取消悬停后不弹回', async (t) => {
  const { ui, a, b, get, menu, point } = await office(t)
  point(a, 'pointerdown', 'touch')
  point(a, 'pointerup', 'touch')
  point(a, 'click', 'touch')
  await wait()
  assert.equal(menu()?.dataset.owner, a.dataset.officeOwner)
  assert.equal(get('#employee-message'), null)
  point(ui.d.body, 'pointerdown')
  await wait()
  assert.equal(menu(), null)
  point(b, 'pointerover')
  point(b, 'pointerout')
  await delay(180)
  assert.equal(menu(), null)
  assert.equal(ui.company().tasks.length, 0)
})

test('头顶操作只对选择的员工生效，查看档案、切换模型设置和查看记录不会提交工作', async (t) => {
  const { ui, a, b, get, key, select } = await office(t)
  const open = async (who, action) => {
    who.focus()
    key(who, 'ArrowDown')
    await wait()
    if (action !== 'file') await select('more')
    await select(action)
  }
  await open(a, 'profile')
  assert.ok(get('.agent-entry'))
  await open(b, 'settings')
  assert.ok(get('dialog .agent-settings'))
  assert.equal(get('.office-person h2').textContent, ui.company().staff[1].name)
  await ui.click('关闭', 'dialog button')
  await open(a, 'history')
  assert.match(get('aside').textContent, /任务记录/)
  assert.equal(get('.office-person h2').textContent, ui.company().staff[0].name)
  let files = 0
  ui.d.addEventListener('click', (event) => {
    if (event.target.matches('input[type="file"]')) files++
  })
  await open(b, 'file')
  assert.equal(files, 1)
  assert.equal(get('[aria-label="邀请协作同事"]'), null)
  assert.match(get('.office-attach').textContent, /选择 TXT 或 Markdown 文件/)
  assert.equal(get('#employee-goal').value, '')
  assert.equal(ui.company().tasks.length, 0)
})

test('总经理名牌悬停可选聊天和交代工作，键盘可收起并归还焦点', async (t) => {
  const { ui, get, menu, point, key, select } = await office(t)
  const manager = get('.manager-pin')
  point(manager, 'pointerover', 'mouse', manager)
  await delay(190)
  assert.equal(menu()?.getAttribute('aria-label'), '总经理的操作')
  assert.deepEqual(ui.all('.head-actions [data-action]').map(b => b.dataset.action), ['chat', 'task'])
  assert.equal(get('dialog'), null)
  assert.equal(manager.dataset.officeOwner, undefined)
  await select('chat')
  assert.equal(ui.d.activeElement.id, 'manager-message')
  assert.ok(get('dialog .staff-send').disabled)
  await ui.fill('#manager-message', '先聊一下')
  await ui.click('关闭', 'dialog button')
  manager.focus()
  key(manager, 'ArrowDown')
  await wait()
  assert.equal(ui.d.activeElement.dataset.action, 'chat')
  key(ui.d.activeElement, 'Escape')
  await wait()
  assert.equal(ui.d.activeElement, manager)
  key(manager, ' ')
  await wait()
  await select('task')
  assert.equal(ui.d.activeElement.id, 'company-request')
  assert.equal(ui.d.activeElement.value, '')
  await ui.click('关闭', 'dialog button')
  manager.click()
  await wait()
  assert.equal(ui.d.activeElement.value, '先聊一下')
  assert.equal(ui.company().tasks.length, 0)
})

test('总经理人物在关闭名牌后仍能悬停与直接聊天', async (t) => {
  const { ui, canvas, get, menu, point } = await office(t)
  const manager = get('.manager-pin')
  await ui.click('姓名标签')
  point(canvas, 'pointermove', 'mouse', manager)
  await delay(180)
  assert.equal(menu()?.getAttribute('aria-label'), '总经理的操作')
  point(canvas, 'pointerdown', 'touch', manager)
  point(canvas, 'pointerup', 'touch', manager)
  await wait()
  assert.equal(menu(), null)
  assert.equal(ui.d.activeElement.id, 'manager-message')
  assert.equal(ui.company().tasks.length, 0)
})
