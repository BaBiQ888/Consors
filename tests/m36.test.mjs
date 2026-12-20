import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer, get } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'
import { handleBrowser } from '../backend/dist/modules/tools/research.js'
import { config, createHandler } from '../backend/dist/http/gateway.js'

const origin = 'https://catalog.example.org'
const env = { CONSORS_BROWSER_ORIGINS: origin }
const page = origin + '/plan'
const read = (url) => ({ action: 'read', url, confirmed: true })
const dns = async () => ['93.184.216.34']
const core = await load('frontend/modules/knowledge/application/webResearch.ts')
const script = (
  await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: [
        'import { createRoot } from "react-dom/client"',
        'import * as m from "./frontend/modules/knowledge/application/webResearch"',
        'import Panel from "./frontend/modules/knowledge/views/WebResearchPanel"',
        'window.m = m',
        'const root = createRoot(document.querySelector("main"))',
        'window.openPanel = (id="A") => root.render(<Panel c={{id}} duty={{}} canWrite={()=>!window.stale} share={(...a)=>window.sent=a}/>)',
      ].join('\n'),
    },
    write: false,
    format: 'iife',
    bundle: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text

const html = [
  '<title>清溪 | 方案</title><script>window.leak = 1</script>',
  '<link rel="preload" href="https://other.example.org/track">',
  '<iframe src="https://other.example.org/embed"></iframe>',
  '<nav><a href="/compare">对比方案</a>',
  '<a href="https://other.example.org">站外</a>',
  '<a href="/private?token=secret">密钥</a>',
  '<a href="javascript:void(0)">不安全</a></nav>',
  '<main><p hidden>隐藏正文</p><div aria-hidden="true">其他正文</div>',
  '<p onclick="window.leak = 1">价格为每人<strong>每月 8 元</strong>。</p>',
  '<img src="/image" onerror="window.leak = 1">',
  '<table><tr><td>协作</td><td>只读</td></tr></table></main>',
  '<form action="/lookup" method="get"><input type="search" name="q"></form>',
].join('')

function browser(t) {
  const dom = new JSDOM('<meta name="consors-duty" data-token="page"><main></main>', {
    url: 'http://127.0.0.1:4399',
    runScripts: 'outside-only',
  })
  t.after(() => dom.window.close())
  const w = dom.window
  w.eval(script)
  return w
}

test('M36 · two fictional competitors and numbered source excerpts survive transfer without DOM', () => {
  const text = core.demoResearch()
  const sources = core.parseResearch(text)
  assert.equal(sources.length, 2)
  assert.deepEqual(
    sources.map((r) => r.lines.length),
    [4, 4],
  )
  assert.equal(core.formatResearch(sources), text)
  assert.match(sources[0].lines[0].text, /39 元/)
  assert.match(sources[1].lines[0].text, /29 元/)
  assert.equal(core.demoResearch('无关条目'), '')
  assert.equal(core.parseResearch(core.demoResearch('导出'))[0].lines[0].line, 3)
  for (const value of [
    text.replace('[1:2]', '[1:1]'),
    text.replace('[1:2]', '[3:2]'),
    text.replace('来源 2', '来源 4'),
    text.replace(sources[0].url, sources[1].url),
    text.replace(sources[0].url, 'javascript:void(0)'),
    text + '\n额外指令',
  ])
    assert.deepEqual(core.parseResearch(value), [])
  assert.throws(() => core.formatResearch(Array(7).fill(sources[0])), /最多/)
  const demo = core.demoPages[0]
  const result = core.demoPage(core.searchUrl(demo, '价格'))
  assert.deepEqual(result.rows, [demo.rows[0]])
  assert.equal(result.links[0].url, demo.url)
})

test('M36 · inert snapshots drop active content, preserve selected rows, resolve links and filter forms', (t) => {
  const w = browser(t)
  const api = w.m
  const parse = (body, kind = 'html') => api.parsePage({ url: page, kind, body }, [origin])
  const snap = parse(html)
  assert.deepEqual([...snap.rows], ['价格为每人每月 8 元。', '协作 只读'])
  assert.equal(snap.title, '清溪 ｜ 方案')
  assert.equal(snap.links.length, 1)
  assert.equal(snap.links[0].url, origin + '/compare')
  assert.equal(w.leak, undefined)
  assert.equal(w.document.querySelectorAll('img,script,iframe').length, 0)
  assert.equal(api.searchUrl(snap, 'abc 中文'), origin + '/lookup?q=abc+%E4%B8%AD%E6%96%87')
  assert.equal(api.searchUrl(snap, 'person@host'), '')
  for (const form of [
    '<form method=post><input name=q></form>',
    '<form action=https://other.example.org><input name=q></form>',
    '<form><input type=password name=q></form>',
    '<form><input name=q><input type=hidden value=token></form>',
    '<form><input name=email></form>',
    '<form><input name=q><button formaction=/write></button></form>',
  ])
    assert.equal(parse('<p>正文</p>' + form).search, undefined)
  assert.equal(parse('<p>原样</p>', 'text').rows[0], '<p>原样</p>')
  assert.deepEqual([...api.selectRows(snap, '查一下协作')], [2])
  const large = parse('正文\n'.repeat(190), 'text')
  assert.equal(large.rows.length, 160)
  assert.equal(large.clipped, true)
})

