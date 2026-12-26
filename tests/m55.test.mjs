import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'
import { definePlugin, formatPlugin, parsePlugin, runPlugin } from '../shared/plugins/m55-sdk.mjs'

const { examplePlugin, transformPluginText, openPluginCenter, pluginStoreKey } = await load('frontend/modules/tools/application/plugins.ts')
const { trialInput } = await load('frontend/application/pipeline.ts')
const demo = await readFile('shared/plugins/m55-aftercare.json', 'utf8')
const aftercare = parsePlugin(demo)
const thirdParty = definePlugin({
  api: 1,
  id: 'studio.dispatch',
  name: '发货备忘',
  version: '1.2.0',
  permissions: ['selection.read'],
  steps: [
    { op: 'keepAny', words: ['发货', '.*'] },
    { op: 'excludeAny', words: ['作废'] },
    { op: 'unique' },
    { op: 'limit', count: 2 },
  ],
  tests: [
    {
      input: '其他\n周二发货\n作废发货\n周二发货\n周三发货\n周四发货',
      expected: '周二发货\n周三发货',
    },
  ],
})
function storage() {
  const data = new Map()
  const store = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  }
  return { store, open: (company = 'alpha') => openPluginCenter(company, store) }
}
test('M55 · portable self-tested SDK and the bundled offline pipeline preserve terms and restrictions', () => {
  assert.equal(formatPlugin(aftercare), examplePlugin)
  const facts = aftercare.tests[0].expected
  assert.equal(transformPluginText(trialInput.text), facts)
  assert.equal(transformPluginText(facts), facts)
  const source = '  发货地 A  \r\n\r\n发货地 A\r作废发货\n测试.*\n其他\n发货地 B'
  assert.deepEqual(runPlugin(parsePlugin(formatPlugin(thirdParty)), source), {
    text: '  发货地 A  \n测试.*',
    lines: [1, 5],
    inputCount: 6,
  })
  assert.equal(
    transformPluginText('机器试音\n包邮换货，需在到货后 48 小时内提出。\n仅定制商品不支持退款。'),
    '包邮换货，需在到货后 48 小时内提出。\n仅定制商品不支持退款。',
  )
  assert.equal(transformPluginText('无关广告'), '')
  assert.throws(() => transformPluginText('   '), /非空/)
  assert.throws(() => transformPluginText('a'.repeat(64001)), /64000/)
})
test('M55 · malformed, over-budget, executable and over-privileged packages are rejected before installation', () => {
  const { open } = storage()
  const bad = [
    '{',
    '{"__proto__":{}}',
    '[]',
    'x'.repeat(16385),
    '画'.repeat(5600),
    ...[
      { id: '../../tmp/a' },
      { name: 'abc\u202Etxt' },
      { api: 2 },
      { version: '01.2.3' },
      { version: '1.0.0-js' },
      { script: 'alert()' },
      { steps: [{ op: 'fetch', url: 'https://invalid.example' }] },
      { steps: [{ op: 'unique', path: '/tmp/secret' }] },
      { steps: [{ op: 'keepAny', words: ['退货'], callback: '() => 0' }] },
      { steps: [{ op: 'limit', count: 1.5 }] },
      { steps: [{ op: 'limit', count: -1 }] },
      { steps: Array(13).fill({ op: 'unique' }) },
      { steps: [{ op: 'keepAny', words: [] }] },
      { tests: [] },
      { tests: [{ input: '退款', expected: '错误' }] },
      { permissions: [] },
      { permissions: ['result.transfer'] },
      { permissions: ['selection.read', 'selection.read'] },
      { permissions: ['selection.read', 'file.read'] },
      { permissions: ['selection.read', 'network'] },
    ].map((extra) => JSON.stringify({ ...aftercare, ...extra })),
  ]
  for (const invalid of bad) assert.throws(() => open().inspect(invalid))
  assert.equal(open().entries.length, 0)
  assert.throws(() => open().authorize(aftercare.id, '退款', true), /未安装/)
})

