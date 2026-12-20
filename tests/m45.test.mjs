import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { load } from './load.mjs'
import { handleBrowser } from '../backend/dist/modules/tools/research.js'
import { EventEmitter } from 'node:events'

const m = await load('frontend/modules/tools/application/browser.ts')
const origin = 'https://events.example.org'
const root = origin + '/'
const fields =
  '<form action="/search"><label for="input">关键词</label><input id="input" name="q" value="不应转发"><label>语言<select name="lang"><option value="zh">中文</option><option value="en">英文</option></select></label></form>'
const query = origin + '/search?q=%E8%AE%BE%E8%AE%A1&lang=zh'
const csv = '"场次","展区","余位"\r\n"10:00","主展厅","24"\r\n"14:30","创意工坊","8"'
const parse = (body, url = root) => m.inspect({ kind: 'html', url, body }, [origin])
function documentFor(t) {
  const dom = new JSDOM('')
  globalThis.document = dom.window.document
  t.after(() => {
    dom.window.close()
    delete globalThis.document
  })
}

test('M45 · local run infers multilingual fields, follows a relevant link, and captures an exact table', (t) => {
  documentFor(t)
  const route = []
  let url = m.fair + '/'
  for (let n = 0; n < 3; n++) {
    const view = m.inspect(m.demo(url), [m.fair])
    route.push(url)
    const step = m.next(view, m.demoGoal, route)
    if (n === 0) {
      assert.equal(step.kind, 'search')
      assert.deepEqual(step.values, ['设计', 'zh'])
      url = step.url
    } else if (n === 1) {
      assert.equal(step.kind, 'link')
      assert.equal(step.link.label, '查看设计开放日')
      url = step.link.url
    } else {
      assert.equal(step.kind, 'extract')
      const result = m.extract(view, step.table, step.selected)
      assert.equal(result.body, csv)
      assert.match(result.summary, /场次 10:00，展区 主展厅，余位 24。/)
      assert.equal(
        m.extract(view, 0, [1]).body,
        csv
          .split('\r\n')
          .filter((_, i) => i !== 1)
          .join('\r\n'),
      )
      assert.equal(m.next(view, '下载参观指南', route).link.file, true)
    }
  }
  const form = parse(fields).forms[0]
  assert.equal(form.fields[0].label, '关键词')
  assert.deepEqual(m.inputs(form, '搜索「catalogue」，请选择英文'), ['catalogue', 'en'])
  assert.equal(m.submission(form, ['设计', 'zh'], root), query)
  assert.throws(() => m.submission(form, ['设计', 'xx'], root))
  assert.deepEqual(m.inputs(form, '整理这份资料'), ['', ''])
  assert.deepEqual(m.inputs(form, '使用邮箱搜索「设计」'), ['', ''])
  assert.equal(m.next(parse(fields + fields), m.demoGoal, [root]).kind, 'stop')
  assert.equal(m.next(parse(fields), m.demoGoal, [origin + '/intro', root]).kind, 'search')
})

test('M45 · a select option cannot supply a missing or unrelated search term', (t) => {
  documentFor(t)
  const page = parse(
    '<form action="/search"><select name="q"><option value="sales">表格</option></select></form>',
  )
  const form = page.forms[0]
  for (const goal of ['提取表格', '搜索「设计」，提取表格']) {
    assert.deepEqual(m.inputs(form, goal), [''])
    assert.equal(m.next(page, goal, [root]).kind, 'stop')
  }
  assert.deepEqual(m.inputs(form, '搜索「表格」'), ['sales'])
})

