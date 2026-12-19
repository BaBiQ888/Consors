import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'
import { readFileSync } from 'node:fs'
import { renderIndex } from '../scripts/design-index.mjs'

test('设计手册 · 断网可读，按编号、源文件、业务域和验收进度切换', (t) => {
  const failures = []
  const console = new VirtualConsole()
  console.on('jsdomError', (err) => failures.push(err.message))
  const { window } = new JSDOM(renderIndex(), {
    runScripts: 'dangerously',
    url: 'file:///Consors.html#M68',
    virtualConsole: console,
  })
  t.after(() => window.close())
  const { document } = window
  const get = (selector) => document.querySelector(selector)
  const list = () => [...document.querySelectorAll('#list button')]
  const data = JSON.parse(readFileSync('specs/catalog.json', 'utf8'))
  const all = Object.keys(data.modules)
  assert.deepEqual(failures, [])
  assert.equal(list().length, all.length)
  assert.match(get('h1').textContent, /^M68\D/)
  assert.equal(document.querySelectorAll('[src],link').length, 0)
  for (const id of all) {
    const m = data.modules[id]
    const query = get('#q')
    query.value = id
    query.dispatchEvent(new window.Event('input'))
    assert.equal(list().length, 1, id)
    assert.ok(get('h1').textContent.endsWith(m.title))
    assert.equal(document.querySelectorAll('article').length, m.criteria.length)
    assert.match(get('#detail').textContent, /关键流程与设计取舍/)
    assert.match(
      get('#detail').textContent,
      /node --test --test-concurrency=1 --test-name-pattern=/,
    )
    assert.doesNotMatch(get('#detail').textContent, /node --test tests\//)
    for (const a of m.criteria)
      assert.ok(get('#detail').textContent.includes(data.evidence[a].condition), a)
    for (const f of [...m.tests, ...m.files]) assert.ok(get('#detail').textContent.includes(f), f)
  }
  const search = (term) => {
    get('#q').value = term
    get('#q').dispatchEvent(new window.Event('input'))
  }
  search('M01')
  assert.equal(get('.id').textContent, 'M1')
  search('A90')
  assert.equal(get('.id').textContent, 'M71')
  search('shared/domain/platform/persistentWorkspace-store.ts')
  assert.ok(list().some((b) => b.firstChild.textContent === 'M50'))
  search('does-not-exist')
  assert.equal(list().length, 0)
  assert.match(get('#detail').textContent, /没有匹配/)
  get('#reset').click()
  get('#todo').click()
  assert.equal(list().length, all.filter((k) => data.modules[k].state !== '本机通过').length)
  const filter = get('#domain')
  filter.value = data.modules[list()[0].firstChild.textContent].domain
  filter.dispatchEvent(new window.Event('change'))
  assert.ok(list().every((b) => data.modules[b.firstChild.textContent].domain === filter.value))
  const jump = get('.jump')
  const target = jump.textContent.split(' ')[0]
  jump.click()
  assert.equal(get('[aria-current]').firstChild.textContent, target)
  assert.equal(list().length, all.length)
  assert.deepEqual(failures, [])
})

test('离线手册 · 按分层查源码、反向引用、跳转设计并返回总表', (t) => {
  const failures = []
  const console = new VirtualConsole()
  console.on('jsdomError', (err) => failures.push(err.message))
  const { window } = new JSDOM(renderIndex(), {
    runScripts: 'dangerously',
    url: 'file:///Consors.html',
    virtualConsole: console,
  })
  t.after(() => window.close())
  const get = (s) => window.document.querySelector(s)
  assert.match(get('h1').textContent, /前后端如何协作/)
  const input = get('#detail input')
  input.value = 'employees/application/scheduler'
  input.dispatchEvent(new window.Event('input'))
  const link = get('.codeLink')
  assert.ok(link.textContent.endsWith('scheduler.ts'))
  link.click()
  assert.match(get('#detail').textContent, /哪些文件引用/)
  assert.match(get('#detail').textContent, /M68/)
  get('.links .jump').click()
  assert.equal(get('#catalog').getAttribute('aria-pressed'), 'true')
  assert.match(get('#detail').textContent, /实现分层/)
  get('#architecture').click()
  get('#list .layer:nth-child(2)').click()
  assert.match(get('#detail').textContent, /应用外壳/)
  const sdk = [...window.document.querySelectorAll('#list .layer')]
    .find((button) => button.textContent.includes('开放平台 · 客户端'))
  sdk.click()
  assert.ok(get('#detail').textContent.includes('sdk/consors.mjs'))
  get('#detail .codeLink').click()
  assert.ok(get('#detail').textContent.includes('examples/open-work.mjs'))
  assert.match(get('#detail').textContent, /M86/)
  assert.deepEqual(failures, [])
})

test('离线手册 · 会话与服务性能可切换样本并跳转到模块和实现', (t) => {
  const errors = []
  const { window } = new JSDOM(renderIndex(), {
    runScripts: 'dangerously',
    url: 'file:///Consors.html',
    virtualConsole: new VirtualConsole().on('jsdomError', (err) => errors.push(err.message)),
  })
  t.after(() => window.close())
  const get = (selector) => window.document.querySelector(selector)
  const guide = () => get('#sessionGuide')
  const choices = () => guide().querySelectorAll('[aria-pressed]')
  assert.match(guide().textContent, /本机合成样本/)
  assert.match(guide().textContent, /16 人.*10240 轮.*并发峰值8.*结束时排队0/)
  assert.match(guide().textContent, /965801 B.*303 B.*167 B.*2429 B/)
  choices()[1].click()
  assert.equal(choices()[1].getAttribute('aria-pressed'), 'true')
  assert.match(guide().textContent, /2762815 B.*97 B.*440 B.*149 B/)
  assert.doesNotMatch(guide().textContent, /965801 B/)
  choices()[2].click()
  assert.match(guide().textContent, /20 条.*2883 B.*50 条.*64 KiB/)
  assert.match(guide().textContent, /12288 轮/)
  choices()[0].click()
  assert.match(guide().textContent, /965801 B/)
  assert.match(guide().textContent, /docs\/architecture\/unified-sessions\.md/)
  assert.match(guide().textContent, /不自动同步到服务版/)
  for (const id of ['M2', 'M3', 'M4', 'M16', 'M68', 'M72', 'M73', 'M74', 'M75', 'M76', 'M77', 'M78', 'M79', 'M80', 'M81', 'M82', 'M83', 'M84', 'M85', 'M86', 'M87', 'M88', 'M89', 'M90', 'M91', 'M92', 'M93', 'M94', 'M95', 'M96', 'M97', 'M98', 'M99', 'M100', 'M50']) {
    guide().querySelector('summary').click()
    const link = [...guide().querySelectorAll('.jump')].find((b) =>
      b.textContent.startsWith(id + ' '),
    )
    link.click()
    assert.equal(window.location.hash, '#' + id)
    assert.ok(get('h1').textContent.startsWith(id))
    get('#architecture').click()
  }
  guide().querySelector('summary').click()
  const file = [...guide().querySelectorAll('.codeLink')].find((b) =>
    b.textContent.endsWith('SessionNotice.tsx'),
  )
  file.click()
  assert.match(get('#detail').textContent, /SessionNotice\.tsx/)
  assert.match(get('#detail').textContent, /哪些文件引用了它/)
  assert.equal(window.document.querySelectorAll('[src],link').length, 0)
  assert.deepEqual(errors, [])
})