test('M55 · a third-party plugin is scoped to the company and needs version and single-run consent', () => {
  const { open, store } = storage(),
    id = thirdParty.id
  const install = open().inspect(formatPlugin(thirdParty))
  assert.equal(install.mode, '安装')
  assert.throws(() => install.confirm(false), /同意/)
  install.plugin.permissions.push('result.transfer')
  install.confirm(true)
  assert.equal(open('beta').entries.length, 0)
  assert.equal(open().exportPlugin(id), formatPlugin(thirdParty))
  const center = open(),
    text = '第三方资料\n本周六发货'
  assert.throws(() => center.authorize(id, text, 1), /授权/)
  const execute = center.authorize(id, text, true)
  const result = execute()
  assert.equal(result.text, '本周六发货')
  assert.throws(() => execute(), /已使用/)
  assert.throws(() => result.release('result.transfer'), /未授权/)
  assert.throws(() => result.release('result.download'), /未授权/)
  assert.doesNotMatch(store.getItem(pluginStoreKey('alpha')), /第三方资料|本周六发货/)
  const upgraded = { ...thirdParty, version: '1.10.0', permissions: aftercare.permissions }
  const update = center.inspect(formatPlugin(upgraded))
  assert.equal(update.mode, '升级')
  assert.deepEqual(update.added, ['result.transfer', 'result.download'])
  assert.throws(() => update.confirm(false), /同意/)
  assert.equal(center.entries[0].plugin.version, '1.2.0')
  const pending = center.authorize(id, text, true)
  update.confirm(true)
  assert.throws(() => pending(), /状态已变更/)
  assert.throws(() => center.change(id, 'remove'), /状态已变更/)
  assert.throws(() => open().inspect(formatPlugin(thirdParty)), /降级/)
  assert.throws(() => open().inspect(formatPlugin({ ...upgraded, name: '内容偷换' })), /同版本/)
  const permitted = open().authorize(id, text, true)()
  assert.equal(permitted.release('result.transfer'), '本周六发货')
  assert.equal(permitted.release('result.download'), '本周六发货')
  open().change(id, 'disable')
  assert.throws(() => permitted.release('result.transfer'), /状态已变更/)
  open().inspect(formatPlugin(upgraded)).confirm(true)
  assert.throws(() => open().authorize(id, text, true), /停用/)
  open().change(id, 'enable')
  const next = open().authorize(id, text, true)
  open().change(id, 'revoke')
  assert.throws(() => next(), /状态已变更/)
  assert.throws(() => open().change(id, 'enable'), /重新检查/)
  assert.throws(() => open().authorize(id, text, true), /撤权/)
  const review = open().inspect(open().exportPlugin(id))
  assert.equal(review.mode, '重新授权')
  assert.throws(() => review.confirm(false), /同意/)
  review.confirm(true)
  assert.equal(open().authorize(id, text, true)().text, '本周六发货')
  const empty = open().authorize(id, '无命中', true)()
  assert.throws(() => empty.release('result.download'), /为空/)
  open().change(id, 'remove')
  assert.equal(open().entries.length, 0)
  assert.throws(() => open().exportPlugin(id), /未安装/)
})
test('M55 · damaged storage and failed writes grant no permission', () => {
  const { open, store } = storage()
  store.setItem = () => {
    throw Error('quota')
  }
  assert.throws(() => open().inspect(demo).confirm(true), /未保存/)
  assert.equal(open().entries.length, 0)
  store.getItem = () => '{"items":[]}'
  assert.throws(() => open(), /损坏/)
})

const script = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: [
      "import {createRoot} from 'react-dom/client'",
      "import Panel from './frontend/modules/tools/views/PluginsPanel'",
      "import {trace,readTrace} from './frontend/modules/quality/application/trace'",
      "const root=createRoot(document.querySelector('main'))",
      'Object.assign(window,{trace,readTrace,end:()=>root.unmount()})',
      "window.render=(seed)=>root.render(<Panel c={{id:'alpha'}} seed={seed} share={(...args)=>window.shared=args} canWrite={()=>!window.outdated}/>)",
    ].join('\n'),
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
})
function page(t) {
  const errors = [],
    downloads = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://test.invalid/',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  Object.assign(w, {
    Blob,
    TextEncoder,
    TextDecoder,
    structuredClone,
    fetch: () => errors.push('network'),
  })
  w.URL.createObjectURL = (b) => {
    downloads.push(b)
    return 'blob:local'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = () => {}
  w.eval(script.outputFiles[0].text)
  t.after(() => {
    w.end()
    w.close()
    assert.deepEqual(errors, [])
  })
  const get = (s) => d.querySelector(s)
  const control = (name) =>
    [...d.querySelectorAll('button')].find((button) => button.textContent.trim() === name) ||
    get('[aria-label="' + name + '"]')
  async function until(fn) {
    for (let i = 0; i < 120; i++) {
      if (fn()) return
      await wait(10)
    }
    assert.fail('未出现预期界面：' + d.body.textContent)
  }
  async function click(...names) {
    for (const name of names) {
      await until(() => control(name) && !control(name).disabled)
      control(name).click()
      await wait(5)
    }
  }
  async function type(name, text) {
    const area = control(name)
    Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value').set.call(area, text)
    area.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait(5)
  }
  return { w, get, control, until, click, type, downloads }
}

