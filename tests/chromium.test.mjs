import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { setTimeout as pause } from 'node:timers/promises'
import { createDynamic, engine } from '../backend/dist/modules/tools/browser.js'
import { createWindow } from '../backend/dist/modules/tools/window.js'
import { createEmployeeSandbox } from '../backend/dist/modules/tools/sandbox.js'
import { sandboxItems } from '../shared/dist/contracts/sandbox.js'

const live = { skip: process.env.CONSORS_TEST_CHROMIUM !== '1' && '需显式允许启动隔离浏览器', timeout: 45000 }
const origin = 'https://events.example.org'
const env = { CONSORS_DYNAMIC_ORIGINS: origin, CONSORS_EMPLOYEE_SANDBOX: '1' }
const lookup = async () => ['93.184.216.34']

// Use the shipped driver and real contexts. Supply only synthetic pages and
// keep a handle to check disconnection even if the service loses the ticket.
function driver(t, observe = () => {}) {
  const installed = engine(process.env)
  const browsers = []
  t.after(async () => {
    for (const browser of browsers) if (browser.isConnected()) await browser.close()
  })
  const load = () => ({
    path: installed.path,
    chromium: {
      async launch(options) {
        const browser = await installed.chromium.launch(options)
        browsers.push(browser)
        await observe(browser)
        return browser
      },
    },
  })
  return { load, browsers }
}

test('A162 · Chromium 匿名页运行脚本，登录表单在关闭后才请求本人接管', live, async (t) => {
  const { load, browsers } = driver(t)
  let html = '<body><p></p><script>document.querySelector("p").textContent=20+13</script>'
  const browser = createDynamic({
    env, load, dns: lookup,
    request(options, respond) {
      assert.equal(options.headers.Host, 'events.example.org')
      const res = Object.assign(Readable.from([Buffer.from(html)]), {
        statusCode: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, complete: true,
      })
      respond(res)
      return new EventEmitter()
    },
  })
  const run = createEmployeeSandbox({ browse: (cmd, signal) => browser(cmd, signal, true) })
  const input = {
    item: sandboxItems[0], args: { origin }, space: 'a'.repeat(64), env,
    taskId: 'work', root: 'work', company: 'shop', owner: 'lin', verify() {},
  }
  assert.match(JSON.parse(await run(input)).text, /33/)
  assert.equal(browsers[0].isConnected(), false)
  html = '<body>private-fixture<input type="password">'
  let calls = 0
  const result = await run({ ...input, requestTakeover() {
    assert.equal(browsers[1].isConnected(), false)
    calls++
  } })
  assert.equal(calls, 1)
  assert.match(result, /本人接管/)
  assert.doesNotMatch(result, /private-fixture|[a-f0-9]{48}/)
})

test('A164 · Chromium 启动中取消，返回时已断开且能重新开会话', live, async (t) => {
  const controller = new AbortController()
  let pid
  const { load, browsers } = driver(t, async (browser) => {
    if (controller.signal.aborted) return
    const session = await browser.newBrowserCDPSession()
    const { processInfo } = await session.send('SystemInfo.getProcessInfo')
    pid = processInfo.find((p) => p.type === 'browser').id
    await session.detach()
    controller.abort()
  })
  const run = createDynamic({ load, env: {} })
  const open = { action: 'open', site: 'demo', confirmed: true }
  await assert.rejects(run(open, controller.signal), /停止/)
  assert.equal(browsers[0].isConnected(), false)
  assert.ok(Number.isSafeInteger(pid) && pid > 0)
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
  const { session } = await run(open)
  assert.deepEqual(await run({ action: 'close', session, confirmed: true }), { closed: true })
  assert.equal(browsers[1].isConnected(), false)
})

test('A68 · 独立可见窗口只取一次同源 CSV，关闭后票据失效', live, async (t) => {
  const csv = '场次,余位\n上午,24'
  const { load, browsers } = driver(t, (browser) => {
    const create = browser.newContext.bind(browser)
    browser.newContext = async (options) => {
      const context = await create(options)
      const open = context.newPage.bind(context)
      context.newPage = async () => {
        const page = await open()
        // Install before navigating so no requests leave the fixture.
        await page.route('**/*', (route) => {
          if (route.request().url() !== origin + '/') return route.abort()
          return route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: '<a download="table.csv">导出</a><script>document.querySelector("a").href=' +
              'URL.createObjectURL(new Blob([' + JSON.stringify(csv) + '],{type:"text/csv"}))</script>',
          })
        })
        return page
      }
      return context
    }
  })
  const run = createWindow({ load, lookup, env: { CONSORS_WINDOW_ORIGINS: origin } })
  const base = { action: 'window', confirmed: true }
  const { ticket } = await run({ ...base, op: 'open', origin })
  const read = () => run({ ...base, op: 'receive', ticket })
  try {
    const page = browsers[0].contexts()[0].pages()[0]
    await page.getByText('导出').click({ timeout: 5000 })
    const deadline = Date.now() + 5000
    let result
    while (!result) {
      try {
        result = await read()
      } catch (error) {
        if (!error.message.includes('尚未收到') || Date.now() > deadline) throw error
        await pause(50)
      }
    }
    assert.equal(result.text, csv)
    await assert.rejects(read(), /尚未收到/)
  } finally {
    assert.deepEqual(await run({ ...base, op: 'close', ticket }), { closed: true })
  }
  assert.equal(browsers[0].isConnected(), false)
  await assert.rejects(read(), /关闭/)
})
