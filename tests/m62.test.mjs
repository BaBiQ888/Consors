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
      "import {installDesktopClient} from './frontend/infrastructure/transport/desktop'",
      "import {connect} from './desktop/web/workspace'",
      "import {storeKey} from './shared/domain/office/model'",
      "window.storeKey = storeKey",
      "window.mount = async () => {",
      "  if (window.__TAURI__) {",
      "    const client = await connect({state:'new', sets:[]}, message => window.failure = message)",
      "    installDesktopClient(client)",
      "    window.archive = client.workspace",
      "  }",
      "  createRoot(document.querySelector('main')).render(<Panel navigate={id=>window.opened.push(id)} />)",
      "}",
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
async function panel(t, url, { updates = false, broken = false, invoke } = {}) {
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
  if (invoke) w.__TAURI__ = { core: { invoke } }
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone })
  w.eval(script.outputFiles[0].text)
  await w.mount()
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
  await until(() => invoke ? w.document.body.textContent.includes('构建 115') : button('前往桌面操作'))
  return { w, body: w.document.body, calls, opened, button, until, press }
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

test('M115 桌面设置仅在同意后检查，取消安装后仍能读写，绑定中只传当前修订', async t => {
  let automatic = false, phase = 'idle', sent, binding
  const updates = []
  const invoke = async (name, args) => {
    if (name === 'desktop_window') return true
    if (name === 'desktop_alerts') return 'off'
    if (name === 'office') {
      const { input } = args.request
      if (input.op === 'link') return binding = { client: input.client, id: 'a'.repeat(32), revision: 'b'.repeat(32) }
      if (input.op === 'commit') return { revision: 'd'.repeat(32) }
      throw Error('unexpected workspace operation')
    }
    assert.equal(name, 'desktop_update')
    updates.push(args.action)
    if (args.action === 'install') {
      sent = { ...args.binding }
      return { cancelled: true }
    }
    assert.equal(args.binding, undefined)
    if (args.action === 'enable') { automatic = true; phase = 'checking' }
    if (args.action === 'cancel') phase = 'idle'
    if (args.action === 'check') phase = 'ready'
    return { phase, automatic, build: 115, version: '0.100.3', nextBuild: 116 }
  }
  const { w, body, button, press, until } = await panel(t, 'http://tauri.localhost/', { invoke })
  assert.deepEqual(updates, ['status'])
  const checkbox = body.querySelector('input[type=checkbox]')
  assert.equal(checkbox.checked, false)
  checkbox.click()
  await press('取消')
  await press('检查并下载')
  assert.match(body.textContent, /0.100.3（构建 116）/)
  await press('备份并重启更新…')
  await until(() => body.textContent.includes('已取消安装'))
  assert.deepEqual(sent, { ...binding })
  assert.equal(w.failure, undefined)
  w.archive.inspect()
  const key = w.storeKey
  const raw = w.localStorage.getItem(key) + ' '
  w.localStorage.setItem(key, raw)
  w.archive.saved(raw)
  await w.archive.flush()
  assert.ok(button('备份并重启更新…'))
  await press('备份并重启更新…')
  assert.equal(sent.revision, 'd'.repeat(32))
  assert.deepEqual(updates, ['status', 'enable', 'cancel', 'check', 'install', 'install'])
})
