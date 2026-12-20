import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { html, run, wait } from './browser-fixture.mjs'

async function office(t, feedback = true) {
  const settings = config({ CONSORS_MODEL: 'entry-fixture' })
  const transport = () => assert.fail('切换方式不应调用模型')
  const duty = openDuty({ path: ':memory:', settings, transport })
  const harness = openHarness({ path: ':memory:', settings, duty, transport, env: {} })
  t.after(() => {
    harness.close()
    duty.close()
  })
  const handle = createHandler(settings, html, assert.fail, duty, undefined, harness)
  const { origin } = settings
  const host = new URL(origin).host
  const page = await handle(new Request(origin, { headers: { host } }))
  const body = await page.text()
  const commands = []
  const ui = await run(t, undefined, {
    client: 'b'.repeat(48),
    html: feedback ? body : body.replace(' data-entry-feedback="1"', ''),
    async fetch(path, opts) {
      const data = JSON.parse(opts.body)
      commands.push(data.command ?? data)
      return handle(
        new Request(origin + path, { ...opts, headers: { ...opts.headers, host, origin } }),
      )
    },
  })
  return { ...ui, commands }
}

async function choose(ui, value) {
  const select = ui.d.querySelector('.entry-mode select')
  assert.ok(select && !select.disabled)
  select.value = value
  select.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
}

test('M88 · 私聊先选自主执行，切换保留草稿、清除授权且不派工', async (t) => {
  const ui = await office(t)
  await ui.click('私聊交付')
  assert.doesNotMatch(ui.d.querySelector('.work-form').textContent, /载入示例/)
  await ui.fill('[aria-label="工作要求"]', '整理会议行动项')
  await ui.fill('[aria-label="参考资料"]', '林夏负责周五确认时间。')
  const field = (css) => ui.d.querySelector('.work-form ' + css)
  const source = field('[aria-label="参考资料"]').value
  assert.ok(source)
  assert.equal(field('.entry-mode select').value, 'autonomous')
  assert.equal(field('[type="submit"]'), null)
  const form = ui.d.querySelector('.work-form')
  form.dispatchEvent(new ui.w.Event('submit', { bubbles: true, cancelable: true }))
  await wait()
  await choose(ui, 'legacy')
  field('.grant input').click()
  await wait()
  assert.equal(field('.grant input').checked, true)
  await choose(ui, 'autonomous')
  assert.equal(field('.grant input'), null)
  await choose(ui, 'legacy')
  assert.equal(field('.grant input').checked, false)
  assert.equal(field('[aria-label="参考资料"]').value, source)
  assert.ok(ui.d.querySelector('.entry-work'))
  assert.equal(ui.d.querySelector('[aria-label="授权本次自主工作"]'), null)
  assert.ok(!ui.commands.some((cmd) => cmd.op === 'submit' || cmd.action === 'submit'))
})

test('M88 · 会议在首轮发言前可直接派工，切换不写入议题', async (t) => {
  const ui = await office(t)
  await ui.click('经营工作台', 'nav button')
  await ui.click('智能会议', '.ws-menu button')
  await ui.fill('[aria-label="会议名称"]', '活动评审')
  await ui.fill('[aria-label="议题"]', '活动时间是否确定？')
  await ui.fill('[aria-label="会前资料"]', '活动时间暂定周五，林夏负责核对。')
  ui.d.querySelector('.m16-consent input').click()
  await wait()
  await ui.click('召开会议')
  const before = JSON.stringify(ui.company().m16.meetings[0])
  const speech = () => ui.d.querySelector('[aria-label="发言方式"]')
  assert.equal(ui.d.querySelector('.entry-mode select').value, 'autonomous')
  assert.equal(speech(), null)
  await choose(ui, 'legacy')
  assert.ok(speech())
  await choose(ui, 'autonomous')
  assert.equal(speech(), null)
  assert.equal(JSON.stringify(ui.company().m16.meetings[0]), before)
  assert.ok(!ui.commands.some((cmd) => cmd.op === 'submit'))
})

for (const hosted of [true, false]) {
  test('M88 · ' + (hosted ? '旧网关' : '离线') + '保留私聊原入口', async (t) => {
    const ui = hosted ? await office(t, false) : await run(t)
    await ui.click('私聊交付')
    assert.equal(ui.d.querySelector('.entry-mode'), null)
    assert.ok(ui.d.querySelector('.work-form [type="submit"]'))
  })
}
