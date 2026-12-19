import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { checkStation } from '../scripts/m31-check.mjs'
import { load } from './load.mjs'

const [m, office, sync, merge] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/projects/documents.ts', 'frontend/modules/platform/application/cloud.ts', 'frontend/modules/platform/application/sync.ts'].map((id) => load(id)),
)
const account = {
  action: 'register',
  username: '清泉',
  password: 'temporary-test-password',
  device: '办公室 Mac',
}
const source = (text) => ({ title: '发布单', source: '', content: { kind: 'docx', text } })
const portable = (c) => sync.prepareSnapshot(c).raw
const company = m.makeCompany('清泉软件', true)
const raw = portable(company)
const httpError = (status) => ({ name: 'CloudError', status })

test('M31 · session labels, own-account revocation, no exported tokens and legacy session labels', async (t) => {
  const hub = openHub({ path: ':memory:' })
  t.after(() => hub.close())
  const req = hub.request
  await assert.rejects(req({ ...account, device: 'bad\nname' }), httpError(400))
  const a = await req(account)
  const b = await req({ ...account, action: 'login', device: '家里 Mac' })
  const c = await req({ ...account, username: '异账号', device: undefined })
  const { devices } = await req({ action: 'devices', session: a.session })
  assert.deepEqual(
    devices.map((d) => [d.device, d.current]),
    [
      ['办公室 Mac', true],
      ['家里 Mac', false],
    ],
  )
  assert.ok(devices.every((row) => row.id !== a.session && row.id !== b.session))
  assert.doesNotMatch(JSON.stringify(devices), /session|hashed|password/i)
  assert.equal(
    (await req({ action: 'devices', session: c.session })).devices[0].device,
    '未命名浏览器',
  )
  const kick = { action: 'disconnect', id: devices[1].id, session: a.session }
  await assert.rejects(req({ ...kick, session: c.session }), httpError(404))
  await assert.rejects(req({ ...kick, session: b.session }), httpError(404))
  assert.equal((await req(kick)).devices.length, 1)
  await assert.rejects(req({ action: 'list', session: b.session }), httpError(401))
  assert.equal((await req({ action: 'devices', session: a.session })).devices[0].current, true)
})

test('M31 · history rolls forward atomically, is user-scoped, persisted, bounded and version-pinned', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'consors-m31-'))
  const path = join(root, 'history.sqlite')
  let hub = openHub({ path })
  t.after(async () => {
    hub.close()
    await rm(root, { recursive: true, force: true })
  })
  const { session } = await hub.request(account)
  const other = await hub.request({ ...account, username: '其他账户' })
  const station = await hub.request({ action: 'station' })
  const push = { action: 'push', session, raw, base: 0, retain: true }
  const { item } = await hub.request(push)
  assert.equal(item.device, account.device)
  const history = { action: 'history', session, id: item.id }
  for (let i = 1; i <= 11; i++) {
    const next = portable({ ...company, name: '发布' + (i + 1) })
    await hub.request({ ...push, id: item.id, base: i, raw: next })
  }
  await assert.rejects(hub.request({ ...push, id: item.id, base: 8 }), httpError(409))
  await assert.rejects(hub.request({ ...push, id: item.id, base: 12, raw: '{}' }), httpError(400))
  hub.close()
  hub = openHub({ path })
  assert.notDeepEqual(await hub.request({ action: 'station' }), station)
  const { items, current } = await hub.request(history)
  assert.equal(current, 12)
  assert.deepEqual(
    items.map((i) => i.version),
    [11, 10, 9, 8, 7, 6, 5, 4],
  )
  const revision = { ...history, action: 'revision', version: 4 }
  for (const command of [history, revision])
    await assert.rejects(hub.request({ ...command, session: other.session }), httpError(404))
  await assert.rejects(hub.request({ ...revision, version: 3 }), httpError(404))
  const old = await hub.request(revision)
  assert.equal(old.item.name, '发布4')
  assert.equal(m.restore(old.raw, []).name, '发布4')
  assert.equal((await hub.request({ ...history, action: 'pull' })).item.name, '发布12')
})

