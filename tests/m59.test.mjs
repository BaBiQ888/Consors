import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { openTenants } from '../backend/dist/modules/organization/application/tenants.js'
import { load } from './load.mjs'

const { tenantReport, tenantUnits, tenantMatrix } = await load('frontend/modules/organization/application/tenants.ts')
const users = ['Alice', 'Bob', 'Clara', 'Drew', 'Eva', 'Fiona']
function setup(t, disk = false) {
  const dir = disk ? mkdtempSync(join(tmpdir(), 'consors59-')) : null
  const path = dir ? join(dir, 'org.sqlite') : ':memory:'
  let time = 1800000000000
  const clock = () => time
  let db = new DatabaseSync(path)
  db.exec('CREATE TABLE cloud_users(id TEXT PRIMARY KEY, account TEXT UNIQUE, display TEXT)')
  for (const u of users)
    db.prepare('INSERT INTO cloud_users VALUES(?,?,?)').run(u, u.toLowerCase(), u)
  let api = openTenants(db, clock)
  t.after(() => {
    db.close()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })
  const request = (...args) => api.request(...args)
  const create = (name = '春日市集', user = 'Alice') => request(user, { op: 'create', name }).tenant
  const read = (id, user = 'Alice') => request(user, { op: 'get', tenant: id }).tenant
  const apply = (org, op, fields = {}, actor = 'Alice') =>
    request(actor, { op, tenant: org.id, version: org.version, ...fields }).tenant
  const joinOrg = (org, username, role = 'viewer', issuer = 'Alice', department = null) => {
    const next = apply(org, 'invite', { username, role, department }, issuer)
    const invitation = next.pending.find((i) => i.username === username).id
    return request(username, { op: 'join', invitation }).tenant
  }
  return {
    request,
    create,
    read,
    apply,
    joinOrg,
    get db() {
      return db
    },
    require: (...a) => api.require(...a),
    audit: (...a) => api.audit(...a),
    advance: (n) => {
      time += n
    },
    restart: () => {
      db.close()
      db = new DatabaseSync(path)
      api = openTenants(db, clock)
    },
  }
}
const fails = (fn, status) =>
  assert.throws(fn, (e) => e.name === 'CloudError' && e.status === status)

test('M59 · 独立组织与 M22 账号关联，重启后同名组织隔离，禁止伪造主体', (t) => {
  const { request, read, apply, create, restart, require } = setup(t, true)
  const a = create(),
    b = create('春日市集', 'Bob')
  assert.notEqual(a.id, b.id)
  fails(() => create(), 409)
  fails(() => request('unknown', { op: 'list' }), 401)
  fails(() => request('Bob', { op: 'get', tenant: a.id, user: 'Alice' }), 400)
  fails(() => request('Bob', { op: '__proto__' }), 400)
  fails(() => request('Bob', { op: 'get', tenant: a.id, role: 'owner' }), 400)
  fails(
    () =>
      request('Bob', { op: 'invite', tenant: a.id, role: 'admin', username: 'Clara', version: 1 }),
    403,
  )
  fails(() => read(a.id, 'Bob'), 403)
  fails(() => request('Alice', { op: 'create', name: 'A\u202eB' }), 400)
  fails(() => require('Alice', b.id, 'dispatch'), 403)
  const v2 = apply(a, 'department', { name: '东厅' })
  fails(() => apply(a, 'department', { name: '西厅' }), 409)
  restart()
  assert.equal(read(a.id).departments[0].name, '东厅')
  assert.equal(read(a.id).version, v2.version)
  assert.equal(read(b.id, 'Bob').departments.length, 0)
  assert.deepEqual(
    request('Alice', { op: 'list' }).tenants.map((t) => t.id),
    [a.id],
  )
  assert.deepEqual(request('Clara', { op: 'list' }), { tenants: [], invitations: [] })
})

