import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const { examplePlugin, openPluginCenter, pluginStoreKey } = await load('frontend/modules/tools/application/plugins.ts')
const plugin = JSON.parse(examplePlugin)
const { id } = plugin
const update = {
  ...plugin,
  version: '2.0.0',
  permissions: ['selection.read', 'result.transfer'],
}
const key = pluginStoreKey('studio')
const prior = JSON.stringify({ revision: 'v1', items: [{ plugin, status: 'enabled' }] })

function fixture(initial = null) {
  const data = new Map([[key, initial]])
  const storage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
  }
  return {
    storage,
    open: (company = 'studio') => openPluginCenter(company, storage),
    saved: () => JSON.parse(data.get(key)),
  }
}

test('M83 旧插件可缩小候选范围，新安装和重新授权默认无人，撤权不恢复旧名单', () => {
  const { open, saved } = fixture(prior)
  const roster = ['lin', 'qiao']
  assert.equal(open().entries[0].owners, undefined)
  assert.equal(open('beta').entries.length, 0)
  const stale = open()
  open().setOwners(id, ['lin'], roster)
  assert.match(saved().revision, /^2\./)
  assert.throws(() => stale.setOwners(id, roster, roster), /变更/)
  assert.deepEqual(open().entries[0].owners, ['lin'])
  const authority = open().authorize(id, '本单支持退货', true)
  open().setOwners(id, [], roster)
  assert.throws(() => authority(), /变更/)
  assert.deepEqual(open().entries[0].owners, [])
  open().setOwners(id, roster, roster)
  open().change(id, 'disable')
  // A disabled plugin may only lose people; granting anyone new waits for enable.
  open().setOwners(id, ['lin'], roster)
  assert.deepEqual(open().entries[0].owners, ['lin'])
  assert.throws(() => open().setOwners(id, roster, roster), /启用/)
  open().change(id, 'enable')
  open().change(id, 'revoke')
  assert.deepEqual(open().entries[0].owners, [])
  open().inspect(examplePlugin).confirm(true)
  assert.deepEqual(open().entries[0].owners, [])
  open().change(id, 'remove')
  open().inspect(examplePlugin).confirm(true)
  assert.deepEqual(open().entries[0].owners, [])
})

test('M83 升级与回退仅保存一版原包，权限差异须确认，旧许可和旧结果立即失效', () => {
  const { open, saved } = fixture()
  open().inspect(examplePlugin).confirm(true)
  open().setOwners(id, ['lin'], ['lin'])
  const pending = open().authorize(id, '临时测试退货', true)
  const upgrade = open().inspect(JSON.stringify(update))
  assert.deepEqual(upgrade.removed, ['result.download'])
  upgrade.confirm(true)
  assert.throws(() => pending(), /变更/)
  assert.equal(open().entries[0].previous, plugin.version)
  assert.deepEqual(open().entries[0].owners, [])
  assert.throws(() => open().inspect(examplePlugin), /降级/)
  const stale = open().rollback(id)
  open().setOwners(id, ['lin'], ['lin'])
  assert.throws(() => stale.confirm(true), /变更/)
  const permit = open().authorize(id, '临时测试退货', true)
  const result = open().authorize(id, '临时测试退货', true)()
  const rollback = open().rollback(id)
  assert.equal(rollback.mode, '回退')
  assert.deepEqual(rollback.added, ['result.download'])
  assert.throws(() => rollback.confirm(false), /同意/)
  assert.equal(open().entries[0].plugin.version, update.version)
  rollback.plugin.name = '尝试更改预览'
  rollback.confirm(true)
  assert.equal(open().exportPlugin(id), examplePlugin)
  assert.deepEqual(open().entries[0].owners, [])
  assert.throws(() => rollback.confirm(true), /变更/)
  assert.throws(() => open().rollback(id), /没有/)
  assert.throws(() => permit(), /变更/)
  assert.throws(() => result.release('result.transfer'), /变更/)
  open().inspect(JSON.stringify(update)).confirm(true)
  open().inspect(JSON.stringify({ ...update, version: '3.0.0' })).confirm(true)
  assert.deepEqual(saved().items[0].previous, update)
  assert.doesNotMatch(JSON.stringify(saved()), /临时测试退货|尝试更改预览/)
  open().change(id, 'remove')
  assert.deepEqual(saved().items, [])
})