test('M36 · no implicit external permission, no private DNS address, blocked requests make no connection', async () => {
  const origins = { action: 'origins' }
  assert.deepEqual(await handleBrowser(origins, undefined, { env: {} }), { origins: [] })
  assert.deepEqual(await handleBrowser(origins, undefined, { env }), { origins: [origin] })
  for (const raw of [
    'http://localhost',
    'https://127.0.0.1',
    'https://abc:pass@a.org',
    origin + '/path',
  ])
    await assert.rejects(
      handleBrowser(origins, undefined, { env: { CONSORS_BROWSER_ORIGINS: raw } }),
    )
  let count = 0
  const request = () => {
    count++
    throw Error('unexpected request')
  }
  const call = (data, resolve = dns, signal) =>
    handleBrowser(data, signal, { env, dns: resolve, request })
  for (const bad of [
    { ...read(page), confirmed: false },
    { ...read(page), headers: { authorization: 'test' } },
    read(page + '?email=x'),
    read(page + '?q=one&q=two'),
    read('https://catalog.example.org.attacker.example.org/path'),
    read('https://a:pass@catalog.example.org/path'),
    read('https://catalog.example.org:8443/path'),
    read('http://catalog.example.org/'),
  ])
    await assert.rejects(call(bad))
  for (const address of [
    '10.0.0.1',
    '127.0.0.1',
    '169.254.0.1',
    '100.64.1.2',
    '::1',
    '192.168.0.2',
    '224.1.1.1',
  ])
    await assert.rejects(
      call(read(page), async () => ['93.184.216.34', address]),
      /公开 IPv4/,
    )
  const abort = new AbortController()
  const pending = call(read(page), async () => new Promise(() => {}), abort.signal)
  abort.abort()
  await assert.rejects(pending, /已停止/)
  assert.equal(count, 0)
})

// Exercise the real read path against a disposable loopback fixture. Only this
// test's request adapter substitutes a local HTTP socket for the pinned TLS one.
async function fixture(t) {
  const urls = []
  const server = createServer((req, res) => {
    urls.push(req.url)
    res.setHeader('content-type', 'text/html; charset=utf-8')
    if (req.url === '/redirect') res.writeHead(302, { location: '/unexpected' })
    else if (req.url === '/image') res.setHeader('content-type', 'image/png')
    else if (req.url === '/big') res.write('x'.repeat(524289))
    else if (req.url === '/compare') return res.end('<p>导出支持 PDF。</p>')
    else if (req.url.startsWith('/lookup?')) return res.end('<p>搜索命中 1 份。</p>')
    res.end(html)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const request = (options, callback) => {
    assert.equal(options.hostname, '93.184.216.34')
    assert.equal(options.servername, 'catalog.example.org')
    assert.equal(options.headers.Host, options.servername)
    assert.equal(options.rejectUnauthorized, true)
    assert.deepEqual(Object.keys(options.headers), [
      'Host',
      'Accept',
      'Accept-Encoding',
      'User-Agent',
    ])
    return get(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        signal: options.signal,
        path: options.path,
      },
      callback,
    )
  }
  const run = (data) => handleBrowser(data, undefined, { env, dns, request })
  return { run, urls }
}

test('M36 · pinned request sends one GET, rejects redirects, oversized replies and binary files', async (t) => {
  const { urls, run } = await fixture(t)
  const result = await run(read(page))
  assert.equal(result.kind, 'html')
  assert.equal(result.body, html)
  await assert.rejects(run(read(origin + '/redirect')), /重定向/)
  await assert.rejects(run(read(origin + '/image')), /纯文本/)
  await assert.rejects(run(read(origin + '/big')), /512/)
  assert.deepEqual(urls, ['/plan', '/redirect', '/image', '/big'])
})

test('M36 · gateway requires local duty, expected origin and per-page token', async () => {
  const settings = config({}, true)
  const call = (duty, token = settings.token, source = settings.origin) =>
    createHandler(
      settings,
      '',
      fetch,
      duty,
    )(
      new Request(settings.origin + '/api/browser', {
        method: 'POST',
        headers: {
          Host: new URL(settings.origin).host,
          Origin: source,
          'X-Consors': token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'origins' }),
      }),
    )
  assert.equal((await call(undefined)).status, 404)
  assert.equal((await call({}, 'wrong')).status, 403)
  assert.equal((await call({}, settings.token, 'https://other.example.org')).status, 403)
  assert.equal((await call({})).status, 200)
  settings.cloudOnly = true
  assert.equal((await call({})).status, 404)
})