test('M59 · 邀请只允许目标账号使用一次，可撤销、拒绝、超时，加入前不暴露组织详情', (t) => {
  const { request, apply, read, create, advance } = setup(t)
  const org = create()
  const invite = apply(org, 'invite', { username: 'ＢＯＢ', role: 'operator' })
  const invitation = invite.pending[0].id
  const inbox = request('Bob', { op: 'list' })
  assert.equal(inbox.invitations.length, 1)
  assert.equal(inbox.invitations[0].name, org.name)
  assert.ok(!JSON.stringify(inbox).includes(org.id))
  fails(() => read(org.id, 'Bob'), 403)
  fails(() => request('Clara', { op: 'join', invitation }), 404)
  fails(() => request('Bob', { op: 'join', invitation, role: 'admin' }), 400)
  fails(() => apply(invite, 'invite', { username: 'Bob', role: 'operator' }), 409)
  const cancelled = apply(invite, 'cancel', { invitation })
  fails(() => request('Bob', { op: 'join', invitation }), 404)
  const next = apply(cancelled, 'invite', { username: 'Bob', role: 'viewer' })
  request('Bob', { op: 'decline', invitation: next.pending[0].id })
  const final = apply(read(org.id), 'invite', { username: 'Bob', role: 'viewer' })
  advance(86400000)
  assert.deepEqual(request('Bob', { op: 'list' }).invitations, [])
  fails(() => request('Bob', { op: 'join', invitation: final.pending[0].id }), 404)
  const valid = apply(read(org.id), 'invite', { username: 'Bob', role: 'operator' }).pending[0].id
  request('Bob', { op: 'join', invitation: valid })
  fails(() => request('Bob', { op: 'join', invitation: valid }), 404)
  assert.equal(read(org.id, 'Bob').role, 'operator')
})

test('M59 · 五个角色以数据库权限为准，禁止自提权、管理员越级授权、退出后访问', (t) => {
  const { request, apply, joinOrg, read, create, require } = setup(t)
  const org = create()
  for (const [i, role] of Object.keys(tenantMatrix).entries()) {
    const user = users[i]
    const current = i ? joinOrg(read(org.id), user, role) : org
    assert.equal(current.role, role)
    assert.deepEqual(current.permissions, tenantMatrix[role])
    for (const permission of ['read', 'dispatch', 'bill', 'manage', 'toString']) {
      const call = () => require(user, org.id, permission)
      if (tenantMatrix[role].includes(permission))
        assert.deepEqual(call(), { tenant: org.id, user, role })
      else fails(call, 403)
    }
    if (!tenantMatrix[role].includes('manage')) {
      assert.deepEqual(current.pending, [])
      assert.deepEqual(current.events, [])
      fails(() => apply(current, 'department', { name: '临时组' }, user), 403)
    }
  }
  const v = read(org.id)
  fails(() => apply(v, 'leave'), 403)
  fails(() => apply(v, 'revoke', { username: 'Alice' }, 'Bob'), 403)
  fails(() => apply(v, 'revoke', { username: 'Drew' }, 'Bob'), 403)
  fails(() => apply(v, 'update', { username: 'Bob', role: 'owner' }, 'Bob'), 403)
  fails(() => apply(v, 'update', { username: 'Clara', role: 'admin' }, 'Bob'), 403)
  for (const role of ['owner', 'finance', 'admin', '__proto__'])
    fails(() => apply(v, 'invite', { username: 'Fiona', role }, 'Bob'), 403)
  const promoted = apply(v, 'update', { username: 'Eva', role: 'operator' }, 'Bob')
  assert.ok(require('Eva', org.id, 'dispatch'))
  const pending = apply(promoted, 'invite', { username: 'Fiona', role: 'operator' }, 'Bob')
  const demoted = apply(pending, 'update', { username: 'Bob', role: 'viewer' })
  fails(() => require('Bob', org.id, 'manage'), 403)
  fails(() => request('Fiona', { op: 'join', invitation: pending.pending[0].id }), 404)
  assert.equal(demoted.pending.length, 0)
  const revoked = apply(demoted, 'revoke', { username: 'Eva' })
  fails(() => require('Eva', org.id, 'dispatch'), 403)
  apply(revoked, 'leave', {}, 'Bob')
  fails(() => read(org.id, 'Bob'), 403)
  assert.deepEqual(request('Bob', { op: 'list' }).tenants, [])
})

test('M59 · 分层部门与成员归属不可跨组织，阻断环路及删除仍使用的部门', (t) => {
  const { apply, joinOrg, read, create } = setup(t)
  const org = apply(create(), 'department', { name: '运营' })
  const parent = org.departments[0].id
  const nested = apply(org, 'department', { name: '接待', parent })
  const id = nested.departments[1].id
  const other = create('另一组织')
  assert.deepEqual(
    tenantUnits(nested.departments).map((d) => d.path),
    ['运营', '运营 / 接待'],
  )
  assert.deepEqual(tenantUnits(nested.departments, parent), [])
  fails(() => apply(nested, 'editDepartment', { id: parent, name: '运营', parent: id }), 409)
  fails(() => apply(nested, 'removeDepartment', { id: parent }), 409)
  fails(() => apply(other, 'removeDepartment', { id }), 404)
  fails(() => apply(other, 'department', { name: '无效引用', parent: id }), 409)
  fails(() => apply(other, 'invite', { username: 'Bob', role: 'operator', department: id }), 409)
  const inv = apply(nested, 'invite', { username: 'Clara', role: 'finance', department: id })
  fails(() => apply(inv, 'removeDepartment', { id }), 409)
  joinOrg(inv, 'Bob', 'operator', 'Alice', id)
  const cancelled = apply(read(org.id), 'cancel', { invitation: inv.pending[0].id })
  assert.equal(cancelled.members.find((m) => m.username === 'Bob').department, id)
  fails(() => apply(cancelled, 'removeDepartment', { id }), 409)
  const moved = apply(cancelled, 'update', { username: 'Bob', role: 'operator', department: null })
  const deleted = apply(moved, 'removeDepartment', { id })
  const edited = apply(deleted, 'editDepartment', { id: parent, name: '志愿者', parent: null })
  assert.deepEqual(
    edited.departments.map((d) => d.name),
    ['志愿者'],
  )
})