test('M83 拒绝越界名单、无转交权限的分配和错配的回退包，损坏记录不扩大权限', () => {
  const { open, saved, storage } = fixture()
  const local = { ...plugin, permissions: ['selection.read'] }
  open().inspect(JSON.stringify(local)).confirm(true)
  assert.throws(() => open().setOwners(id, ['lin'], ['lin']), /转交/)
  open().inspect(JSON.stringify(update)).confirm(true)
  for (const ids of [['out'], ['lin', 'lin'], [''], Array(1), Array(65).fill('lin')])
    assert.throws(() => open().setOwners(id, ids, ['lin']), /名单/)
  const record = saved()
  const [item] = record.items
  for (const delta of [
    { owners: undefined },
    { owners: ['lin', 'lin'] },
    { owners: 'legacy' },
    { owners: ['lin'], status: 'revoked' },
    { previous: { ...local, id: 'other.service' } },
    { previous: { ...local, version: update.version } },
    { previous: { ...local, version: '8.1.0' } },
    { previous: { ...local, permissions: ['network'] } },
  ]) {
    storage.setItem(key, JSON.stringify({ ...record, items: [{ ...item, ...delta }] }))
    assert.throws(() => open(), /损坏/)
  }
  storage.setItem(key, JSON.stringify({ ...record, revision: 'legacy' }))
  assert.throws(() => open(), /损坏/)
})

test('M83 旧版清单和回退包共同受公司存储上限约束，超限不覆盖可用状态', () => {
  const text = 'a'.repeat(1680)
  const large = {
    ...plugin,
    steps: [{ op: 'unique' }],
    tests: Array(4).fill({ input: text, expected: text }),
  }
  const items = Array.from({ length: 18 }, (_, i) => {
    const item = { ...large, id: 'studio.text' + i }
    return {
      plugin: { ...item, version: '2.0.0' },
      status: 'enabled',
      previous: item,
      owners: [],
    }
  })
  const initial = JSON.stringify({ revision: '2.test', items })
  assert.ok(initial.length <= 500000 && initial.length + JSON.stringify(large).length > 500000)
  const { open, storage } = fixture(initial)
  assert.throws(() => open().inspect(JSON.stringify(large)).confirm(true), /记录过多/)
  assert.equal(storage.getItem(key), initial)
})

test('M83 插件中心依据在职员工设置名单，工作单按人可见，跨窗口变更取消待确认回退', async (t) => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
        import {createRoot} from 'react-dom/client'
        import Panel from './frontend/modules/tools/views/PluginsPanel'
        import {importedGrants} from './frontend/modules/employees/hooks/harnessClient'
        const root = createRoot(document.querySelector('main'))
        const c = {id:'studio', staff:[
          {id:'lin', name:'林', role:'编辑'}, {id:'qiao', name:'乔', role:'复核'},
          {id:'away', name:'张', role:'运营'}], m17:{suspended:['away']}}
        window.allowed = () => importedGrants(c).flatMap(g => g.owners)
        window.end = () => root.unmount()
        root.render(<Panel c={c} canWrite={()=>!window.readOnly} />)
      `,
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    format: 'iife',
    minify: true,
  })
  const errors = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://test.invalid/',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window
  t.after(() => {
    w.end?.()
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone })
  w.localStorage.setItem(key, prior)
  let changes = 0
  w.addEventListener('consors:plugin-change', () => changes++)
  w.eval(bundle.outputFiles[0].text)
  const get = (s) => w.document.querySelector(s)
  const button = (s) => Array.from(w.document.querySelectorAll('button')).find(
    (b) => b.textContent.trim() === s,
  )
  async function until(fn) {
    for (let n = 0; n < 100; n++) {
      if (fn()) return
      await wait(10)
    }
    assert.fail('插件面板未出现预期状态')
  }
  await until(() => get('.m55-access'))
  assert.deepEqual(Array.from(w.allowed()), ['lin', 'qiao'])
  get('.m55-access summary').click()
  const members = w.document.querySelectorAll('.m55-access input')
  assert.equal(members.length, 2)
  members[1].click()
  await wait(5)
  w.readOnly = true
  button('保存员工名单').click()
  await until(() => get('[role="alert"]')?.textContent.includes('只读'))
  assert.equal(changes, 0)
  w.readOnly = false
  button('保存员工名单').click()
  await until(() => changes === 1)
  assert.deepEqual(Array.from(w.allowed()), ['lin'])

  const refresh = () => w.dispatchEvent(new w.StorageEvent('storage', { key }))
  const center = () => openPluginCenter('studio', w.localStorage)
  center().inspect(JSON.stringify(update)).confirm(true)
  refresh()
  const rollback = '回退至 v' + plugin.version
  await until(() => button(rollback))
  assert.deepEqual(Array.from(w.allowed()), [])
  button(rollback).click()
  await until(() => button('确认回退'))
  assert.equal(button('确认回退').disabled, true)
  assert.match(get('.m55-manifest').textContent, /新增.*下载/)
  get('[aria-label="同意本版权限"]').click()
  await until(() => !button('确认回退').disabled)
  center().setOwners(id, ['qiao'], ['lin', 'qiao'])
  refresh()
  await until(() => !button('确认回退'))
  assert.deepEqual(Array.from(w.allowed()), ['qiao'])
  button(rollback).click()
  await until(() => button('确认回退'))
  get('[aria-label="同意本版权限"]').click()
  await until(() => !button('确认回退').disabled)
  button('确认回退').click()
  await until(() => changes === 2)
  assert.equal(center().entries[0].plugin.version, plugin.version)
  assert.deepEqual(Array.from(w.allowed()), [])
})
