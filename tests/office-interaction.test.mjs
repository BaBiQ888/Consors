import { test } from 'node:test'
import assert from 'node:assert/strict'
import { run, wait } from './browser-fixture.mjs'

async function type(ui, selector, text) {
  const el = ui.d.querySelector(selector)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
  el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
}

async function drag(ui, source, receiver, cancel = '') {
  ui.d.elementFromPoint = () => receiver
  function fire(name, x) {
    const event = new ui.w.MouseEvent(name, { bubbles: true, clientX: x, clientY: 12 })
    Object.defineProperty(event, 'pointerId', { value: 5 })
    source.dispatchEvent(event)
  }
  fire('pointerdown', 16)
  fire('pointermove', 55)
  assert.equal(ui.d.querySelector('.office-ghost').hidden, false)
  if (cancel === 'Escape') ui.w.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape' }))
  else if (cancel) fire(cancel, 55)
  fire('pointerup', 55)
  source.dispatchEvent(new ui.w.MouseEvent('click', { detail: 1, bubbles: true }))
  await wait()
  assert.equal(ui.d.querySelector('.office-ghost').hidden, true)
  assert.equal(ui.d.querySelector('[data-receiving]'), null)
}

test('办公室 · 拖放便签只准备草稿，取消和冲突不覆盖，按员工隔离，离线仍可带入私聊', async (t) => {
  const ui = await run(t)
  const [a, b] = ui.all('.pin[data-office-owner]')
  const get = (selector) => ui.d.querySelector(selector)
  const note = () => get('#office-goal')
  const goal = () => get('#employee-goal')
  const grip = () => get('.note-grip')
  assert.equal(grip().disabled, true)
  await type(ui, '#office-goal', '写虚构活动通知')
  await drag(ui, grip(), a, 'pointercancel')
  await drag(ui, grip(), ui.d.body)
  assert.equal(note().value, '写虚构活动通知')
  await drag(ui, grip(), a)
  assert.equal(goal().value, '写虚构活动通知')
  assert.equal(get('.employee-panel .office-more'), null)
  b.click()
  await wait()
  assert.equal(get('#employee-message').value, '')
  await ui.click('交代工作', '.staff-views button')
  assert.equal(goal().value, '')
  await ui.click('办公室', 'nav button')
  assert.equal(note().value, '')
  await type(ui, '#office-goal', '另一份便签')
  const recipient = get('#office-recipient')
  recipient.value = a.dataset.officeOwner
  recipient.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
  assert.equal(goal().value, '写虚构活动通知')
  await ui.click('私聊交付')
  assert.equal(get('[aria-label="工作要求"]').value, '写虚构活动通知')
  assert.equal(ui.company().tasks.length, 0)
})

test('办公室 · 拖员工邀请同事，拒绝自身和取消手势，允许键盘撤销', async (t) => {
  const ui = await run(t)
  const [a, b] = ui.all('.pin[data-office-owner]')
  await drag(ui, a, b, 'Escape')
  await drag(ui, a, a)
  assert.ok(ui.d.querySelector('#office-goal'))
  await drag(ui, a, b)
  assert.ok(a.classList.contains('chosen'))
  const select = ui.d.querySelector('[aria-label="邀请协作同事"]')
  assert.equal(select.value, b.dataset.officeOwner)
  assert.equal(ui.d.querySelector('#employee-goal').value, '')
  assert.equal(ui.d.querySelector('.employee-panel .office-note button'), null)
  select.value = ''
  select.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
  assert.ok(ui.btn('私聊交付'))
  assert.equal(ui.company().tasks.length, 0)
})

test('工作台 · 默认收起目录，无示例或编号，按名称搜索，原自主经营独立可达，点头像回办公室', async (t) => {
  const ui = await run(t)
  await ui.click('经营工作台')
  const dir = ui.d.querySelector('.ws-directory')
  assert.equal(dir.open, false)
  assert.equal(ui.d.querySelector('.ws-overview .office-more'), null)
  assert.doesNotMatch(ui.d.querySelector('main').textContent, /示例与使用指南|创建示例公司|演示任务|载入示例|\bM\d+\b/)
  assert.equal(ui.all('.ws-menu > button').length, 5)
  dir.querySelector('summary').click()
  await type(ui, '.ws-directory input', 'm12')
  assert.equal(ui.all('.ws-directory button').length, 0)
  await type(ui, '.ws-directory input', '自主经营')
  assert.equal(ui.all('.ws-directory button').length, 1)
  await ui.click('自主经营', '.ws-directory button')
  assert.equal(ui.d.querySelector('.ws-overview'), null)
  await type(ui, '.ws-directory input', '员工会话')
  assert.ok(ui.btn('员工会话', '.ws-directory button'))
  await ui.click('工作概览', '.ws-menu button')
  ui.d.querySelector('.ws-people button').click()
  await wait()
  assert.equal(ui.d.querySelector('.operations'), null)
  assert.ok(ui.d.querySelector('#employee-message'))
  assert.equal(ui.d.querySelector('#employee-goal'), null)
})