test('M59 · 组织和审计原子提交，保留近 500 项及固定操作名，匿名导出不含账号与正文', (t) => {
  const { read, create, joinOrg, audit, db, apply } = setup(t)
  const org = create(),
    other = create('组织乙')
  joinOrg(org, 'Bob', 'operator')
  const before = read(org.id)
  fails(() => audit('Bob', org.id, 'billing.checkout'), 403)
  fails(() => audit('Bob', org.id, '秘密正文'), 400)
  fails(() => audit('Bob', other.id, 'job.complete'), 403)
  audit('Bob', org.id, 'job.submit')
  audit('Bob', org.id, 'job.complete')
  audit('Alice', org.id, 'billing.sync')
  const entries = read(org.id).events
  assert.deepEqual(
    entries.slice(0, 3).map((r) => r.action),
    ['billing.sync', 'job.complete', 'job.submit'],
  )
  assert.equal(read(other.id).events.length, 1)
  assert.equal(read(org.id).version, before.version)
  const output = tenantReport(entries)
  assert.equal(output.events[1].actor, output.events[2].actor)
  assert.notEqual(output.events[0].actor, output.events[1].actor)
  assert.doesNotMatch(JSON.stringify(output), /Alice|Bob|春日市集|秘密正文/)
  for (let i = 0; i < 502; i++) audit('Bob', org.id, 'job.complete')
  assert.equal(read(org.id).events.length, 500)
  assert.equal(read(org.id).events.at(-1).seq, entries.length + 3)
  db.exec(
    "CREATE TRIGGER failAudit BEFORE INSERT ON org59_events BEGIN SELECT RAISE(ABORT, 'test'); END",
  )
  fails(() => apply(before, 'revoke', { username: 'Bob' }), 503)
  assert.ok(read(org.id, 'Bob'))
})