test('M45 · only visible same-origin query forms survive, never scripts, credentials or arbitrary parameters', (t) => {
  documentFor(t)
  const bad = [
    '<form method="post"><input name="q"></form>',
    '<form action="https://different.example.org/"><input name="q"></form>',
    '<form action="/search?lang=zh"><input name="q"></form>',
    '<form><input name="q"><input type="password" name="password"></form>',
    '<form><input name="q" type="password"></form>',
    '<form><input name="q" placeholder="口令"></form>',
    '<form><input name="q"><input type="hidden" name="lang" value="zh"></form>',
    '<form><input name="q"><button formaction="/submit">提交</button></form>',
    '<form><input name="q"><input name="q"></form>',
    '<form><input name="q"><div style="display:none"><input name="page"></div></form>',
    '<form><input name="q" readonly></form>',
    '<form><input name="q"><input name="unknown"></form>',
    '<form><input name="q"><input type="file" name="page"></form>',
    '<form><input name="q" autocomplete="one-time-code"></form>',
  ]
  for (const v of bad) {
    const p = parse('<p>资料</p>' + v)
    assert.equal(p.forms.length, 0, v)
  }
  const page = parse(
    '<main><script>throw Error("unexpected")</script><iframe src="ignored"></iframe><div hidden>忽略</div><p>开放日</p>' +
      '<a href="javascript:void(1)">无效</a><a href="//example.net/">站外</a><a href="/ok">正常</a><a href="/ok">重复</a></main>',
  )
  assert.deepEqual(page.links, [{ url: origin + '/ok', label: '正常', file: false }])
  assert.doesNotMatch(page.rows.join(''), /忽略|unexpected/)
  assert.equal(
    parse('<base href="https://other.example.com/"><p>公开</p>' + fields + '<a href="/ok">链接</a>')
      .links.length,
    0,
  )
  for (const value of [
    'user@abc.net',
    '密码',
    '13799998888',
    'https://abc.org',
    'sk-private',
    'token=abc',
    'abc\nabc',
  ]) {
    assert.throws(() => m.submission(parse(fields).forms[0], [value, 'zh'], root))
  }
  for (const url of [
    'http://events.example.org',
    'https://example.net',
    '/profile?auth=test',
    '/search?q=me%40ex.org',
    '/login',
    '/one%2520two',
    '/delete',
    '/path?lang=zh&lang=en',
  ]) {
    assert.equal(m.address(url, [origin], root), '', url)
  }
})

test('M45 · negative integers reach M44 intact while formula-like cells stay escaped', async (t) => {
  documentFor(t)
  const recipe = await load('shared/domain/tools/recipe.ts')
  const page = parse(
    '<table><tr><th>净变动</th><th>备注</th></tr>' +
      '<tr><td>-8</td><td>-8+9</td></tr><tr><td>24</td><td>+2</td></tr></table>',
  )
  const { body } = m.extract(page, 0, [0, 1])
  assert.match(body, /"'-8\+9"/)
  assert.match(body, /"'\+2"/)
  const columns = recipe.columns(body)
  assert.deepEqual(columns, [{ index: 0, name: '净变动', values: [-8, 24] }])
  assert.deepEqual(recipe.totals(columns[0].values), [2, 16, -8, 24])
})

test('M45 · form-free articles, conservative decisions, limits and formula-safe CSV', (t) => {
  documentFor(t)
  const mixed = parse('<p>信息</p><a href="/a">设计展会</a><a href="/b">设计展会</a>')
  assert.equal(m.next(mixed, '查找设计展会', [root]).kind, 'stop')
  assert.equal(m.next(mixed, '查找设计展会', [root, origin + '/a']).link.url, origin + '/b')
  assert.equal(
    m.next(mixed, '查找设计展会', [root, origin + '/a', 'b', 'c', 'd', 'e']).kind,
    'stop',
  )
  const p = parse(
    '<title>演出指南</title><main><p>周末入场</p><p>展厅开门时间为上午10点</p>' +
      '<table><tr><th>列1</th><th>列2</th></tr><tr><td>=SUM(A1)</td><td>甲,"乙"</td></tr><tr><td>@test</td><td>＋2</td></tr></table></main>',
  )
  assert.equal(m.next(p, '提取开门时间', [root]).table, -1)
  assert.equal(m.extract(p, -1, [1]).body, '演出指南\n' + root + '\n\n[2] 展厅开门时间为上午10点')
  assert.equal(
    m.extract(p, 0, [1, 0]).body,
    '"列1","列2"\r\n"\'=SUM(A1)","甲,""乙"""\r\n"\'@test","\'＋2"',
  )
  assert.throws(() => m.extract(p, 0, []))
  assert.throws(() => m.extract(p, 0, [6]))
  assert.throws(() => m.inspect({ kind: 'html', body: '<p>网页</p>', url: root }, [origin], true))
  assert.throws(() => m.inspect({ kind: 'text', body: 'a\0b', url: root }, [origin], true))
  assert.throws(() => parse('x'.repeat(524289)))
  assert.throws(() => parse('<b></b>'.repeat(12001)))
  assert.equal(parse('<p>开门</p>'.repeat(200)).rows.length, 120)
  assert.equal(
    parse('<p>表格</p><table><tr><td colspan="2">无法对齐</td></tr></table>').limited,
    true,
  )
  const attachment = m.inspect(m.demo(m.fair + '/guide.txt'), [m.fair], true)
  assert.match(m.extract(attachment, -2, []).body, /一层大厅/)
})