test('M31 · three-way merge retains independent edits, forces explicit choices and forks file lineage and notes', () => {
  const base = structuredClone(company)
  const id = office.saveRevision(base, source('原版'))
  office.addNote(base, id, 1, '', '检查数字')
  const left = structuredClone(base),
    right = structuredClone(base)
  left.staff[0].name = '晴雪'
  right.staff[1].name = '白雨'
  for (const [branch, text] of [
    [left, '本地'],
    [right, '云端'],
  ]) {
    office.saveRevision(branch, source(text), id, 1)
    office.saveRevision(branch, { ...source(text), title: text + '新增的文档' })
    branch.name = text
  }
  const merged = merge.planMerge(...[base, left, right].map(portable))
  assert.equal(merged.conflicts.length, 2)
  assert.throws(() => merged.combine({}), /全部/)
  const key = merged.conflicts.find((d) => d.both).key
  assert.throws(() => merged.combine({ [key]: 'both', name: 'both' }), /全部/)
  const res = m.restore(merged.combine({ [key]: 'both', name: 'local' }).raw, [])
  assert.equal(res.name, '本地')
  assert.deepEqual(
    res.staff.slice(0, 2).map((s) => s.name),
    ['晴雪', '白雨'],
  )
  const files = res.m18.files
  assert.equal(files.length, 4)
  const branches = files.filter((f) => f.versions.length === 2)
  assert.deepEqual(
    branches.map((f) => f.versions.at(-1).content.text).sort(),
    ['云端', '本地'].sort(),
  )
  assert.notEqual(branches[0].notes[0].id, branches[1].notes[0].id)
  assert.equal(
    files.every((f) => f.versions.length === 1 || f.versions[1].parent === 1),
    true,
  )
  assert.equal(left.m18.files.length, 2)
  assert.equal(right.m18.files.length, 2)
  const dropped = structuredClone(base)
  dropped.m18.files = []
  const deletion = merge.planMerge(...[base, left, dropped].map(portable))
  assert.equal(deletion.conflicts[0].both, false)
  assert.equal(m.restore(deletion.combine({ [key]: 'remote' }).raw, []).m18.files.length, 1)
  assert.throws(
    () =>
      merge.planMerge(
        raw,
        raw,
        m.backup({ ...company, m14: { installed: [{ owners: ['editor'] }] } }),
      ),
    /授权/,
  )
})

test('M31 · invalid references after merging valid snapshots fail closed', () => {
  const left = structuredClone(company),
    right = structuredClone(company)
  left.staff[0].boss = left.staff[1].id
  right.staff[1].boss = right.staff[0].id
  const result = merge.planMerge(raw, portable(left), portable(right))
  assert.throws(() => result.combine({}), /失效/)
})

async function site(t, normal = false) {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const opts = cloudSettings({ CONSORS_CLOUD_PORT: String(port) })
  const db = openHub({ path: ':memory:' })
  const html = '<html><head></head><body><main></main></body></html>'
  const handle = createHandler(
    opts,
    html,
    () => assert.fail('no external network'),
    normal ? {} : undefined,
    db,
  )
  server.on('request', httpListener(handle, opts))
  t.after(async () => {
    server.closeIdleConnections()
    await new Promise((resolve) => server.close(resolve))
    db.close()
  })
  return { port, origin: opts.origin, db }
}

test('M31 · station check compares two connections and refuses ordinary workstations', async (t) => {
  const first = await site(t),
    second = await site(t),
    workspace = await site(t, true)
  const { code } = await checkStation(first.port)
  assert.equal(code, (await checkStation(first.port)).code)
  assert.notEqual(code, (await checkStation(second.port)).code)
  await assert.rejects(checkStation(workspace.port), /独立/)
  await assert.rejects(checkStation('4400/'), /端口/)
})