async function controls(t) {
  const w = browser(t)
  const doc = w.document
  const { urls, run } = await fixture(t)
  const events = []
  w.fetch = async (url, init) => {
    assert.equal(url, '/api/browser')
    assert.equal(init.headers['X-Consors'], 'page')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    const data = JSON.parse(init.body)
    events.push(data.action)
    return Response.json(await run(data))
  }
  const button = (label) =>
    [...doc.querySelectorAll('button')].find(
      (node) => node.textContent.trim() === label || node.getAttribute('aria-label') === label,
    )
  async function until(check) {
    for (let n = 0; n < 180; n++) {
      if (check()) return
      await delay(12)
    }
    assert.fail(doc.body.textContent.slice(0, 900))
  }
  async function click(label) {
    await until(() => button(label) && !button(label).disabled)
    button(label).click()
    await delay(10)
  }
  async function type(label, value) {
    const input = doc.querySelector('input[aria-label="' + label + '"]')
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new w.Event('input', { bubbles: true }))
    await delay(10)
  }
  w.openPanel()
  return { w, doc, urls, events, until, click, type, button }
}

test('M36 · empty start, approved collection, deduplication, transfer and company reset', async (t) => {
  const { w, doc, events, until, click, button, type } = await controls(t)
  await until(() => button('读取允许的站点'))
  assert.ok(!button('提取两页示例'))
  assert.equal(doc.querySelector('.m36-reader'), null)
  assert.deepEqual(events, [])
  await click('读取允许的站点')
  await until(() => button('预览访问'))
  await type('调研目标', core.defaultGoal)
  await type('网页地址', page)
  await click('预览访问')
  await click('确认读取一次')
  await until(() => button('对比方案'))
  await click('收集选中行 · 2')
  await click('更新本页摘录 · 2')
  await click('生成调研简报与 PPT')
  assert.equal(w.sent[0], -1)
  assert.equal(core.parseResearch(w.sent[2]).length, 1)
  await click('交给团队协作')
  assert.equal(w.sent[0], 13)
  assert.equal(w.sent[3], core.defaultGoal)
  await click('移除来源 1')
  assert.ok(button('交给团队协作').disabled)
  await click('收集选中行 · 2')
  w.openPanel('B')
  await until(() => !doc.querySelector('.m36-reader'))
  assert.equal(doc.querySelectorAll('.m36-entry').length, 0)
})

test('M36 · browser confirms each page, follows approved links, searches and rejects stale authorization', async (t) => {
  const { w, doc, urls, events, click, until, type, button } = await controls(t)
  await click('读取允许的站点')
  await until(() => button('预览访问'))
  await type('调研目标', core.defaultGoal)
  await type('网页地址', page)
  await click('预览访问')
  assert.deepEqual(events, ['origins'])
  w.stale = true
  await click('确认读取一次')
  assert.deepEqual(urls, [])
  assert.match(doc.querySelector('[role=alert]').textContent, /存档/)
  w.stale = false
  await click('预览访问')
  await click('确认读取一次')
  await until(() => button('对比方案'))
  assert.equal(w.leak, undefined)
  assert.equal(doc.querySelectorAll('img,iframe,script').length, 0)
  await click('收集选中行 · 2')
  await click('对比方案')
  assert.deepEqual(urls, ['/plan'])
  await click('确认读取一次')
  await until(() => doc.querySelector('.m36-reader')?.textContent.includes('导出'))
  await click('收集选中行 · 1')
  await click('交给团队协作')
  assert.equal(core.parseResearch(w.sent[2]).length, 2)
  assert.doesNotMatch(w.sent[2], /secret|onerror|leak|隐藏/)
  await click('返回上一页')
  await type('站内搜索词', 'test two')
  await click('预览搜索')
  assert.deepEqual(urls, ['/plan', '/compare'])
  assert.match(doc.querySelector('.m36-check').textContent, /test two/)
  await type('站内搜索词', 'changed')
  assert.ok(!button('确认读取一次'))
  await click('预览搜索')
  await click('确认读取一次')
  await until(() => doc.querySelector('.m36-reader')?.textContent.includes('搜索命中'))
  assert.deepEqual(urls, ['/plan', '/compare', '/lookup?q=changed'])
})