test('M55 · UI accepts M53 user data, invalidates stale consent, emits a private trace and transfers only exact rows to M56', async (t) => {
  const { w, get, control, click, type, downloads } = page(t)
  w.trace('alpha', {
    module: 53,
    run: 'previous',
    step: '压缩上下文',
    status: 'done',
    start: 10,
    end: 15,
  })
  const selected =
    '我的合同，仅供此处使用。\n签收后 15 日内可退货。\n耳机刻字定制不可退款。\n签收后 15 日内可退货。'
  const expected = '签收后 15 日内可退货。\n耳机刻字定制不可退款。'
  w.render({ name: '用户文档', text: selected, goal: '找售后例外', parentRun: 'previous' })
  await click('检查「售后条款筛选」')
  assert.equal(control('选定文本').value, selected)
  assert.ok(control('确认安装').disabled)
  await click('同意本版权限')
  await type('插件清单', '{}')
  assert.equal(control('确认安装'), null)
  await click('检查「售后条款筛选」', '同意本版权限', '确认安装')
  assert.ok(control('运行插件').disabled)
  await click('授权本次插件')
  await type('选定文本', selected + '\n无关项目')
  assert.ok(control('运行插件').disabled)
  await click('授权本次插件', '运行插件')
  assert.equal(get('.m55-output').textContent, expected)
  assert.ok(control('运行插件').disabled)
  assert.equal(downloads.length, 0)
  await click('导出插件', '下载结果', '转交可视化工作流')
  assert.equal(await downloads[0].text(), examplePlugin)
  assert.equal(await downloads[1].text(), expected)
  const traces = w.readTrace('alpha')
  assert.equal(traces.at(-1).module, 55)
  assert.equal(traces.at(-1).parent, 'previous')
  assert.deepEqual(Array.from(w.shared), [
    56,
    '用户文档',
    expected,
    '找售后例外',
    undefined,
    traces.at(-1).run,
  ])
  assert.doesNotMatch(JSON.stringify(w.localStorage), /用户文档|15 日内|找售后例外|我的合同/)
  await click('停用插件')
  assert.equal(control('转交可视化工作流'), null)
  await click('启用插件', '授权本次插件')
  w.outdated = true
  await click('运行插件')
  assert.match(get('[role="alert"]').textContent, /只读/)
  assert.equal(w.readTrace('alpha').length, traces.length)
  w.outdated = false
  await click(
    '撤销权限',
    '重新授权',
    '检查插件',
    '同意本版权限',
    '确认重新授权',
    '卸载插件',
    '确认卸载',
  )
  assert.equal(control('导出插件'), null)
})
test('M55 · third-party file import, restricted output, upgrade and external revocation in the panel', async (t) => {
  const { w, get, control, until, click, type } = page(t)
  w.render({ name: '发货清单', text: '周二发货\n广告\n周三发货' })
  await until(() => control('插件 JSON 文件'))
  const file = control('插件 JSON 文件')
  Object.defineProperty(file, 'files', {
    value: [new w.File([formatPlugin(thirdParty)], 'studio.json')],
  })
  file.dispatchEvent(new w.Event('change', { bubbles: true }))
  await click('检查插件', '同意本版权限', '确认安装', '授权本次插件', '运行插件')
  assert.equal(get('.m55-output').textContent, '周二发货\n周三发货')
  assert.equal(control('下载结果'), null)
  assert.equal(control('转交可视化工作流'), null)
  await click('粘贴 JSON')
  await type(
    '插件清单',
    formatPlugin({ ...thirdParty, version: '2.0.0', permissions: aftercare.permissions }),
  )
  await click('检查插件')
  assert.ok(control('确认升级').disabled)
  await click('同意本版权限', '确认升级', '授权本次插件', '运行插件')
  openPluginCenter('alpha', w.localStorage).change(thirdParty.id, 'revoke')
  await click('转交可视化工作流')
  assert.equal(w.shared, undefined)
  assert.match(get('[role="alert"]').textContent, /状态已变更/)
  w.dispatchEvent(new w.StorageEvent('storage', { key: pluginStoreKey('alpha') }))
  await until(() => control('重新授权'))
  assert.equal(control('运行插件'), null)
})

test('M55 · oversized handoffs remain local and no-match results cannot be released', async (t) => {
  const { w, control, click, type, downloads } = page(t)
  const text = '退款' + '限'.repeat(23999)
  w.render({ name: '长文', text })
  await click('检查「售后条款筛选」', '同意本版权限', '确认安装', '授权本次插件', '运行插件')
  assert.ok(control('转交可视化工作流').disabled)
  await click('下载结果')
  assert.equal(await downloads[0].text(), text)
  await type('选定文本', '试听区每周清洁。')
  await click('授权本次插件', '运行插件')
  assert.equal(control('下载结果'), null)
  assert.equal(control('转交可视化工作流'), null)
  assert.equal(w.shared, undefined)
})
