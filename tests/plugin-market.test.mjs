import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { blockedPlugins, definePlugin, formatPlugin, parsePlugin } from '../shared/plugins/m55-sdk.mjs'
import {
  executeTool,
  grantedToolName,
  grantedTools,
  validateGrants,
} from '../backend/dist/modules/employees/application/tools.js'
import { load } from './load.mjs'

const { openPluginCenter, pluginStoreKey, pluginMarket } = await load('frontend/modules/tools/application/plugins.ts')
const [{ plugin: base }, { plugin: review }] = pluginMarket
const pin = ({ id, version }) => ({ id, version })
const company = 'market'
const key = pluginStoreKey(company)
const roster = ['lin', 'he']

function shelf() {
  const data = new Map()
  const storage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, value) => data.set(k, value),
  }
  const open = () => openPluginCenter(company, storage)
  const install = (plugin) => open().inspect(JSON.stringify(plugin)).confirm(true)
  return { open, install, storage, snapshot: () => storage.getItem(key) }
}

test('A159 两版清单同一入口解析，拒绝可执行字段、付费、缺失或冲突约束', () => {
  assert.equal(base.api, 1)
  assert.equal(review.api, 2)
  assert.deepEqual(parsePlugin(formatPlugin(review)), review)
  for (const delta of [
    { cost: undefined },
    { cost: { ...review.cost, perRunMicros: 1 } },
    { cost: { currency: 'USD', perRunMicros: 0, to: 'unknown' } },
    { dependencies: [{ ...pin(base), version: '^1' }] },
    { dependencies: [pin(review)] },
    { dependencies: [pin(base), pin(base)] },
    { dependencies: Array.from({ length: 9 }, (_, i) => ({ ...pin(base), id: 'sample.term' + i })) },
    { script: 'external' },
    { permissions: ['selection.read', 'network'] },
    { steps: [{ op: 'fetch' }] },
  ]) assert.throws(() => definePlugin({ ...review, ...delta }))
  const a = definePlugin({ ...review, id: 'demo.one', dependencies: [pin(review)] })
  const b = definePlugin({ ...review, dependencies: [pin(a)] })
  const failures = blockedPlugins([a, b, base])
  assert.match(failures.get(a.id), /循环/)
  assert.match(failures.get(b.id), /循环/)
  assert.equal(failures.has(base.id), false)
})

test('A160 缺依赖、自检、版本、配额失败均保留旧版本和授权，回退须再次授权', () => {
  const { open, install, storage, snapshot } = shelf()
  assert.throws(() => install(review), /依赖/)
  install(base)
  install(review)
  assert.throws(() => open().setOwners(review.id, ['lin'], roster), /依赖/)
  open().setOwners(base.id, roster, roster)
  open().setOwners(review.id, ['lin'], roster)
  assert.ok(open().availableFor('lin').has(review.id))
  assert.equal(open().availableFor('he').has(review.id), false)
  const before = snapshot()
  const next = { ...review, version: '2.0.0' }
  assert.throws(() => install({ ...next, tests: [{ input: 'a', expected: 'b' }] }), /自检/)
  assert.throws(() => install({ ...base, version: '1.1.0' }), /关联插件/)
  assert.throws(() => install({ ...next, dependencies: [{ ...pin(base), version: '1.2.0' }] }), /依赖/)
  const save = storage.setItem
  storage.setItem = () => { throw Error('quota') }
  assert.throws(() => install(next), /未保存/)
  storage.setItem = save
  assert.equal(snapshot(), before)
  const run = open().authorize(review.id, '签收后七天可退货。', true)
  install(next)
  assert.throws(() => run(), /变更/)
  open().rollback(review.id).confirm(true)
  assert.equal(open().exportPlugin(review.id), formatPlugin(review))
  assert.equal(open().availableFor('lin').has(review.id), false)
})

