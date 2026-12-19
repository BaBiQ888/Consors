import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { run, wait, html } from './browser-fixture.mjs'

const [m, mod, tools] = await Promise.all(
  ['shared/domain/office/model.ts', 'frontend/modules/platform/application/storage.ts', 'shared/domain/tools/skills.ts'].map((name) => load(name)),
)
const { WorkspaceStore, versionPrefix, saveVersion, versions, readVersion } = mod
const { storeKey } = m

function memory(initial = m.firstSave()) {
  const entries = new Map()
  if (initial !== null) entries.set(storeKey, JSON.stringify(initial))
  return {
    get length() {
      return entries.size
    },
    key: (i) => [...entries.keys()][i] ?? null,
    getItem: (key) => entries.get(key) ?? null,
    removeItem: (key) => entries.delete(key),
    setItem: (key, value) => entries.set(key, value),
  }
}

test('M28 · legacy workspace is unchanged, stale writes and site resets are refused before storage events arrive', () => {
  const base = m.firstSave()
  const area = memory(base)
  const a = new WorkspaceStore(() => area)
  const b = new WorkspaceStore(() => area)
  assert.deepEqual(a.initial, base)
  assert.equal(a.persist(a.initial), 'ready')
  const alpha = structuredClone(a.initial)
  alpha.companies[0].name = '甲公司'
  const beta = structuredClone(b.initial)
  beta.companies[0].name = '乙公司'
  assert.equal(a.persist(alpha), 'ready')
  assert.equal(b.persist(beta), 'conflict')
  assert.equal(area.getItem(storeKey), JSON.stringify(alpha))
  assert.deepEqual(b.rejected, beta)
  area.removeItem(storeKey)
  assert.equal(a.persist(alpha), 'conflict')
  assert.equal(area.getItem(storeKey), null)
  assert.equal(b.persist(beta), 'conflict')
})

test('M28 · malformed, locked and blocked storage never replace the existing workspace with a demo', () => {
  const area = memory()
  const current = area.getItem(storeKey)
  const viewer = new WorkspaceStore(() => area, false)
  assert.equal(viewer.persist(m.firstSave()), 'readonly')
  assert.equal(area.getItem(storeKey), current)
  const expired = new WorkspaceStore(() => area)
  expired.release()
  assert.equal(expired.persist(m.firstSave()), 'readonly')
  const unavailable = new WorkspaceStore(() => {
    throw Error('blocked')
  })
  assert.equal(unavailable.persist(m.firstSave()), 'unavailable')
  for (const corrupt of [
    '{',
    '{}',
    '{"companies":[{"id":"1"}],"active":"1"}',
    JSON.stringify({ active: 'a', companies: [{ id: 'a' }, { id: 'a' }] }),
  ]) {
    area.setItem(storeKey, corrupt)
    const storage = new WorkspaceStore(() => area)
    assert.equal(storage.persist(storage.initial), 'damaged')
    assert.equal(area.getItem(storeKey), corrupt)
  }
})

test('M28 · quota failure preserves the last durable update, retry checks the original state again', () => {
  const before = m.firstSave()
  const area = memory(before)
  const write = area.setItem
  const store = new WorkspaceStore(() => area)
  const next = structuredClone(before)
  next.companies[0].name = '新名称'
  area.setItem = () => {
    throw Error('quota')
  }
  assert.equal(store.persist(next), 'quota')
  assert.equal(area.getItem(storeKey), JSON.stringify(before))
  assert.throws(() => saveVersion(area, next.companies[0]), /未写入/)
  area.setItem = write
  assert.equal(store.persist(next), 'ready')
  assert.equal(area.getItem(storeKey), JSON.stringify(next))
  area.setItem = () => {
    throw Error('quota')
  }
  assert.equal(store.persist(before), 'quota')
  write(storeKey, JSON.stringify(m.firstSave()))
  assert.equal(store.persist(next), 'conflict')
})