async function twoPanels(t, origin) {
  const host = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {useState} from 'react'
      import {createRoot} from 'react-dom/client'
      import M22 from './frontend/modules/platform/views/CloudPanel'
      import {makeCompany,restore} from './shared/domain/office/model'
      import {saveRevision} from './shared/domain/projects/documents'
      window.companies=[makeCompany('清泉软件',true)]
      function Host(){
        const [c,set]=useState(window.companies[0])
        window.edit=(text)=>{
          saveRevision(c,{title:text,source:'',content:{kind:'docx',text}})
          set({...c})
        }
        return <M22 key={c.id} c={c} notify={()=>{}} canWrite={()=>!window.stale} importSnapshot={(raw,after)=>{
          const restored=restore(raw,window.companies)
          window.companies.push(restored)
          after?.(restored)
          set(restored)
          return restored.id
        }}/>
      }
      createRoot(document.querySelector('main')).render(<Host/>)
    `,
    },
    write: false,
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  async function open() {
    const errors = [],
      requests = []
    const dom = new JSDOM(await (await fetch(origin + '/')).text(), {
      url: origin,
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
    Object.assign(w, {
      TextEncoder,
      TextDecoder,
      structuredClone,
      fetch: (path, options) => {
        assert.equal(path, '/api/cloud')
        requests.push(JSON.parse(options.body).action)
        return fetch(origin + path, { ...options, headers: { ...options.headers, origin } })
      },
    })
    w.eval(host.outputFiles[0].text)
    const one = (q) => d.querySelector(q)
    const ready = async () => {
      for (let i = 0; i < 300; i++) {
        await wait(20)
        if (one('.m22[aria-busy=false]')) return
      }
      assert.fail('设备无响应 ' + d.body.textContent.slice(0, 200))
    }
    const button = (name) =>
      [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
    const click = async (...names) => {
      for (const name of names) {
        const el = typeof name === 'string' ? button(name) : name
        assert.ok(el && !el.disabled, '不可用 ' + name + ' ' + d.body.textContent.slice(0, 400))
        el.click()
        await ready()
      }
    }
    const login = async (device, create = false) => {
      if (create) await click('注册账号')
      for (const [key, val] of Object.entries({
        username: account.username,
        password: account.password,
        device,
      }))
        one('[name="' + key + '"]').value = val
      await click(create ? '注册并登录' : '登录')
    }
    const approve = async (label) => {
      await click(one('.m22-confirm input'), label)
      await ready()
    }
    await ready()
    return { w, d, requests, click, approve, login, one, button, ready }
  }
  return Promise.all([open(), open()])
}

test('M31 · two independent UI clients on loopback merge documents, publish v3, restore v1 and revoke one session', async (t) => {
  const { origin, port } = await site(t)
  const [a, b] = await twoPanels(t, origin)
  await a.click('核对同步站')
  assert.ok(a.d.body.textContent.includes((await checkStation(port)).code))
  await a.login('办公室 Mac', true)
  await a.click('新建云端快照')
  a.w.stale = true
  await a.approve('确认上传')
  assert.equal(a.requests.includes('push'), false)
  a.w.stale = false
  await a.click('确认上传')
  a.w.stale = true
  await a.click('安排巡检')
  assert.equal(a.requests.includes('inspection'), false)
  a.w.stale = false
  await b.login('家里 Mac')
  await b.click('拉取副本')
  await b.approve('确认导入副本')
  a.w.edit('办公室清单')
  b.w.edit('在家修改')
  await a.ready()
  await b.ready()
  await b.click('更新云端快照')
  assert.match(b.one('.m22-confirm h3').textContent, /清泉软件$/)
  await b.approve('确认上传')
  await a.click('更新云端快照')
  await a.approve('确认上传')
  assert.match(a.d.body.textContent, /云端已有更新/)
  await a.click('刷新列表', '核对并合并')
  assert.ok(a.button('创建合并副本').disabled)
  await a.approve('创建合并副本')
  assert.equal(a.w.companies.length, 2)
  assert.equal(a.w.companies[0].m18.files.length, 1)
  assert.equal(a.w.companies[1].m18.files.length, 2)
  assert.equal(a.requests.filter((x) => x === 'push').length, 2)
  await a.click('更新云端快照')
  await a.approve('确认上传')
  assert.match(a.d.body.textContent, /当前为 v3/)
  await b.click('刷新列表', '查看历史', '恢复 v1 副本')
  await b.approve('确认导入副本')
  assert.equal(b.w.companies.at(-1).m18, undefined)
  assert.ok(b.button('新建云端快照'))
  await b.click('拉取副本')
  await b.approve('确认导入副本')
  assert.equal(b.w.companies.at(-1).m18.files.length, 2)
  await a.click('登录设备')
  const outsider = [...a.d.querySelectorAll('.m31-session')].find((el) =>
    el.textContent.includes('家里 Mac'),
  )
  assert.ok(outsider)
  await a.click(outsider.querySelector('button'), '确认撤销登录')
  await b.click('刷新列表')
  assert.match(b.d.body.textContent, /登录已失效/)
  assert.equal(b.w.companies.at(-1).m18.files.length, 2)
  assert.doesNotMatch(JSON.stringify(b.w.localStorage), /temporary-test-password|家里 Mac/)
})

test('M31 · 合并后最新的本地复盘不能排在共同版本及较早的远端复盘之后', async () => {
  const [practice, recap] = await Promise.all([load('frontend/demos/operationsDemo.ts'), load('shared/domain/projects/retrospective.ts')])
  const base = await practice.practiceCompany()
  const row = recap.deliveries(base).find((d) => d.approved)
  const draft = { name: '核对', note: '共同版本', steps: ['检查引文'] }
  // The clock on the device that wrote the common version can be ahead of both clients.
  const initial = recap.record(base, row, draft, '', 400)
  const local = structuredClone(base)
  const remote = structuredClone(base)
  const newer = recap.record(local, row, { ...draft, note: '本地修订' }, initial.id, 300)
  const older = recap.record(remote, row, { ...draft, note: '远端修订' }, initial.id, 200)
  const plan = merge.planMerge(...[base, local, remote].map(portable))
  assert.deepEqual(plan.conflicts, [])
  const copy = m.restore(plan.combine({}).raw, [])
  assert.deepEqual(copy.m26.entries, [newer, older, initial])
  assert.throws(() => recap.record(copy, row, draft, older.id), /新复盘/)
  recap.record(copy, row, { ...draft, note: '合并后核对' }, newer.id)
})
