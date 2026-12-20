import { apply, parseArchive } from '../backend/dist/generated/workspace.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { createWindow } from '../backend/dist/modules/tools/window.js'
import { gatewayPage, config } from '../backend/dist/http/gateway.js'
import { run, wait, html } from './browser-fixture.mjs'

const origin = 'https://example.org'
const env = { CONSORS_WINDOW_ORIGINS: origin }
const cmd = (op, args = {}) => ({ action: 'window', op, ...args })
const open = cmd('open', { confirmed: true, origin })
const read = (ticket) => cmd('receive', { confirmed: true, ticket })
const close = (ticket) => cmd('close', { confirmed: true, ticket })
const text = '场次,余位\n上午,24\n下午,8'
function driver(onClose = () => {}) {
  const page = new EventEmitter()
  page.url = () => origin + '/events'
  page.goto = async (url) => assert.equal(url, origin + '/')
  const handlers = {}
  const browser = new EventEmitter()
  let launches = 0,
    closes = 0
  browser.close = async () => {
    closes++
    await onClose()
    page.removeAllListeners()
    browser.removeAllListeners()
  }
  browser.newContext = async (options) => {
    assert.equal(options.serviceWorkers, 'block')
    return {
      newPage: async () => page,
      on() {},
      route: async (_, fn) => {
        handlers.route = fn
      },
      routeWebSocket: async (_, fn) => {
        handlers.socket = fn
      },
    }
  }
  const load = () => ({
    chromium: {
      launch: async (opts) => {
        launches++
        assert.equal(opts.headless, false)
        assert.equal(opts.chromiumSandbox, true)
        assert.ok(opts.args.some((v) => v.includes('MAP example.org 93.184.216.34')))
        return browser
      },
    },
    path: '/test',
  })
  const handle = createWindow({ env, load, lookup: async () => ['93.184.216.34'] })
  const download = async (content = text, name = 'table.csv', url = origin + '/table.csv') => {
    let deleted = false
    await page.listeners('download')[0]({
      suggestedFilename: () => name,
      url: () => url,
      createReadStream: async () => Readable.from([Buffer.from(content)]),
      cancel: async () => {},
      delete: async () => {
        deleted = true
      },
    })
    assert.ok(deleted)
  }
  return { handle, download, handlers, launches: () => launches, closes: () => closes }
}

test('M49 · 关闭专用窗口失败不确认成功，旧票据不能重用', async () => {
  const d = driver(() => { throw Error('fixture') })
  const { ticket } = await d.handle(open)
  await assert.rejects(d.handle(close(ticket)), /无法确认专用窗口已关闭/)
  await assert.rejects(d.handle(read(ticket)), /关闭/)
  assert.equal(d.closes(), 1)
})

test('M49 · visible session requires a separate trusted site, explicit authorization and public DNS', async () => {
  const empty = createWindow({ env: { CONSORS_DYNAMIC_ORIGINS: origin } })
  assert.deepEqual(await empty(cmd('list')), { sites: [] })
  await assert.rejects(empty(open))
  const bad = createWindow({ env, lookup: async () => ['127.0.0.1'], load: () => assert.fail() })
  await assert.rejects(bad(open))
  const d = driver()
  for (const args of [
    { confirmed: false },
    { origin: 'https://other.example' },
    { password: 'abc' },
    { selector: 'input' },
    { path: '/tmp/table.csv' },
  ])
    await assert.rejects(d.handle({ ...open, ...args }))
  assert.equal(d.launches(), 0)
})

