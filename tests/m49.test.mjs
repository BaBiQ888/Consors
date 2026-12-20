import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { EventEmitter } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { createDynamic, selfTest } from '../backend/dist/modules/tools/browser.js'
import { load } from './load.mjs'

const api = await load('frontend/modules/tools/application/dynamicBrowser.ts')
const csv = '场次,展区,余位\n10:00,主展厅,24\n14:30,创意工坊,8'
const open = { action: 'open', confirmed: true, site: 'demo' }
const origin = 'https://events.example.org'
const live = { ...open, site: origin + '/' }

test('M49 · canonical CSV and data-only downloads reject malformed rows and injected formulas', () => {
  assert.deepEqual(api.demo49(), {
    name: '开放日场次.csv',
    text: csv,
    goal: '汇总余位并把已核对的结果交给模型决策。',
  })
  assert.equal(api.parse49('\ufeff' + csv.replaceAll('\n', '\r\n') + '\r\n'), csv)
  for (const bad of [
    '',
    'a,b,c',
    csv + '\n25:00,大厅,19',
    csv + '\n10:30,=A1,45',
    csv + '\n10:30,大厅,-1',
    csv.replace('主展厅', '<script>'),
    csv + '\n00:00,附件,0'.repeat(30),
  ])
    assert.throws(() => api.parse49(bad))
  const receipt = {
    kind: 'demo',
    logged: true,
    session: 'a'.repeat(48),
    rows: [['10:00', '主展厅', '24']],
  }
  assert.throws(() => api.inspect49({ ...receipt, csv }, 'demo'))
  assert.throws(() => api.inspect49({ ...receipt, session: 'oops' }, 'demo'))
  assert.throws(() => api.inspect49(receipt, live.site))
  assert.throws(() =>
    api.inspect49({ ...receipt, kind: 'web', origin: 'https://other.org' }, live.site),
  )
})