test('A160 依赖撤权沿链停用，隔离损坏记录不影响独立工具或授予其他员工', () => {
  const { open, install, snapshot, storage } = shelf()
  const child = { ...review, id: 'sample.child', dependencies: [pin(review)] }
  const other = { ...base, id: 'other.valid' }
  for (const item of [base, review, child, other]) {
    install(item)
    open().setOwners(item.id, ['lin'], roster)
  }
  const old = open().authorize(child.id, '七天可退货。', true)()
  open().change(base.id, 'revoke')
  assert.throws(() => old.release('result.transfer'), /变更/)
  for (const id of [review.id, child.id]) {
    const row = open().entries.find((e) => e.plugin.id === id)
    assert.equal(row.status, 'disabled')
    assert.deepEqual(row.owners, [])
    assert.throws(() => open().change(id, 'enable'), /依赖/)
  }
  const damaged = JSON.parse(snapshot())
  damaged.items[0].plugin.steps = [{ op: 'invalid' }]
  storage.setItem(key, JSON.stringify(damaged))
  assert.equal(open().isolated, 1)
  assert.deepEqual([...open().availableFor('lin')], [other.id])
  assert.equal(open().authorize(other.id, '七天可退货。', true)().text, '七天可退货。')
  open().change(other.id, 'disable')
  assert.equal(open().isolated, 1)
  assert.throws(() => open().clearIsolated(false), /确认/)
  open().clearIsolated(true)
  assert.equal(open().isolated, 0)
})

test('A161 员工不能借同事的依赖，模型决策后撤权与换版阻止执行，内置工具独立可用', async () => {
  const grant = (item, owners) => ({ kind: 'plugin', id: 'plugin:' + item.id, item, owners })
  const tool = grant(review, roster)
  const task = {
    id: 'order', root: 'order', team: roster, owner: 'lin', engine: 'model',
    source: '退款在三日内到账。\n不寄纸质单据。',
  }
  const state = {
    company,
    employees: roster.map((id) => ({ id, profile: { model: 'demo', tools: ['draft_markdown'] } })),
    tasks: [task],
    grants: [tool, grant(base, ['lin'])],
  }
  assert.throws(() => validateGrants(state.grants, state.employees), /同一员工/)
  validateGrants([grant(review, ['lin']), grant(base, ['lin'])], state.employees)
  const call = { id: 'once', name: grantedToolName(tool), args: {} }
  const visible = (owner) => grantedTools(state, { ...task, owner }).some((t) => t.name === call.name)
  assert.equal(visible('lin'), true)
  assert.equal(visible('he'), false)
  assert.equal(await executeTool(state, task, call, { current: () => state }), '退款在三日内到账。')
  for (const grants of [[tool], [tool, grant({ ...base, version: '1.0.1' }, roster)]]) {
    const live = { ...state, grants }
    await assert.rejects(executeTool(state, task, call, { current: () => live }), /未获授权/)
    const output = await executeTool(live, task, { ...call, name: 'read_source' })
    assert.match(output, /退款/)
  }
})

test('A159 本地市场筛选并逐包确认，缺少依赖不写入，也不访问网络', async (t) => {
  const bundle = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: [
        "import { createRoot } from 'react-dom/client'",
        "import Panel from './frontend/modules/tools/views/PluginsPanel'",
        "const root = createRoot(document.querySelector('main'))",
        "window.end = () => root.unmount()",
        "root.render(<Panel c={{ id: 'market', staff: [] }} canWrite={() => true} />)",
      ].join('\n'),
    },
    jsx: 'automatic', format: 'iife', bundle: true, write: false,
  })
  const errors = []
  const { window: w } = new JSDOM('<main></main>', {
    url: 'https://test.invalid/', runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  t.after(() => {
    w.end?.()
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone, fetch: () => errors.push('network') })
  w.eval(bundle.outputFiles[0].text)
  const find = (key) => w.document.querySelector('[aria-label="' + key + '"]') ||
    [...w.document.querySelectorAll('button')].find((b) => b.textContent.trim() === key)
  const until = async (fn) => {
    for (let i = 0; i < 120; i++) {
      if (fn()) return
      await pause(10)
    }
    assert.fail('市场操作未到达预期状态')
  }
  const click = async (name) => {
    await until(() => find(name) && !find(name).disabled)
    find(name).click()
    await pause(10)
  }
  await until(() => w.document.querySelector('.m55 details summary'))
  w.document.querySelector('.m55 details summary').click()
  const field = w.document.querySelector('.m55 details input')
  const search = async (value) => {
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(field, value)
    field.dispatchEvent(new w.Event('input', { bubbles: true }))
    await pause(10)
  }
  const first = '检查「' + base.name + '」'
  const second = '检查「' + review.name + '」'
  await search('DEADLINES')
  await until(() => !find(first))
  await click(second)
  await until(() => w.document.querySelector('[role=alert]')?.textContent.includes('依赖'))
  assert.equal(w.localStorage.getItem(key), null)
  await search('')
  for (const name of [first, second]) {
    await click(name)
    await until(() => find('确认安装')?.disabled)
    await click('同意本版权限')
    await click('确认安装')
    await until(() => !find('确认安装'))
  }
  assert.equal(openPluginCenter(company, w.localStorage).entries.length, 2)
})