test('M28 · portable local versions isolate duty, contracts, account and grants, enforce limits and never overwrite earlier snapshots', () => {
  const company = m.makeCompany('海浪', true)
  const area = memory()
  tools.install(company, tools.localCatalog[0])
  tools.setGrant(company, tools.localCatalog[0].id, company.staff[0].id, true)
  company.m23 = { orders: [], sources: [{ text: '合同私密授权' }] }
  company.m22 = { session: '云端令牌' }
  company.duty = { pending: [], ack: [], ledger: { secret: '内部费用' } }
  const before = structuredClone(company)
  const key = saveVersion(area, company)
  assert.deepEqual(before, company)
  const initial = readVersion(area, key)
  assert.doesNotMatch(initial.raw, /合同私密授权|云端令牌|内部费用/)
  assert.deepEqual(JSON.parse(initial.raw).company.m14.installed[0].owners, [])
  const restored = m.restore(initial.raw, [company])
  assert.notEqual(restored.id, company.id)
  assert.equal(restored.m23, undefined)
  company.name = '改名'
  for (let i = 1; i < 12; i++) saveVersion(area, company)
  assert.equal(versions(area).length, 12)
  assert.throws(() => saveVersion(area, company), /12 份/)
  assert.equal(readVersion(area, key).name, '海浪')
  assert.throws(() => readVersion(area, storeKey), /无效/)
  area.setItem(key, 'broken')
  assert.equal(versions(area).find((v) => v.key === key).preview, undefined)
  assert.throws(() => readVersion(area, key), /格式/)
  area.removeItem(key)
  assert.throws(() => readVersion(area, key), /移除/)
  company.password = 'private'
  assert.throws(() => saveVersion(area, company), /凭证/)
})

const panel = 'dialog[aria-label="版本备份"]'
async function create(ui, name) {
  await ui.click('创建公司', '.topright button')
  ui.val('name', name)
  await ui.click('创建并进入')
}
async function update(from, to, emit = true) {
  const oldValue = to.w.localStorage.getItem(storeKey)
  const value = from.w.localStorage.getItem(storeKey)
  to.w.localStorage.setItem(storeKey, value)
  if (emit) {
    to.w.dispatchEvent(
      new to.w.StorageEvent('storage', {
        key: storeKey,
        oldValue,
        newValue: value,
        storageArea: to.w.localStorage,
        url: from.w.location.href,
      }),
    )
    await wait()
  }
}

test('M28 · packaged stale tab keeps both companies, downloads the rejected draft and recovers it as a separate copy', async (t) => {
  const a = await run(t)
  const b = await run(t, a.state())
  await create(a, '第一窗口公司')
  await update(a, b, false)
  await create(b, '第二窗口公司')
  assert.match(b.d.querySelector(panel).textContent, /停止写入/)
  assert.deepEqual(b.state(), a.state())
  assert.equal(b.company().name, '第一窗口公司')
  const leaving = new b.w.Event('beforeunload', { cancelable: true })
  b.w.dispatchEvent(leaving)
  assert.equal(leaving.defaultPrevented, true)
  await b.click('下载本页副本', panel + ' button')
  const download = JSON.parse(await b.downloads[0].blob.text())
  assert.equal(download.company.name, '第二窗口公司')
  await b.click('保存本页版本', panel + ' button')
  const saved = versions(b.w.localStorage)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].preview.name, '第二窗口公司')
  assert.equal(b.btn('恢复为副本', panel + ' button').disabled, true)
  const key = saved[0].key
  const newValue = b.w.localStorage.getItem(key)
  a.w.localStorage.setItem(key, newValue)
  a.d.querySelector('.brand').click()
  await wait()
  await a.click('版本备份')
  await a.click('恢复为副本', panel + ' button')
  assert.equal(a.company().name, '第二窗口公司')
  assert.notEqual(a.company().id, download.company.id)
  assert.deepEqual(a.state().companies.slice(0, 2), b.state().companies)
  assert.equal(a.state().companies.length, 3)
})

test('M28 · external storage event immediately warns and a stale timer cannot erase a newer company', async (t) => {
  const a = await run(t)
  const b = await run(t, a.state())
  await create(a, '另页保存')
  await update(a, b)
  assert.match(b.d.querySelector(panel).textContent, /停止写入/)
  await b.advance(60000)
  assert.deepEqual(b.state(), a.state())
  await b.click('重新载入最新存档', panel + ' button')
  assert.match(b.d.querySelector(panel).textContent, /放弃/)
  await b.click('返回', panel + ' button')
  await b.click('下载本页副本', panel + ' button')
  assert.equal(JSON.parse(await b.downloads[0].blob.text()).company.name, '小满工作室')
})