// Exercise the exact HTML delivered to Chromium and its actual DOM handlers.
// The browser transport here is a test double. The standalone self-test runs
// the very same command sequence with the real Playwright engine.
function transport() {
  const state = { browsers: 0, closed: 0, downloads: 0, uploads: 0, options: [] }
  const load = () => ({
    path: '/test-browser',
    chromium: {
      launch: async (options) => {
        state.browsers++
        state.options.push(options)
        let route, dom, url, download, save
        async function navigate(target) {
          url = target
          let payload
          await route({
            request: () => ({
              method: () => 'GET',
              url: () => url,
              resourceType: () => 'document',
            }),
            fulfill: async (data) => {
              payload = data
            },
            abort: async () => {},
          })
          if (!payload) throw Error('blocked')
          const session = dom ? { ...dom.window.sessionStorage } : {}
          dom?.window.close()
          dom = new JSDOM(String(payload.body), {
            url,
            runScripts: 'dangerously',
            pretendToBeVisual: true,
            beforeParse(w) {
              Object.assign(w.sessionStorage, session)
              w.Blob = Blob
              w.URL.createObjectURL = (file) => {
                download = file
                return 'blob:test'
              }
              w.URL.revokeObjectURL = () => {}
              w.HTMLAnchorElement.prototype.click = function () {
                state.downloads++
                save({
                  suggestedFilename: () => this.download,
                  createReadStream: async () => [Buffer.from(await download.text())],
                  delete: async () => {
                    download = undefined
                  },
                })
              }
            },
          })
        }
        const page = {
          goto: navigate,
          reload: () => navigate(url),
          url: () => url,
          on() {},
          waitForEvent: (event) => {
            assert.equal(event, 'download')
            return new Promise((resolve) => {
              save = resolve
            })
          },
          waitForFunction: async (_, text) => {
            await sleep(1)
            assert.equal(dom.window.sessionStorage.sheet, text)
          },
          title: () => dom.window.document.title,
          locator: (selector) => {
            const d = dom.window.document
            const first = d.querySelector(selector)
            const all = [...d.querySelectorAll(selector)]
            return {
              fill: (value) => {
                first.value = value
              },
              click: () => first.click(),
              count: () => all.length,
              waitFor: () => assert.ok(first),
              isVisible: () => !!first && !first.hidden,
              evaluateAll: (fn) => fn(all),
              innerText: () => first.textContent,
              elementHandles: () => [],
              setInputFiles: async (file) => {
                state.uploads++
                assert.equal(file.name, 'sessions.csv')
                first.onchange({ target: { files: [new Blob([file.buffer])] } })
              },
            }
          },
        }
        const ctx = {
          setDefaultTimeout() {},
          routeWebSocket() {},
          on() {},
          route: (_, handler) => {
            state.route = route = handler
          },
          newPage: () => page,
        }
        return {
          newContext(opts) {
            assert.equal(opts.serviceWorkers, 'block')
            return ctx
          },
          close: async () => {
            state.closed++
            dom?.window.close()
          },
        }
      },
    },
  })
  return { load, state }
}
test('M49 · isolated document actually submits forms, preserves session on reload and processes uploaded and downloaded bytes', async () => {
  const { load, state } = transport()
  const run = createDynamic({ load })
  assert.equal(await selfTest(run), csv)
  assert.equal(state.browsers, 2)
  assert.equal(state.closed, 2)
  assert.equal(state.downloads, 2)
  assert.equal(state.uploads, 1)
  assert.ok(
    state.options.every((o) => o.chromiumSandbox && o.headless && !('CONSORS_API_KEY' in o.env)),
  )
})
test('M49 · one-use sessions, browser limits and strict action schemas reject stale operations', async () => {
  const { load, state } = transport()
  const run = createDynamic({ load })
  const a = await run(open),
    b = await run(open)
  await assert.rejects(run(open), /已满/)
  const login = { action: 'login', confirmed: true, session: a.session }
  for (const extras of [
    { confirmed: false },
    { path: 'x' },
    { script: 'alert(1)' },
    { selector: 'button' },
    { action: 'search', query: 'x', index: 0 },
    { action: 'upload', text: 'not csv' },
  ])
    await assert.rejects(run({ ...login, ...extras }))
  const pending = run(login)
  await assert.rejects(run(login), /过期/)
  const done = await pending
  assert.equal(done.logged, true)
  assert.notEqual(done.session, a.session)
  const other = await run({ action: 'reload', confirmed: true, session: b.session })
  assert.equal(other.logged, false)
  await assert.rejects(run({ action: 'csv', confirmed: true, session: other.session }), /先登录/)
  await run({ action: 'close', session: done.session, confirmed: true })
  assert.equal(state.closed, 2)
})
test('M49 · deny unapproved or private targets and unknown fields before any network activity', async () => {
  const { load, state } = transport()
  const env = { CONSORS_DYNAMIC_ORIGINS: origin }
  let network = 0
  const run = createDynamic({
    env,
    load,
    dns: async () => ['93.184.216.34', '192.168.0.2'],
    request: () => {
      network++
    },
  })
  for (const site of [
    'file:///a',
    'https://other.org/',
    origin + ':8443/',
    origin + '/token?password=123',
    'http://127.0.0.1/',
    'https://guest@events.example.org/',
  ])
    await assert.rejects(run({ ...live, site }))
  for (const cmd of [
    { ...open, confirmed: false },
    { ...open, code: 'return 1' },
    { action: 'status', env: {} },
  ])
    await assert.rejects(run(cmd))
  assert.equal(state.browsers, 0)
  await assert.rejects(run(live), /公开/)
  assert.equal(network, 0)
  assert.equal(state.closed, 1)
})
test('M49 · dynamic site loads via the pinned GET relay, no cookies, cross-origin navigation, POST or file access', async () => {
  const { load, state } = transport()
  const log = []
  const run = createDynamic({
    env: { CONSORS_DYNAMIC_ORIGINS: origin },
    load,
    dns: async () => ['93.184.216.34'],
    request: (opts, respond) => {
      log.push(opts)
      queueMicrotask(() => {
        const res = Object.assign(new EventEmitter(), {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          complete: true,
        })
        respond(res)
        res.emit(
          'data',
          Buffer.from(
            '<body><b></b><script>document.querySelector("b").textContent="JS 计算结果 "+(21+9)</script>',
          ),
        )
        res.emit('end')
      })
      return new EventEmitter()
    },
  })
  const page = await run(live)
  assert.match(page.text, /JS 计算结果 30/)
  assert.equal(log[0].hostname, '93.184.216.34')
  assert.equal(log[0].headers.Host, 'events.example.org')
  assert.equal(log[0].headers.Cookie, undefined)
  for (const [method, url] of [
    ['GET', 'https://untrusted.org/'],
    ['POST', live.site],
    ['GET', 'file:///a'],
  ]) {
    let refused = false
    await state.route({
      request: () => ({ method: () => method, url: () => url, resourceType: () => 'xhr' }),
      abort: async () => {
        refused = true
      },
    })
    assert.ok(refused)
  }
  assert.equal(log.length, 1)
  await run({ action: 'close', session: page.session, confirmed: true })
})
test('M49 · 启动时取消要等浏览器关闭，关闭失败不能回报已关闭', async () => {
  const launch = Promise.withResolvers()
  const closed = Promise.withResolvers()
  const run = createDynamic({ load: () => ({ chromium: { launch: () => launch.promise } }) })
  const controller = new AbortController()
  let finished = false, closes = 0
  const pending = run(open, controller.signal).finally(() => { finished = true })
  const result = assert.rejects(pending, /停止/)
  controller.abort()
  await sleep(0)
  assert.equal(finished, false)
  launch.resolve({ close: () => { closes++; return closed.promise } })
  await sleep(0)
  assert.equal(finished, false)
  assert.equal(closes, 1)
  closed.resolve()
  await result
  assert.equal(closes, 1)

  const fail = createDynamic({ load: () => ({ chromium: { launch: async () => ({
    newContext: async () => { throw Error('fixture') },
    close: async () => { throw Error('fixture') },
  }) } }) })
  await assert.rejects(fail(open), /无法确认浏览器已关闭/)
})