test('工作台 · 搜索聊天、文件和任务可直达业务入口，离线预算提示模型设置', async (t) => {
  const ui = await run(t)
  await ui.click('经营工作台')
  ui.d.querySelector('.ws-directory summary').click()
  await ui.fill('.ws-directory input', '任务')
  assert.ok(ui.btn('工作状态', '.ws-directory button'))
  await ui.fill('.ws-directory input', '预算')
  assert.ok(ui.btn('模型中心', '.ws-directory button'))
  await ui.fill('.ws-directory input', ' 聊天 ')
  await ui.click('找员工聊天', '.ws-directory button')
  assert.equal(ui.d.querySelector('.operations'), null)
  ui.d.querySelector('aside .row[data-office-owner]').click()
  await wait()
  assert.ok(ui.d.querySelector('#employee-message'))
  await ui.click('经营工作台')
  ui.d.querySelector('.ws-directory summary').click()
  await ui.fill('.ws-directory input', '文件')
  await ui.click('文件中心', '.ws-directory button')
  assert.match(ui.d.querySelector('.file-center').textContent, /交稿和项目文件/)
  assert.equal(ui.d.querySelector('.file-center [aria-label="搜索文件"]'), null)
  assert.equal(ui.company().tasks.length, 0)
})

test('办公室 · 拖入文件不自动分享，资料隔离并可移除，拒绝无效文件和过期读取', async (t) => {
  const ui = await run(t)
  const [a, b] = ui.all('.pin[data-office-owner]')
  async function drop(target, file) {
    const event = new ui.w.Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [file] } })
    target.dispatchEvent(event)
    assert.ok(event.defaultPrevented)
    await wait()
  }
  const text = '书店周五上午开放'
  const file = { name: '资料.md', size: 32, text: async () => text }
  await drop(a, { ...file, name: 'x.exe', text: assert.fail })
  await drop(a, { ...file, size: 120001, text: assert.fail })
  assert.ok(ui.d.querySelector('#office-goal'))
  let finish
  await drop(a, {
    ...file,
    text: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  })
  b.click()
  await wait()
  finish(text)
  await wait()
  assert.ok(b.classList.contains('chosen'))
  assert.equal(ui.d.querySelector('.office-file'), null)
  await drop(a, file)
  assert.match(ui.d.querySelector('.office-file').textContent, /资料\.md/)
  assert.doesNotMatch(JSON.stringify(ui.state()), /书店周五上午开放/)
  b.click()
  await wait()
  assert.equal(ui.d.querySelector('.office-file'), null)
  a.click()
  await wait()
  await ui.click('移除资料')
  assert.equal(ui.d.querySelector('.office-file'), null)
  await drop(a, file)
  await ui.click('私聊交付')
  assert.equal(ui.d.querySelector('[aria-label="参考资料"]').value, text)
  assert.equal(ui.company().tasks.length, 0)
})

test('办公室 · 三维小人本体可以接收便签，点击后回到同一员工', async (t) => {
  const ui = await run(t)
  const [a] = ui.all('.pin[data-office-owner]')
  const canvas = ui.d.querySelector('canvas')
  const x = parseFloat(a.style.left),
    y = parseFloat(a.style.top) + 22
  const pointer = (el, name, clientX, clientY) => {
    const event = new ui.w.MouseEvent(name, { clientX, clientY, bubbles: true })
    Object.defineProperty(event, 'pointerId', { value: 8 })
    el.dispatchEvent(event)
  }
  ui.d.elementFromPoint = () => canvas
  await type(ui, '#office-goal', '三维场景便签')
  const grip = ui.d.querySelector('.note-grip')
  pointer(grip, 'pointerdown', 1, 1)
  pointer(grip, 'pointermove', x, y)
  pointer(grip, 'pointerup', x, y)
  await wait()
  assert.ok(a.classList.contains('chosen'))
  assert.equal(ui.d.querySelector('#employee-goal').value, '三维场景便签')
  await ui.click('办公室', 'nav button')
  pointer(canvas, 'pointerdown', x, y)
  pointer(canvas, 'pointerup', x, y)
  await wait()
  assert.ok(a.classList.contains('chosen'))
  assert.equal(ui.d.querySelector('#employee-goal').value, '三维场景便签')
})