const panel = await build({
  stdin: {
    loader: 'tsx',
    resolveDir: process.cwd(),
    contents: `
    import {createRoot} from 'react-dom/client'
    import Panel from './frontend/modules/tools/views/BrowserPanel'
    const root=createRoot(document.querySelector('main'))
    window.switchCompany=(id='alpha')=>root.render(<Panel c={{id}} duty={window.online?{}:undefined}
       canWrite={()=>!window.stale} share={(...args)=>window.handoffs.push(args)}/>)
    window.switchCompany()`,
  },
  bundle: true,
  write: false,
  format: 'iife',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})

async function fixture(t, fetch) {
  const errors = [],
    downloads = []
  const dom = new JSDOM('<meta name="consors-duty" data-token="page"><main></main>', {
    url: 'https://offline.invalid/',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  Object.assign(w, {
    online: !!fetch,
    handoffs: [],
    AbortController,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    Blob,
    fetch: fetch || (() => assert.fail('Unexpected network access')),
  })
  w.URL.createObjectURL = (blob) => {
    downloads.push({ blob })
    return 'blob:demo'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () {
    downloads.at(-1).name = this.download
  }
  w.eval(panel.outputFiles[0].text)
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  const get = (s) => d.querySelector(s)
  const button = (name) =>
    [...d.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    )
  const has = (text) => d.body.textContent.includes(text)
  async function until(fn) {
    for (let i = 0; i < 200; i++) {
      if (fn()) return
      await wait(12)
    }
    assert.fail(d.body.textContent.slice(0, 500) + ' ' + fn + ' ' + errors.join(','))
  }
  async function click(name) {
    await until(() => button(name) && !button(name).disabled)
    button(name).click()
    await wait(20)
  }
  async function edit(label, value) {
    const input = get('[aria-label="' + label + '"]')
    assert.ok(input, label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value)
    input.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait(18)
  }
  await until(() => button('按目标执行'))
  return { get, button, has, until, click, edit, w, downloads }
}

test('M45 · offline panel offers no fictitious pages or runnable defaults', async (t) => {
  const { get, button } = await fixture(t)
  assert.ok(!button('会展演练'))
  assert.equal(get('[aria-label="浏览目标"]').value, '')
  assert.ok(button('按目标执行').disabled)
})

test('M45 · approved page pauses at form, resets edited approvals and hands off only selected data with parent trace', async (t) => {
  const { get, click, edit, button, has, w, downloads } = await fixture(t, async (_, opt) => {
    const req = JSON.parse(opt.body)
    if (req.action === 'origins') return Response.json({ origins: [origin] })
    assert.equal(req.confirmed, true)
    const copy = m.demo(req.url.replace(origin, m.fair))
    return Response.json({ ...copy, url: req.url })
  })
  await click('读取允许的站点')
  await click('预览访问')
  await click('确认读取一次')
  await edit('浏览目标', m.demoGoal)
  await click('按目标执行')
  assert.equal(get('[aria-label="关键词"]').value, '设计')
  assert.ok(has('q = 设计') && has('lang = zh'))
  assert.equal(downloads.length, 0)
  await edit('关键词', '手工')
  assert.ok(!button('确认提交一次'))
  await click('按目标执行')
  await click('确认提交一次')
  await click('确认读取一次')
  assert.equal(get('.m45-review pre').textContent, csv)
  assert.equal(downloads.length, 0)
  assert.equal(w.handoffs.length, 0)
  await click('确认下载 CSV')
  assert.equal(downloads[0].name, '网页表格.csv')
  assert.equal(await downloads[0].blob.text(), csv)
  assert.equal(button('确认下载 CSV'), undefined)
  await click('预览所选 2 行')
  await click('转交代码运行')
  const [id, name, body, goal, , parent] = w.handoffs[0]
  assert.equal(id, 44)
  assert.equal(name, '网页表格.csv')
  assert.equal(body, csv)
  assert.match(goal, /汇总/)
  assert.ok(parent)
  const events = w.localStorage.getItem('consors:trace:v1:alpha')
  assert.doesNotMatch(events, /设计|fair\.example|主展厅/)
  assert.ok(JSON.parse(events).every((e) => e.module === 45))
  assert.ok(JSON.parse(events).some((e) => e.step === '提取表格' && e.run === parent))
  await click('参观指南')
  await click('确认读取一次')
  assert.match(get('.m45-review pre').textContent, /一层大厅/)
  await click('确认下载 TXT')
  assert.equal(downloads[1].name, '网页附件.txt')
  await click('返回上页副本')
  assert.ok(has('创意工坊'))
  await click('查看执行观测')
  assert.deepEqual(Array.from(w.handoffs[1]), [47, '执行链路', parent])
})

test('M45 · controlled service uses the M36 gateway for each approved GET only and never posts page markup', async (t) => {
  const visits = [],
    calls = []
  const pages = new Map([
    [root, fields + '<script>window.bad=1</script><img src="/tracker"><p>展览</p>'],
    [query, '<p><a href="/meet">查看设计开放日</a></p>'],
    [
      origin + '/meet',
      '<h1>设计开放日</h1><table><tr><th>场次</th><th>余位</th></tr><tr><td>9点</td><td>42</td></tr></table>',
    ],
  ])
  const bridge = async (path, options) => {
    assert.equal(path, '/api/browser')
    assert.equal(options.headers['X-Consors'], 'page')
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    const data = JSON.parse(options.body)
    calls.push(data)
    const result = await handleBrowser(data, options.signal, {
      env: { CONSORS_BROWSER_ORIGINS: origin },
      dns: async () => ['93.184.216.34'],
      request: (opts, deliver) => {
        assert.equal(opts.headers.Host, 'events.example.org')
        assert.equal(opts.hostname, '93.184.216.34')
        const url = origin + opts.path
        visits.push(url)
        assert.ok(pages.has(url))
        const response = Object.assign(new EventEmitter(), {
          headers: { 'content-type': 'text/html' },
          statusCode: 200,
          complete: true,
        })
        queueMicrotask(() => {
          deliver(response)
          response.emit('data', Buffer.from(pages.get(url)))
          response.emit('end')
        })
        return new EventEmitter()
      },
    })
    return Response.json(result)
  }
  const { click, edit, w, get, button } = await fixture(t, bridge)
  assert.equal(calls.length, 0)
  await click('读取允许的站点')
  await click('预览访问')
  assert.equal(visits.length, 0)
  await click('确认读取一次')
  assert.deepEqual(visits, [root])
  assert.equal(w.bad, undefined)
  assert.equal(get('img,script,iframe'), null)
  await edit('浏览目标', m.demoGoal)
  await click('按目标执行')
  assert.equal(visits.length, 1)
  await click('确认提交一次')
  assert.deepEqual(visits, [root, query])
  assert.ok(button('确认读取一次'))
  await click('确认读取一次')
  assert.deepEqual(visits, [root, query, origin + '/meet'])
  assert.match(get('.m45-review pre').textContent, /42/)
  await click('转交自主规划')
  assert.equal(w.handoffs[0][0], 43)
  assert.match(w.handoffs[0][2], /余位 42/)
  assert.match(w.handoffs[0][3], /要点和关键数字/)
  assert.match(w.handoffs[0][2], /^设计开放日\nhttps:\/\/events.example.org\/meet/)
  assert.doesNotMatch(JSON.stringify(calls), /不应转发|主展厅|余位|设计开放日/)
})

test('M45 · aborted reads, stale copies and mismatched receipts never replace the current page', async (t) => {
  let finish
  const { click, button, w, has } = await fixture(t, async (_, opt) => {
    if (JSON.parse(opt.body).action === 'origins') return Response.json({ origins: [origin] })
    return new Promise(
      (resolve) =>
        (finish = (url) => resolve(Response.json({ url, kind: 'text', body: '不应出现' }))),
    )
  })
  await click('读取允许的站点')
  await click('预览访问')
  await click('确认读取一次')
  await click('停止等待')
  finish(root)
  await wait(20)
  assert.ok(!has('不应出现'))
  await click('预览访问')
  await click('确认读取一次')
  finish(root + 'unexpected')
  await wait(25)
  assert.ok(!has('不应出现') && has('地址不匹配'))
  await click('预览访问')
  await click('确认读取一次')
  w.stale = true
  finish(root)
  await wait(25)
  assert.ok(!has('不应出现') && has('公司状态已更改'))
  w.stale = false
  await click('预览访问')
  await click('确认读取一次')
  w.switchCompany('beta')
  await wait(20)
  finish(root)
  await wait(20)
  assert.ok(!has('不应出现') && button('按目标执行'))
})
