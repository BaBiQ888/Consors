import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openCloud } from '../backend/dist/modules/organization/application/station.js'
import { load } from './load.mjs'

const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const company = makeCompany('晨岛 · 设计部', true)
const raw = backup(company)
const account = { username: 'CEO_小夏', password: 'demo-password-for-tests' }
const register = { action: 'register', ...account }
const login = { action: 'login', ...account }
const create = { action: 'push', base: 0, raw }
const status = (n) => ({ name: 'CloudError', status: n })
const cloud = (t, opts = {}) => {
  const service = openCloud({ path: ':memory:', ...opts })
  t.after(() => service.close())
  return service
}
async function disk(t) {
  const dir = await mkdtemp(join(tmpdir(), 'consors-cloud-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return join(dir, 'cloud.sqlite')
}

test('M22 cloud · restart persists a real company, hashes secrets, and supports independent devices', async (t) => {
  const path = await disk(t)
  let db = cloud(t, { path, invite: 'registration-test' })
  await assert.rejects(db.request(register), status(403))
  const a = await db.request({ ...register, invite: 'registration-test' })
  assert.deepEqual(Object.keys(a).sort(), ['expires', 'session', 'username'])
  assert.equal(a.username, account.username)
  assert.match(a.session, /^[a-f0-9]{64}$/)
  const { item } = await db.request({ ...create, session: a.session })
  assert.equal(item.version, 1)
  assert.notEqual(item.id, company.id)
  assert.equal(item.name, company.name)
  assert.equal(item.bytes, Buffer.byteLength(raw))
  db.close()
  const persisted = await readFile(path)
  for (const secret of [account.password, a.session, 'registration-test'])
    assert.ok(!persisted.includes(secret))
  db = cloud(t, { path, invite: 'new-registration-test' })
  const b = await db.request({ ...login, username: ' ｃｅｏ_小夏 ' })
  assert.notEqual(a.session, b.session)
  assert.deepEqual((await db.request({ action: 'list', session: a.session })).items, [item])
  const saved = await db.request({ action: 'pull', session: b.session, id: item.id })
  assert.deepEqual(saved, { item, raw })
  const copy = restore(saved.raw, [company])
  assert.notEqual(copy.id, company.id)
  assert.deepEqual(copy.staff, company.staff)
  assert.deepEqual(await db.request({ action: 'logout', session: a.session }), { ok: true })
  await assert.rejects(db.request({ action: 'list', session: a.session }), status(401))
  assert.deepEqual((await db.request({ action: 'list', session: b.session })).items, [item])
})

test('M22 cloud · account isolation holds even for the same local company id and guessed owner', async (t) => {
  const { request } = cloud(t)
  const a = await request(register)
  const b = await request({ ...register, username: '另一位' })
  const first = await request({ ...create, session: a.session })
  const extra = await request({
    ...create,
    raw: backup(makeCompany('第二家', false)),
    session: a.session,
  })
  const other = await request({ ...create, session: b.session })
  assert.notEqual(first.item.id, other.item.id)
  const forged = { session: b.session, owner: a.username, username: a.username, id: first.item.id }
  assert.deepEqual((await request({ ...forged, action: 'list' })).items, [other.item])
  await assert.rejects(request({ ...forged, action: 'pull' }), status(404))
  await assert.rejects(request({ ...forged, ...create, base: 1 }), status(404))
  await assert.rejects(request({ ...forged, ...create, base: 0 }), status(404))
  assert.deepEqual((await request({ action: 'list', session: a.session })).items, [
    extra.item,
    first.item,
  ])
})

test('M22 cloud · conflicting updates on two SQLite connections cannot overwrite a newer version', async (t) => {
  const path = await disk(t)
  const a = cloud(t, { path }),
    b = cloud(t, { path })
  const actor = await a.request(register),
    other = await b.request(login)
  const { item } = await a.request({ ...create, session: actor.session })
  const update = { ...create, base: 1, id: item.id }
  const revisions = ['甲版本', '乙版本'].map((name) => backup({ ...company, name }))
  const race = await Promise.allSettled([
    a.request({ ...update, session: actor.session, raw: revisions[0] }),
    b.request({ ...update, session: other.session, raw: revisions[1] }),
  ])
  const index = race.findIndex((r) => r.status === 'fulfilled')
  assert.notEqual(index, -1)
  assert.equal(race[1 - index].reason.status, 409)
  const received = await b.request({ action: 'pull', id: item.id, session: other.session })
  assert.equal(received.raw, revisions[index])
  assert.equal(received.item.version, 2)
  await assert.rejects(a.request({ ...update, session: actor.session, base: 0 }), status(409))
  assert.equal((await a.request({ ...update, session: actor.session, base: 2 })).item.version, 3)
})

test('M22 cloud · registration uniqueness, failed sign-ins, invalid sessions and exact TTL', async (t) => {
  let now = Date.now()
  const { request } = cloud(t, { clock: () => now })
  const attempts = await Promise.allSettled([
    request(register),
    request({ ...register, username: 'ceo_小夏' }),
  ])
  const ok = attempts.find((v) => v.status === 'fulfilled')
  assert.ok(ok)
  assert.equal(attempts.find((v) => v.status === 'rejected').reason.status, 409)
  const { session, expires } = ok.value
  assert.equal(expires - now, 12 * 60 * 60 * 1000)
  const failed = await Promise.allSettled([
    request({ ...login, password: 'incorrect-password' }),
    request({ ...login, username: 'unknown' }),
  ])
  assert.equal(failed[0].reason.status, 401)
  assert.equal(failed[0].reason.message, failed[1].reason.message)
  for (const invalid of [null, undefined, 42, '0'.repeat(64)]) {
    await assert.rejects(request({ action: 'list', session: invalid }), status(401))
  }
  now = expires - 1
  assert.deepEqual(await request({ action: 'list', session }), { items: [] })
  now = expires
  await assert.rejects(request({ ...create, session }), status(401))
  await assert.rejects(request({ action: 'list', session }), status(401))
  const fresh = await request(login)
  assert.deepEqual(await request({ action: 'list', session: fresh.session }), { items: [] })
})

test('M22 cloud · bounded attempts survive restart and expire without blocking other accounts', async (t) => {
  let now = Date.now()
  const options = { path: await disk(t), invite: 'demo-invite', clock: () => now }
  let db = cloud(t, options)
  for (let i = 0; i < 8; i++) await assert.rejects(db.request(register), status(403))
  db.close()
  db = cloud(t, options)
  await assert.rejects(db.request({ ...login, username: 'ｃｅｏ_小夏' }), status(429))
  await assert.rejects(db.request({ ...register, username: 'different' }), status(403))
  for (let i = 0; i < 39; i++)
    await assert.rejects(db.request({ ...register, username: 'different' + i }), status(403))
  await assert.rejects(db.request({ ...register, username: 'third' }), status(429))
  now += 60000
  const accepted = await db.request({ ...register, invite: 'demo-invite' })
  assert.equal(accepted.username, account.username)
})

test('M22 cloud · reject malformed requests, grants, embedded credentials and oversized payloads atomically', async (t) => {
  const { request } = cloud(t)
  await assert.rejects(request(null), status(400))
  await assert.rejects(request({ ...register, username: ' bad/name ' }), status(400))
  await assert.rejects(request({ ...register, password: 'too short' }), status(400))
  const { session } = await request(register)
  const push = { ...create, session }
  await assert.rejects(request({ ...push, base: 4 }), status(400))
  await assert.rejects(request({ ...push, id: 'custom' }), status(400))
  await assert.rejects(request({ ...push, raw: '中'.repeat(3 * 1024 * 1024) }), status(413))
  const invalid = [
    { name: '   ' },
    { name: 'x'.repeat(25) },
    { tasks: {} },
    { staff: [{ id: 'aa' }, { id: 'aa' }] },
    { duty: {} },
    { m22: {} },
    { m23: {} },
    { m14: { installed: [{ owners: ['worker'] }] } },
    { events: [{ secret: 'must not upload' }] },
    { events: [{ Access_Token: 'must not upload' }] },
    { events: [{ nested: { 'API-Key': 'must not upload' } }] },
  ]
  const envelope = JSON.parse(raw)
  const deep = JSON.stringify(envelope).replace(
    '"events":[',
    '"events":[' + '['.repeat(70) + ']'.repeat(70) + ',',
  )
  for (const bad of [
    null,
    'bad json',
    '{}',
    deep,
    JSON.stringify({ ...envelope, version: 2 }),
    ...invalid.map((overrides) =>
      JSON.stringify({ ...envelope, company: { ...company, ...overrides } }),
    ),
  ]) {
    await assert.rejects(request({ ...push, raw: bad }), status(400))
  }
  assert.deepEqual(await request({ action: 'list', session }), { items: [] })
  const clean = backup({
    ...company,
    m14: { installed: [], receipts: [] },
    events: [{ time: Date.now(), text: '"token" 与 password 是正文中的普通词' + '["'.repeat(70) }],
  })
  assert.equal((await request({ ...push, raw: clean })).item.version, 1)
})

test('M22 cloud · per-user slot quota still permits version updates, closed service fails safely', async (t) => {
  const service = cloud(t)
  const { request } = service
  const { session } = await request(register)
  let item
  for (let i = 0; i < 32; i++) item = (await request({ ...create, session })).item
  await assert.rejects(request({ ...create, session }), status(413))
  assert.equal((await request({ ...create, session, id: item.id, base: 1 })).item.version, 2)
  const other = await request({ ...register, username: 'another' })
  assert.equal((await request({ ...create, session: other.session })).item.version, 1)
  service.close()
  await assert.rejects(request({ action: 'list', session }), status(503))
})