test('M28 · local history download, independent restore, confirmed deletion and malformed rows in the packaged app', async (t) => {
  const ui = await run(t)
  const original = ui.company()
  ui.w.localStorage.setItem(versionPrefix + 'invalid', '{}')
  await ui.click('本地存档状态')
  assert.match(ui.d.querySelector(panel).textContent, /无法读取/)
  await ui.click('保存本页版本', panel + ' button')
  await ui.click('下载版本', panel + ' button')
  assert.equal(JSON.parse(await ui.downloads[0].blob.text()).company.id, original.id)
  await ui.click('恢复为副本', panel + ' button')
  assert.equal(ui.state().companies.length, 2)
  assert.deepEqual(original, ui.state().companies[0])
  assert.notEqual(original.id, ui.company().id)
  assert.match(ui.company().name, /副本/)
  await ui.click('本地存档状态')
  await ui.click('移除版本', panel + ' button')
  await ui.click('取消', panel + ' button')
  assert.equal(versions(ui.w.localStorage).length, 2)
  await ui.click('移除版本', panel + ' button')
  await ui.click('确认移除版本', panel + ' button')
  assert.equal(versions(ui.w.localStorage).length, 1)
  assert.equal(ui.state().companies.length, 2)
})

test('M28 · browser lease makes a second page read-only until the active page closes', async (t) => {
  // Boot the actual bundle with a browser that reports a held lock.
  const blocked = html.replace(
    '<script>',
    '<script>Object.defineProperty(navigator,"locks",{value:{request:async(k,options,cb)=>cb(null)}});',
  )
  const original = m.firstSave()
  const hosted = blocked.replace(
    '</head>',
    '<meta name="consors-duty" data-token="lease-test"></head>',
  )
  const ui = await run(t, original, { html: hosted })
  assert.match(ui.d.querySelector(panel).textContent, /另一页正在编辑/)
  await ui.click('关闭', panel + ' button')
  await create(ui, '被拦截公司')
  assert.deepEqual(ui.state(), original)
  assert.equal(ui.d.querySelector(panel + ' select').selectedOptions[0].textContent, '被拦截公司')
  await ui.click('下载本页副本', panel + ' button')
  assert.equal(JSON.parse(await ui.downloads[0].blob.text()).company.name, '被拦截公司')
})

test('M28 · quota failure offers an export, no fake durable company is created', async (t) => {
  const ui = await run(t)
  const original = ui.state()
  const proto = Object.getPrototypeOf(ui.w.localStorage)
  const set = proto.setItem
  proto.setItem = function (key, value) {
    if (key === storeKey) throw new ui.w.DOMException('no space', 'QuotaExceededError')
    return set.call(this, key, value)
  }
  await create(ui, '空间不足时的公司')
  assert.match(ui.d.querySelector(panel).textContent, /空间不足/)
  assert.deepEqual(ui.state(), original)
  await ui.click('下载本页副本', panel + ' button')
  assert.equal(JSON.parse(await ui.downloads[0].blob.text()).company.name, '空间不足时的公司')
  proto.setItem = set
  await ui.click('重试保存工作区', panel + ' button')
  assert.deepEqual(ui.state(), original)
  await ui.click('创建并进入')
  assert.equal(ui.company().name, '空间不足时的公司')
})

test('M28 · release on pagehide prevents a restored page writing with a lapsed lease', async (t) => {
  const owner = html.replace(
    '<script>',
    '<script>Object.defineProperty(navigator,"locks",{value:{request:async(k,options,cb)=>cb({name:k})}});',
  )
  const original = m.firstSave()
  const ui = await run(t, original, { html: owner })
  assert.equal(ui.d.querySelector(panel), null)
  await create(ui, '新公司')
  const latest = ui.state()
  assert.equal(ui.company().name, '新公司')
  ui.w.dispatchEvent(new ui.w.Event('pagehide'))
  ui.w.dispatchEvent(new ui.w.Event('pageshow'))
  await wait()
  assert.match(ui.d.querySelector(panel).textContent, /只读/)
  await ui.click('关闭', panel + ' button')
  await create(ui, '不应新建')
  assert.deepEqual(ui.state(), latest)
})

test('M28 · old application export and local versions use the same grant-free format', async (t) => {
  const original = m.firstSave()
  const c = original.companies[0]
  tools.install(c, tools.localCatalog[0])
  tools.setGrant(c, tools.localCatalog[0].id, c.staff[0].id, true)
  c.duty = { pending: [], ack: [] }
  const ui = await run(t, original)
  ui.d.querySelector('.brand').click()
  await wait()
  await ui.click('导出存档')
  await ui.click('版本备份')
  await ui.click('保存本页版本', panel + ' button')
  assert.equal(versions(ui.w.localStorage)[0].preview.raw, await ui.downloads[0].blob.text())
  assert.equal(JSON.parse(await ui.downloads[0].blob.text()).company.duty, undefined)
  assert.deepEqual(
    JSON.parse(await ui.downloads[0].blob.text()).company.m14.installed[0].owners,
    [],
  )
  assert.deepEqual(ui.company(), c)
})