test('M49 · cancellations and idle expiry release isolated resources without exposing launch logs', async () => {
  const { load, state } = transport()
  const run = createDynamic({ load, ttl: 35 })
  const a = await run(open)
  await sleep(70)
  await assert.rejects(run({ action: 'login', session: a.session, confirmed: true }), /过期/)
  assert.equal(state.closed, 1)
  const controller = new AbortController()
  const pending = run(open, controller.signal)
  controller.abort()
  await assert.rejects(pending, /停止/)
  await sleep(15)
  assert.equal(state.closed, 2)
  const bad = createDynamic({
    load: () => ({
      chromium: {
        launch: async () => {
          throw Error('SECRET_PROVIDER_KEY')
        },
      },
    }),
  })
  await assert.rejects(
    bad(open),
    (e) => !e.message.includes('SECRET') && /启动失败/.test(e.message),
  )
})

const bundle = await build({
  stdin: {
    loader: 'tsx',
    resolveDir: process.cwd(),
    contents:
      "import {createRoot} from 'react-dom/client';import Panel from './frontend/modules/tools/views/DynamicBrowserPanel';const root=createRoot(document.querySelector('main')); window.mount=(id='alpha')=>root.render(<Panel c={{id}} duty={window.online?{}:undefined} share={(...args)=>window.shares.push(args)} canWrite={()=>!window.stale}/>);window.mount()",
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
})
async function fixture(t, bridge) {
  const errors = [],
    downloads = [],
    calls = []
  const dom = new JSDOM('<meta name="consors-duty" data-token="page"><main></main>', {
    url: 'https://office.invalid/',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  Object.assign(w, {
    online: !!bridge,
    shares: [],
    AbortController,
    AbortSignal,
    Blob,
    fetch: async (path, opts) => {
      assert.ok(bridge)
      assert.equal(path, '/api/dynamic')
      assert.equal(opts.headers['X-Consors'], 'page')
      assert.equal(opts.credentials, 'omit')
      assert.equal(opts.redirect, 'error')
      const data = JSON.parse(opts.body)
      calls.push(data)
      return Response.json(await bridge(data, opts.signal))
    },
  })
  w.URL.createObjectURL = (blob) => {
    downloads.push({ blob })
    return 'blob:demo'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () {
    downloads.at(-1).name = this.download
  }
  w.eval(bundle.outputFiles[0].text)
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  const get = (s) => d.querySelector(s)
  const button = (name) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const wait = async (condition) => {
    for (let i = 0; i < 200; i++) {
      if (condition()) return
      await sleep(12)
    }
    assert.fail(String(condition) + ' ' + d.body.textContent.slice(0, 650) + ' ' + errors.join())
  }
  const click = async (label) => {
    await wait(() => button(label) && !button(label).disabled)
    button(label).click()
    await sleep(15)
  }
  await wait(() => get('.m49-hero'))
  return { w, d, downloads, calls, get, click, button, wait }
}
test('M49 · offline starts empty with no simulated session, form or downloads', async (t) => {
  const { get, d, calls, downloads, button } = await fixture(t)
  assert.doesNotMatch(d.body.textContent, /演练|示例/)
  assert.equal(button('检查 Playwright'), undefined)
  assert.equal(get('input[type=file]'), null)
  assert.deepEqual(calls, [])
  assert.deepEqual(downloads, [])
})
test('M49 · checked CSV can be processed by the decision module', async () => {
  const { name, text, goal } = api.csv49(api.upload49)
  const { runDecision } = await load('frontend/modules/employees/application/decisions.ts')
  const draft = await runDecision({ name, text, goal }, { approved: true })
  assert.equal(draft.status, 'done')
  assert.match(draft.text, /场次,展区,余位〔第 1 行〕/)
  assert.match(draft.text, /09:00,路演厅,16〔第 2 行〕/)
  assert.match(draft.text, /13:00,体验区,9〔第 3 行〕/)
  const full = [api.header49, ...Array.from({ length: 30 }, (_, i) => '10:00,展区' + i + ',8')]
  const first = await runDecision({ name, text: full.join('\n'), goal }, { approved: true, rounds: 1 })
  assert.equal(first.status, 'paused')
  assert.equal(first.steps[0].lines.length, 24)
  const next = await runDecision(
    { name, text: full.join('\n'), goal },
    { approved: true, resume: first },
  )
  assert.equal(next.status, 'done')
  assert.equal(next.text.split('\n').length, 31)
  const invalid = await runDecision(
    { name, text: api.header49 + '\n10:00,空展区,', goal },
    { approved: true },
  )
  assert.equal(invalid.status, 'blocked')
})
test('M49 · approved site, text download, explicit handoff and session release on company change', async (t) => {
  const session = 'a'.repeat(48)
  const { w, button, calls, downloads, click, wait } = await fixture(t, async (cmd) => {
    if (cmd.action === 'status') return { ready: true, origins: [origin] }
    assert.equal(cmd.confirmed, true)
    if (cmd.action === 'close') return { closed: true }
    return {
      session,
      kind: 'web',
      origin,
      url: origin + '/',
      title: '场次',
      text: cmd.action === 'open' ? '活动列表' : '主展厅 10:00',
      labels: [{ label: '查看详情', kind: 'click' }],
    }
  })
  await click('检查 Playwright')
  await click('预览访问')
  assert.equal(calls.length, 1)
  await click('确认操作一次')
  await click('点击 · 查看详情')
  assert.equal(calls.length, 2)
  await click('取消操作')
  await click('点击 · 查看详情')
  await click('确认操作一次')
  assert.equal(calls[2].session, session)
  assert.equal(calls[2].index, 0)
  assert.equal(downloads.length, 0)
  await click('下载 TXT')
  assert.equal(downloads[0].name, '动态页面摘录.txt')
  assert.equal(await downloads[0].blob.text(), '主展厅 10:00')
  await click('转交工作区')
  assert.deepEqual(Array.from(w.shares[0]).slice(0, 3), [50, '动态页面摘录.txt', '主展厅 10:00'])
  assert.ok(w.shares[0][5])
  await click('转交模型决策')
  assert.equal(w.shares[1][0], 48)
  assert.equal(w.shares[1][2], '主展厅 10:00')
  assert.doesNotMatch(w.localStorage.getItem('consors:trace:v1:alpha'), /主展厅|events\.example/)
  w.mount('other')
  await wait(() => calls.at(-1).action === 'close')
  assert.equal(calls.at(-1).session, session)
  assert.equal(button('下载 TXT'), undefined)
})
test('M49 · stop discards a late browser session, external action requires explicit confirmation', async (t) => {
  let resolve
  const { button, click, calls, wait } = await fixture(t, async (cmd) => {
    if (cmd.action === 'status') return { ready: true, origins: [origin] }
    if (cmd.action === 'close') return { closed: true }
    return new Promise((r) => {
      resolve = r
    })
  })
  await click('检查 Playwright')
  await click('预览访问')
  assert.equal(calls.length, 1)
  await click('确认操作一次')
  await click('停止等待')
  resolve({
    kind: 'web',
    text: '迟到结果',
    title: 'title',
    labels: [],
    origin,
    session: 'b'.repeat(48),
  })
  await wait(() => calls.length === 3)
  assert.equal(calls[2].action, 'close')
  assert.equal(button('下载 TXT'), undefined)
})
