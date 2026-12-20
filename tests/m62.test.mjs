import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { settings62 } from '../scripts/build-mac.mjs'

const html = '<meta name="consors-version" content="0.62.0">'
const feed = 'https://updates.example.invalid/v1/feed.json'
const key = '11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo='
test('M62 · runtime-only build reads the page version and disables network updates by default', () => {
  const info = settings62([], html)
  assert.equal(info.version, '0.62.0')
  assert.equal(info.feed, '')
  assert.equal(info.key, '')
  assert.match(info.dest, /Consors-v0\.62\.0\.app$/)
  assert.notEqual(info.hash, settings62([], html + 'changed').hash)
  assert.throws(() => settings62(['--out', '/tmp/abc'], html))
  assert.throws(() => settings62(['--out', 'a.app', '--out', 'b.app'], html))
  assert.throws(() => settings62([], html.replace('0.62.0', '0.062.0')))
  assert.throws(() => settings62([], html.replace('0.62.0', 'q <zzz>')))
})
test('M62 · update configuration requires an exact HTTPS source and a fixed public key', () => {
  const cfg = (url, base64) => settings62(['--feed', url, '--public-key', base64], html)
  assert.equal(cfg(feed, key).key, key)
  assert.throws(() => settings62(['--feed', feed], html))
  assert.throws(() => settings62(['--public-key', key], html))
  for (const url of [
    'http://update.invalid/test.json',
    'file:///tmp/a.json',
    'https://login@example.invalid/a.json',
    'https://example.invalid/dir/../b.json',
    'https://example.invalid/a.json?b=2',
    'https://example.invalid/a.pkg',
  ])
    assert.throws(() => cfg(url, key))
  for (const bad of ['bad', Buffer.alloc(32).toString('base64'), key.slice(0, -1), key + '='])
    assert.throws(() => cfg(feed, bad))
})

const script = await build({
  stdin: {
    contents: [
      "import {createRoot} from 'react-dom/client'",
      "import Panel from './frontend/modules/office/views/MacHostPanel'",
      "createRoot(document.querySelector('main')).render(<Panel navigate={id=>window.opened.push(id)} />)",
    ].join('\n'),
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  format: 'iife',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
async function panel(t, url, { updates = false, broken = false } = {}) {
  const errors = [],
    calls = [],
    opened = []
  const dom = new JSDOM(html + '<main></main>', {
    url,
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  t.after(() => {
    dom.window.close()
    assert.deepEqual(errors, [])
  })
  const { window: w } = dom
  let notifications = false
  w.opened = opened
  w.fetch = () => assert.fail('unexpected connection')
  w.webkit = {
    messageHandlers: {
      consors: {
        postMessage: async (op) => {
          calls.push(op)
          if (op === 'notifications') notifications = !notifications
          return { version: broken ? '0.1.0' : '0.62.0', notifications, updates }
        },
      },
    },
  }
  w.eval(script.outputFiles[0].text)
  const until = async (fn) => {
    for (let i = 0; i < 150; i++) {
      const v = fn()
      if (v) return v
      await wait(10)
    }
    assert.fail(w.document.body.textContent)
  }
  const button = (name) =>
    [...w.document.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  async function press(name) {
    ;(
      await until(() => {
        const b = button(name)
        return b && !b.disabled && b
      })
    ).click()
    await wait(10)
  }
  await until(() => button('前往桌面操作'))
  return { body: w.document.body, calls, opened, button, until, press }
}
test('M62 · a local service or web origin never receives a desktop command, even with a bridge object', async (t) => {
  const { body, calls, opened, press, button } = await panel(t, 'http://127.0.0.1:4399/')
  assert.match(body.textContent, /没有原生客户端权限/)
  assert.ok(!button('开启未读提醒'))
  await press('前往桌面操作')
  await press('查看分布式调度')
  await press('前往消息中心')
  assert.deepEqual(opened, [58, 60, 42])
  assert.deepEqual(calls, [])
})
test('M62 · version mismatch blocks native controls', async (t) => {
  const { body, button, until, calls } = await panel(
    t,
    'file:///Applications/Consors.app/Contents/Resources/Consors.html',
    { broken: true },
  )
  await until(() => body.querySelector('[role=alert]'))
  assert.ok(!button('检查更新'))
  assert.deepEqual(calls, ['status'])
})
test('M62 · native controls require opt-in and never send company data or paths', async (t) => {
  const { calls, button, until, press } = await panel(t, 'file:///tmp/Consors.html')
  await until(() => button('开启未读提醒'))
  assert.deepEqual(calls, ['status'])
  assert.ok(button('检查更新').disabled)
  assert.equal(button('发送测试提醒'), undefined)
  await press('开启未读提醒')
  assert.ok(button('关闭未读提醒'))
  await press('关闭未读提醒')
  await press('连接本机服务')
  await press('收起到菜单栏')
  assert.deepEqual(calls, ['status', 'notifications', 'notifications', 'service', 'hide'])
  assert.equal(button('发送测试提醒'), undefined)
})
test('M62 · configured builds offer the signed channel without accepting a URL from the page', async (t) => {
  const { press, calls } = await panel(t, 'file:///tmp/Consors.html', { updates: true })
  await press('检查更新')
  assert.deepEqual(calls, ['status', 'update'])
})