const panel = await build({
  stdin: {
    contents: [
      "import {createRoot} from 'react-dom/client'",
      "import Panel from './frontend/modules/organization/views/TenantsPanel'",
      "import {setSession} from './frontend/modules/platform/application/cloud'",
      "import {getTenant} from './frontend/modules/organization/hooks/enterprise'",
      'window.login=(name)=>setSession(name ? {session:name,username:name,expires:Date.now()+3600000}:undefined)',
      'window.chosen=getTenant',
      "createRoot(document.querySelector('main')).render(<Panel navigate={id=>window.visited=id}/>)",
    ].join('\n'),
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  format: 'iife',
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})
async function screen(t, request, online = true) {
  const errors = []
  const console = new VirtualConsole()
  console.on('jsdomError', (e) => errors.push(e.message))
  const dom = new JSDOM(
    (online ? '<meta name="consors-cloud" data-token="test">' : '') + '<main></main>',
    {
      url: 'https://station.invalid/',
      runScripts: 'outside-only',
      virtualConsole: console,
    },
  )
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  w.fetch = async (path, opts) => {
    assert.equal(path, '/api/cloud')
    assert.equal(opts.headers['X-Consors'], 'test')
    const { module, session, command, action } = JSON.parse(opts.body)
    assert.equal(action, 'enterprise')
    assert.equal(module, 59)
    try {
      return Response.json(await request(session, command))
    } catch (e) {
      return Response.json({ error: e.message }, { status: e.status || 500 })
    }
  }
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.eval(panel.outputFiles[0].text)
  const get = (s) => d.querySelector(s)
  const button = (text) =>
    [...d.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === text || b.getAttribute('aria-label') === text,
    )
  async function until(fn) {
    for (let i = 0; i < 200; i++) {
      const found = fn()
      if (found) return found
      await delay(15)
    }
    assert.fail('未找到预期状态 ' + d.body.textContent.slice(0, 350))
  }
  const press = async (label) => {
    const b = await until(() => {
      const b = button(label)
      return b && !b.matches(':disabled') && b
    })
    b.click()
    await delay(20)
  }
  async function input(label, value) {
    const el = get('[aria-label="' + label + '"]')
    assert.ok(el, label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    await delay(20)
  }
  await until(() => get('.m59'))
  return { w, d, get, until, press, input, button }
}
test('M59 · 登录引导、界面创建和邀请、切换身份、转交、撤权刷新', async (t) => {
  const { request } = setup(t)
  const { w, d, get, until, press, button, input } = await screen(t, request)
  await press('前往云端同步')
  assert.equal(w.visited, 22)
  w.login('Alice')
  await until(() => get('[aria-label="组织名称"]'))
  await input('组织名称', '春日市集')
  await press('创建组织')
  await until(() => get('.m59-lead'))
  const id = w.chosen()
  assert.match(id, /^[a-f0-9]{32}$/)
  await press('前往分布式调度')
  assert.equal(w.visited, 60)
  await press('前往计费')
  assert.equal(w.visited, 61)
  await input('被邀请账号', 'Bob')
  await input('邀请角色', 'operator')
  await press('发送邀请')
  await until(() => button('撤销邀请'))
  w.login('Bob')
  await until(() => button('接受邀请'))
  assert.equal(w.chosen(), '')
  assert.ok(!button('前往计费'))
  await press('接受邀请')
  await until(() => get('.m59-lead'))
  assert.equal(w.chosen(), id)
  assert.ok(!button('导出匿名记录'))
  assert.ok(!button('发送邀请'))
  assert.ok(!button('前往计费'))
  assert.match(get('.m59-lead').textContent, /调度员/)
  request('Alice', { op: 'revoke', tenant: id, version: 3, username: 'Bob' })
  await press('刷新组织')
  await until(() => !get('.m59-lead'))
  assert.equal(w.chosen(), '')
  assert.doesNotMatch(d.body.textContent, /春日市集/)
  w.login()
  await until(() => button('前往云端同步'))
  assert.ok(!get('[aria-label="组织名称"]'))
})
test('M59 · 离线权限表可用，旧账号的异步响应不会进入新账号界面', async (t) => {
  const offline = await screen(t, () => assert.fail(), false)
  assert.ok(offline.get('table'))
  assert.ok(!offline.button('创建组织'))
  const { request, create } = setup(t)
  create('第一组织', 'Alice')
  create('第二组织', 'Bob')
  let release
  const pending = new Promise((r) => {
    release = r
  })
  let arrived = false
  const { w, d, get, until } = await screen(t, async (user, cmd) => {
    if (user === 'Alice') {
      arrived = true
      await pending
    }
    return request(user, cmd)
  })
  w.login('Alice')
  await until(() => arrived)
  w.login('Bob')
  await until(() => get('.m59-lead')?.textContent.includes('第二组织'))
  release()
  await delay(60)
  assert.doesNotMatch(d.body.textContent, /第一组织|Alice/)
  assert.equal(w.localStorage.length, 0)
})

test('M59 · 导出重新核对权限，管理员在另一端被移除后不能继续导出已打开的审计', async (t) => {
  const { request, read, create, joinOrg, apply } = setup(t)
  const org = create()
  joinOrg(org, 'Bob', 'admin')
  const { w, get, until, press } = await screen(t, request)
  const files = []
  w.Blob = Blob
  w.URL.createObjectURL = (blob) => {
    files.push(blob)
    return 'blob:placeholder'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = () => {}
  w.login('Bob')
  await until(() => get('.m59-audit'))
  await press('导出匿名记录')
  const report = await files.at(-1).text()
  assert.doesNotMatch(report, /Alice|Bob|春日市集/)
  assert.equal(JSON.parse(report).events.length, 3)
  apply(read(org.id), 'revoke', { username: 'Bob' })
  await press('导出匿名记录')
  await until(() => !get('.m59-audit'))
  assert.equal(files.length, 1)
})

test('M59 · 组织变更和撤销关联执行能力同一事务，清理失败时回滚', (t) => {
  const store = setup(t),
    org = store.create()
  store.joinOrg(org, 'Bob', 'admin')
  const calls = []
  let blocked = true
  const api = openTenants(store.db, Date.now, (id) => {
    assert.equal(id, org.id)
    fails(() => store.require('Bob', id, 'manage'), 403)
    calls.push(id)
    if (blocked) throw Error('模拟关联清理故障')
  })
  const cmd = { op: 'update', tenant: org.id, version: 3, username: 'Bob', role: 'viewer' }
  fails(() => api.request('Alice', cmd), 503)
  assert.ok(store.require('Bob', org.id, 'manage'))
  assert.equal(store.read(org.id).version, 3)
  blocked = false
  api.request('Alice', cmd)
  fails(() => store.require('Bob', org.id, 'manage'), 403)
  api.request('Bob', { op: 'leave', tenant: org.id, version: 4 })
  assert.equal(calls.length, 3)
})