test('M49 · only the latest validated CSV is read once and the visible window is closed', async () => {
  const d = driver()
  const { ticket } = await d.handle(open)
  await assert.rejects(d.handle(open))
  const events = []
  for (const url of [origin + '/events', 'https://other.org/', 'http://127.0.0.1/']) {
    await d.handlers.route({
      request: () => ({ url: () => url }),
      continue: async () => events.push('pass'),
      abort: async () => events.push('deny'),
    })
  }
  assert.deepEqual(events, ['pass', 'deny', 'deny'])
  await assert.rejects(d.handle(read(ticket)))
  for (const values of [
    ['nonsense'],
    [text, 'not.csv.js'],
    [text, 'a.csv', 'https://other.org/a.csv'],
    ['a,b\n' + '0'.repeat(66000)],
  ]) {
    await d.download(...values)
    await assert.rejects(d.handle(read(ticket)))
  }
  await d.download()
  await assert.rejects(d.handle(read('different')))
  assert.deepEqual(await d.handle(read(ticket)), { text })
  await assert.rejects(d.handle(read(ticket)))
  await d.handle(close(ticket))
  await assert.rejects(d.handle(read(ticket)))
  assert.equal(d.closes(), 1)
})

test('M49 → 50 · pagehide clears the trusted window and preview, a new window transfers only chosen text', async (t) => {
  const d = driver()
  const closeRequests = []
  const ui = await run(t, undefined, {
    client: 'e'.repeat(48),
    html: gatewayPage(html, config({}, true), true),
    fetch: async (path, opts) => {
      if (path === '/api/duty') return Response.json({})
      if (path === '/api/workspace')
        return Response.json(apply(parseArchive(null), JSON.parse(opts.body).command))
      assert.equal(path, '/api/dynamic')
      const action = JSON.parse(opts.body)
      if (action.op === 'close') closeRequests.push(opts.keepalive)
      const result = await d.handle(action)
      if (action.op === 'close' && closeRequests.length === 2) return Response.json({})
      return Response.json(result)
    },
  })
  async function until(condition) {
    for (let n = 0; n < 150; n++) {
      if (condition()) return
      await wait()
    }
    assert.fail(ui.d.querySelector('.ws-body')?.textContent?.slice(0, 360))
  }
  await ui.click('经营工作台', 'nav button')
  ui.d.querySelector('[data-module="49"]').click()
  await until(() => ui.d.querySelector('.m49-assisted summary'))
  ui.d.querySelector('.m49-assisted summary').click()
  const btn = (s) =>
    ui.all('.m49-assisted button').find((b) => b.textContent.trim() === s && !b.disabled)
  const hit = async (s) => {
    await until(() => btn(s))
    btn(s).click()
  }
  await hit('读取可信站点')
  assert.equal(d.launches(), 0)
  await hit('确认访问并打开窗口')
  await until(() => btn('读取最近下载的 CSV'))
  await d.download()
  await hit('读取最近下载的 CSV')
  await until(() => ui.d.querySelector('.m49-assisted pre'))
  assert.equal(ui.d.querySelector('.m49-assisted pre').textContent, text)
  assert.equal(d.closes(), 0)
  // Navigating away can freeze a page without unmounting the React tree.
  ui.w.dispatchEvent(new ui.w.PageTransitionEvent('pagehide', { persisted: true }))
  await until(() => d.closes() && !ui.d.querySelector('.m49-assisted pre'))
  assert.equal(d.closes(), 1)
  assert.deepEqual(closeRequests, [true])
  assert.ok(!ui.d.querySelector('.m49-assisted pre') && !btn('转交已核对的 CSV'))
  ui.w.dispatchEvent(new ui.w.PageTransitionEvent('pageshow', { persisted: true }))
  await hit('确认访问并打开窗口')
  await until(() => btn('读取最近下载的 CSV'))
  await d.download()
  await hit('读取最近下载的 CSV')
  await hit('结束并清除会话')
  await until(() => ui.d.querySelector('.m49-assisted').textContent.includes('无法确认专用窗口已关闭'))
  assert.ok(!ui.d.querySelector('.m49-assisted pre') && !btn('转交已核对的 CSV'))
  await hit('确认访问并打开窗口')
  await until(() => btn('读取最近下载的 CSV'))
  await d.download()
  await hit('读取最近下载的 CSV')
  await hit('转交已核对的 CSV')
  await until(() => ui.d.querySelector('[aria-label="工作文件内容"]')?.value === text)
  assert.equal(d.closes(), 3)
  assert.doesNotMatch(JSON.stringify(ui.state()), /example\.org|table\.csv/)
})
