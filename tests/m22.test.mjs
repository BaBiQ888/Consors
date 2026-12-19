import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { load } from './load.mjs'
import { openCloud } from '../backend/dist/modules/organization/application/station.js'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'
import { createHandler } from '../backend/dist/http/gateway.js'

const [m, tools, sync, code] = await Promise.all([
  load('shared/domain/office/model.ts'),
  load('shared/domain/tools/skills.ts'),
  load('frontend/modules/platform/application/cloud.ts'),
  build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import Panel from './frontend/modules/platform/views/CloudPanel'
import { makeCompany, restore } from './shared/domain/office/model'
const local = makeCompany('松木工坊', true)
window.companies=[local]
function Host() {
  const [current, change] = useState(local)
  const switchTo = (c) => {
    window.companies.push(c)
    change(c)
    return c.id
  }
  window.add = name=>switchTo(makeCompany(name,false))
  window.switchTo = idx=>change(window.companies[idx])
  return <Panel key={current.id} c={current} notify={()=>{}} importSnapshot={raw=>switchTo(restore(raw,window.companies))}/>
}
createRoot(document.querySelector('main')).render(<Host />)
`,
    },
    write: false,
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  }),
])

const fixture = () => {
  const c = m.makeCompany('松木工坊', true)
  tools.install(c, tools.localCatalog[0])
  tools.setGrant(c, tools.localCatalog[0].id, c.staff[0].id, true)
  c.duty = { pending: [], client: 'secret-duty' }
  c.m23 = { orders: [], sources: [{ text: 'secret-order' }] }
  return c
}

test('M22 snapshots preserve content, exclude service identity and grants, and leave local state intact', () => {
  const company = fixture()
  const before = structuredClone(company)
  const snapshot = sync.prepareSnapshot(company)
  assert.equal(snapshot.staff, 4)
  assert.equal(snapshot.name, company.name)
  assert.equal(Buffer.byteLength(snapshot.raw), snapshot.bytes)
  assert.doesNotMatch(snapshot.raw, /secret-duty|secret-order|"duty"|"m23"/)
  assert.deepEqual(company, before)
  const copy = m.restore(snapshot.raw, [company])
  assert.notEqual(copy.id, company.id)
  assert.notEqual(copy.name, company.name)
  assert.equal(copy.m14.installed.length, 1)
  assert.deepEqual(copy.m14.installed[0].owners, [])
  assert.equal(copy.duty, undefined)
  assert.equal(copy.m23, undefined)
  assert.throws(() => tools.authorize(copy, copy.staff[0].id, tools.localCatalog[0].id))
})

test('M22 rejects malformed imports, nested credentials, hidden grants, mismatches and snapshots over the byte limit', () => {
  const company = fixture()
  assert.throws(() => sync.inspectSnapshot(m.backup(company)), /授权/)
  const preview = sync.prepareSnapshot(company)
  const raw = preview.raw
  const payload = JSON.parse(raw)
  assert.throws(
    () => sync.inspectSnapshot(raw, { name: preview.name, bytes: preview.bytes + 1 }),
    /不一致/,
  )
  assert.throws(() => sync.inspectSnapshot(raw, { name: '云杉', bytes: preview.bytes }), /不一致/)
  for (const key of [
    'password',
    'API_KEY',
    'access-token',
    'session',
    '__proto__',
    'constructor',
  ]) {
    const tainted = structuredClone(payload)
    tainted.company.events.push({ time: Date.now(), text: '会话', [key]: 'private' })
    assert.throws(() => sync.inspectSnapshot(JSON.stringify(tainted)), /凭证/)
  }
  payload.company.staff[0].seat = 'absent'
  assert.throws(() => sync.inspectSnapshot(JSON.stringify(payload)), /格式/)
  assert.throws(() => sync.inspectSnapshot('林'.repeat(2800000)), /8 MiB/)
})

test('M22 uses only the confirmed base version and refuses cross-company updates', () => {
  const fresh = sync.pushCommand('session', 'file')
  assert.equal(fresh.base, 0)
  assert.equal('id' in fresh, false)
  const record = { id: 'one', name: '云杉', version: 6, updated: Date.now(), bytes: 18 }
  const link = { id: 'one', version: 6 }
  assert.equal(sync.pushCommand('s', 'file', link, record).base, 6)
  assert.throws(
    () => sync.pushCommand('s', 'file', link, { ...record, version: 7 }),
    (e) => e.status === 409,
  )
  assert.throws(() => sync.pushCommand('s', 'file', link, { ...record, id: 'two' }), /核对账号/)
  assert.throws(() => sync.pushCommand('s', 'file', undefined, record), /覆盖/)
  assert.throws(
    () => sync.setSession({ username: 'un', session: 'x', expires: Date.now() - 1 }),
    /登录/,
  )
  assert.equal(sync.currentSession(), undefined)
})

const wait = () => new Promise((resolve) => setTimeout(resolve, 18))
async function until(check, message) {
  for (let n = 0; n < 320; n++) {
    if (check()) return
    await wait()
  }
  assert.fail(message())
}
async function device(t, db, meta = 'consors-cloud') {
  const errors = [],
    requests = [],
    downloads = []
  const head = db ? '<meta name="' + meta + '" data-token="page-token">' : ''
  const dom = new JSDOM('<head>' + head + '</head><body><main></main></body>', {
    url: 'https://consors.invalid/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone, Blob })
  w.URL.createObjectURL = (blob) => {
    downloads.push(blob)
    return 'blob:snapshot'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = () => {}
  const cfg = { ...cloudSettings({}), token: 'page-token', origin: w.location.origin }
  const handle = createHandler(
    cfg,
    '',
    () => assert.fail('unexpected upstream request'),
    undefined,
    db,
  )
  w.fetch = async (url, opts) => {
    const data = JSON.parse(opts.body)
    requests.push(data)
    if (
      url !== '/api/cloud' ||
      opts.headers['X-Consors'] !== 'page-token' ||
      opts.redirect !== 'error' ||
      opts.credentials !== 'omit'
    )
      throw Error('unexpected transport')
    return handle(
      new Request(cfg.origin + url, {
        method: opts.method,
        body: opts.body,
        headers: { ...opts.headers, origin: cfg.origin, host: w.location.host },
      }),
    )
  }
  w.eval(code.outputFiles[0].text)
  const button = (name) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const status = () => d.body.textContent.slice(0, 450)
  const ready = () => until(() => d.querySelector('.m22[aria-busy=false]'), status)
  const click = async (name) => {
    const el = typeof name === 'string' ? button(name) : name
    assert.ok(el && !el.disabled, String(name) + ' unavailable. ' + status())
    el.click()
    await wait()
    await ready()
  }
  const enter = async (username, create = false) => {
    if (create) await click('注册账号')
    d.querySelector('input[name=username]').value = username
    d.querySelector('input[name=password]').value = 'local-unit-credentials'
    await click(create ? '注册并登录' : '登录')
    await until(
      () => !!button('退出登录') && (!!button('新建云端快照') || !!button('更新云端快照')),
      status,
    )
    await ready()
  }
  const agree = async (label) => {
    assert.ok(button(label).disabled)
    await click(d.querySelector('.m22-confirm input'))
    await click(label)
  }
  const upload = async () => {
    await click(button('新建云端快照') || button('更新云端快照'))
    await agree('确认上传')
  }
  await ready()
  return { button, click, enter, upload, agree, ready, requests, downloads, status, w, d }
}

test('M22 two devices share explicit SQLite snapshots, retain originals, and reject stale updates', async (t) => {
  const db = openCloud({ path: ':memory:' })
  t.after(() => db.close())
  const a = await device(t, db, 'consors-duty')
  const b = await device(t, db)
  await a.enter('Frost', true)
  await a.click('新建云端快照')
  assert.equal(a.requests.filter((x) => x.action === 'push').length, 0)
  await a.click('取消')
  await a.upload()
  assert.match(a.status(), /v1/)
  assert.ok(a.button('安排巡检'))
  const saved = JSON.stringify(a.w.localStorage)
  assert.doesNotMatch(saved, /local-unit-credentials|page-token|Frost/)
  assert.ok(!saved.includes(a.requests.at(-1).session))
  await b.enter('frost')
  assert.match(b.status(), /v1/)
  await b.click('拉取副本')
  assert.equal(b.w.companies.length, 1)
  await b.agree('确认导入副本')
  assert.equal(b.w.companies.length, 2)
  assert.notEqual(b.w.companies[0].id, b.w.companies[1].id)
  assert.ok(b.button('更新云端快照'))
  await b.upload()
  assert.match(b.status(), /v2/)
  assert.equal(b.requests.at(-1).base, 1)
  await a.upload()
  assert.match(a.status(), /云端已有更新/)
  assert.equal(a.w.companies.length, 1)
  await a.click('刷新列表')
  assert.ok(a.button('更新云端快照').disabled)
  assert.match(a.status(), /云端已是 v2/)
  await a.click('拉取副本')
  await a.agree('确认导入副本')
  await a.upload()
  assert.match(a.status(), /v3/)
  const pushes = a.requests.filter((v) => v.action === 'push')
  assert.deepEqual(
    pushes.map((v) => v.base),
    [0, 1, 2],
  )
  assert.equal(pushes[2].id, b.requests.at(-1).id)
})

test('M22 login changes and company switches never auto-upload or disclose another account’s listing', async (t) => {
  const db = openCloud({ path: ':memory:' })
  t.after(() => db.close())
  const page = await device(t, db)
  await page.enter('珊瑚', true)
  await page.upload()
  page.w.add('云杉设计')
  // The new panel renders before its effect reloads the signed-in account's list.
  // An idle flag alone can match either the old panel or the initial empty render.
  await until(
    () =>
      page.d.querySelector('[aria-label="本地公司"] h3')?.textContent === '云杉设计' &&
      page.d.querySelectorAll('.m22-row').length === 1,
    page.status,
  )
  await page.ready()
  assert.equal(page.requests.filter((v) => v.action === 'push').length, 1)
  await page.upload()
  assert.equal(page.d.querySelectorAll('.m22-row').length, 2)
  assert.equal(page.requests.filter((v) => v.action === 'push').length, 2)
  await page.click('退出登录')
  assert.equal(page.d.querySelectorAll('.m22-row').length, 0)
  await page.enter('绿松石', true)
  assert.equal(page.d.querySelectorAll('.m22-row').length, 0)
  assert.ok(page.button('更新云端快照').disabled)
  assert.match(page.status(), /没有这家公司的关联快照/)
  assert.equal(page.requests.filter((v) => v.action === 'push').length, 2)
  await page.click('退出登录')
  await page.enter('珊瑚')
  assert.equal(page.d.querySelectorAll('.m22-row').length, 2)
  assert.ok(!page.button('更新云端快照').disabled)
})

test('M22 standalone mode exports a local JSON snapshot with no network request', async (t) => {
  const page = await device(t)
  assert.equal(page.button('登录'), undefined)
  await page.click('导出本地 JSON')
  assert.equal(page.downloads.length, 1)
  assert.equal(m.restore(await page.downloads[0].text(), []).name, '松木工坊')
  assert.deepEqual(page.requests, [])
})

test('M22 the editor demo retains M13 handoffs, M16 decisions, M18 documents and M19 entries', async () => {
  const demo = await load('frontend/demos/operationsDemo.ts')
  const c = await demo.practiceCompany()
  const snap = sync.prepareSnapshot(c)
  const recovered = m.restore(snap.raw, [])
  assert.equal(recovered.m13.runs.length, c.m13.runs.length)
  assert.deepEqual(recovered.m16.meetings, c.m16.meetings)
  assert.equal(recovered.m18.files.length, 3)
  assert.equal(recovered.m19.entries.length, 2)
  assert.ok(recovered.m14.installed.every((x) => x.owners.length === 0))
})

test('M22 duplicate signup and server expiry show account errors and clear cloud data', async (t) => {
  let clock = Date.now()
  const db = openCloud({ path: ':memory:', clock: () => clock })
  t.after(() => db.close())
  const page = await device(t, db)
  await page.enter('鹿鸣', true)
  await page.upload()
  await page.click('退出登录')
  await page.click('注册账号')
  page.d.querySelector('[name=username]').value = '鹿鸣'
  page.d.querySelector('[name=password]').value = 'local-unit-credentials'
  await page.click('注册并登录')
  assert.match(page.status(), /已注册/)
  assert.doesNotMatch(page.status(), /云端已有更新/)
  await page.click('已有账号')
  await page.enter('鹿鸣')
  assert.equal(page.d.querySelectorAll('.m22-row').length, 1)
  clock += 13 * 60 * 60 * 1000
  await page.click('刷新列表')
  assert.match(page.status(), /登录已失效/)
  assert.ok(page.button('登录'))
  assert.equal(page.d.querySelectorAll('.m22-row').length, 0)
})

test('M22 signed-in panel queues, cancels and checks one inspection on the selected version', async (t) => {
  let clock = Date.now()
  const hub = openHub({ path: ':memory:', clock: () => clock })
  t.after(() => hub.close())
  const page = await device(t, hub)
  await page.enter('深林', true)
  await page.upload()
  const picker = page.d.querySelector('select[aria-label=巡检时间]')
  picker.value = '60'
  picker.dispatchEvent(new page.w.Event('change', { bubbles: true }))
  await wait()
  await page.click('安排巡检')
  await until(() => !!page.button('撤销巡检'), page.status)
  await page.click('撤销巡检')
  await until(() => page.d.body.textContent.includes('已撤销本次巡检'), page.status)
  await page.click('安排巡检')
  clock += 61000
  await page.click('查看巡检结果')
  await until(() => page.d.querySelector('pre')?.textContent.includes('工作交付 0 单'), page.status)
  assert.ok(page.button('安排巡检').disabled)
  const jobs = page.requests.filter((v) => v.action === 'inspection')
  assert.deepEqual(
    jobs.map((v) => v.op),
    ['queue', 'cancel', 'queue', 'status'],
  )
  assert.ok(jobs.every((v) => v.version === 1 && v.id === jobs[0].id))
})
