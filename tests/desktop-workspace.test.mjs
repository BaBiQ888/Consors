import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtemp, rm, readFile, writeFile, readdir, rename, mkdir, symlink, cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'
import { setTimeout as pause } from 'node:timers/promises'
import { load } from './load.mjs'
import { api } from '../shared/dist/contracts/api.js'
import { copySet, inventory } from '../backend/dist/infrastructure/storage/desktop-files.js'
import { DesktopWorkspace } from '../backend/dist/infrastructure/storage/desktop-workspace.js'

const { firstSave, makeCompany } = await load('shared/domain/office/model.ts')
const { desktopImport } = await load('frontend/modules/platform/application/desktopImport.ts')
const { prepareSnapshot } = await load('frontend/modules/platform/application/cloud.ts')
const build = JSON.parse(await readFile('package.json')).version
const client = 'd'.repeat(48)
const key = () => randomBytes(16).toString('hex')

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), '桌面 工作区-'))
  const save = firstSave()
  save.companies.push(makeCompany('第二家公司', true))
  const raw = JSON.stringify(save)
  t.after(() => rm(root, { recursive: true, force: true }))
  return { root, save, raw }
}

async function launch(t, cwd, executable = resolve('backend/dist/bootstrap/desktop.js'), node = process.execPath) {
  const instance = key()
  const child = spawn(node, [executable], { cwd, env: { CONSORS_DESKTOP_INSTANCE: instance } })
  const exit = once(child, 'exit')
  t.after(() => { if (child.exitCode === null) child.kill() })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let seq = 0
  let revision
  async function send(kind, input) {
    const frame = { v: 1, instance, build, seq: ++seq, kind, id: key(), input }
    const body = Buffer.from(JSON.stringify(frame))
    const prefix = Buffer.alloc(4)
    prefix.writeUInt32BE(body.length)
    child.stdin.write(Buffer.concat([prefix, body]))
    const line = await lines.next()
    assert.equal(line.done, false)
    const reply = JSON.parse(line.value)
    assert.equal(reply.seq, seq)
    return reply.result
  }
  const ws = (op, payload = {}) => send('workspace', { op, ...payload })
  async function link(raw, old, override = {}) {
    const binding = await ws('link', { id: old?.id ?? null, client, raw, source: old ? 'ready' : 'new', ...override })
    assert.ok(!binding.error, binding.error)
    revision = (await send('session', {})).token
    return binding
  }
  async function post(company, data, path = api.duty) {
    const part = await send('open', { path, revision, body: JSON.stringify({ company, client, ...data }) })
    if (!part) return null
    const body = JSON.parse(Buffer.from(part.data, 'base64'))
    assert.equal(part.status, 200, body.error)
    return body
  }
  return { ws, link, post, send, async stop() { child.stdin.end(); assert.equal((await exit)[0], 0) } }
}

test('M112 Web 导出先检查再分配新身份，重名不合并，员工权限与未结工作留在原端', () => {
  const original = firstSave().companies[0]
  original.staff[0].agent = { model: '', tools: ['draft_markdown'], system: '仅原端', autonomous: true }
  original.duty = { pending: [{ id: 'old' }], ack: ['uncollected'] }
  const before = structuredClone(original)
  const { raw } = prepareSnapshot(original)
  const { copy, preview } = desktopImport(raw, [original])
  assert.deepEqual(original, before)
  assert.equal(preview.staff, 4)
  assert.match(copy.name, /副本1/)
  assert.notEqual(copy.id, original.id)
  assert.equal(copy.duty, undefined)
  assert.equal(copy.staff[0].agent.autonomous, false)
  assert.deepEqual(copy.staff[0].agent.tools, [])
  assert.equal(copy.staff[0].agent.system, '')
  assert.match(desktopImport(raw, [original, copy]).copy.name, /副本2/)
  for (const bad of ['bad', raw.replace('"version": 1', '"version": 2'), '字'.repeat(3 * 1024 * 1024)])
    assert.throws(() => desktopImport(bad, []))
  for (const extra of [{ token: 'sample' }, { duty: {} }, { m34: {} }, { m14: { installed: [{ owners: ['a'] }] } }]) {
    const value = JSON.parse(raw)
    Object.assign(value.company, extra)
    assert.throws(() => desktopImport(JSON.stringify(value), []))
  }
})

test('M112 移动运行包并重启，保留同名员工、原单和未签收交稿。恢复后可按原编号核对', { timeout: 30000 }, async t => {
  const { root, save, raw } = await fixture(t)
  const [a, b] = save.companies
  const service = await launch(t, root)
  const bound = await service.link(raw)
  assert.equal(await service.post(a.id, { action: 'sync', client: 'e'.repeat(48) }), null)
  const ticket = { id: 'original', kind: 'private', engine: 'extract', name: '摘录',
    target: 'draft', role: '秘书', prompt: '整理主要信息',
    source: { id: 'doc', name: '记录.md', text: '开放日调整为二十八人。' },
    scope: { company: a.id, owner: a.staff[0].id, source: 'doc', task: 'draft' } }
  await service.post(a.id, { action: 'submit', ticket })
  const request = { action: 'sync', pending: [ticket.id] }
  let receipt
  for (let i = 0; i < 100; i++) {
    receipt = (await service.post(a.id, request)).jobs[0]
    if (receipt?.status === 'done') break
    await pause(20)
  }
  assert.match(receipt.result.output.body, /二十八人/)
  assert.deepEqual((await service.post(b.id, request)).jobs, [])
  assert.deepEqual(await service.ws('backup', bound), { ok: true })
  const [set] = (await service.ws('status')).sets
  await service.stop()
  const moved = join(root, '移动后 新位置')
  await mkdir(moved)
  await writeFile(join(moved, 'package.json'), JSON.stringify({ type: 'module', version: build }))
  for (const dir of ['backend/dist', 'shared/dist', 'shared/plugins', 'shared/fixtures'])
    await cp(dir, join(moved, dir), { recursive: true })
  const next = await launch(t, root, join(moved, 'backend/dist/bootstrap/desktop.js'))
  assert.equal(await next.send('session', {}), null)
  assert.ok((await next.ws('link', { raw, id: bound.id, client: null })).error)
  assert.ok((await next.ws('link', { raw, id: key(), client })).error)
  assert.equal((await next.link(raw, bound)).client, client)
  assert.deepEqual((await next.post(a.id, request)).jobs[0], receipt)
  save.active = b.id
  const changed = JSON.stringify(save)
  const commit = await next.ws('commit', { ...bound, raw: changed })
  assert.ok(commit.revision)
  assert.ok((await next.ws('commit', { ...bound, raw })).error)
  assert.deepEqual(await next.ws('restore', { id: bound.id, slot: set.slot }), { ok: true })
  const restored = await next.ws('status')
  assert.equal(restored.sets.length, 2)
  assert.equal(restored.name, a.name)
  await next.link(raw, bound)
  assert.deepEqual((await next.post(a.id, request)).jobs[0], receipt)
  for (let i = 0; i < 2; i++) {
    const reply = await next.post(a.id, { ...request, ack: [ticket.id] })
    assert.equal(reply.jobs.length, 1)
    assert.equal(reply.jobs[0].id, ticket.id)
    assert.equal(reply.totals.used, 0)
  }
  await next.stop()
})

test('M112 整套备份排除密钥和登录，损坏、错版、缺少空间和链接不改变当前数据', async t => {
  const { root, save, raw } = await fixture(t)
  const host = await launch(t, root)
  const bound = await host.link(raw)
  await host.stop()
  const store = new DesktopWorkspace(root, build)
  const before = await readFile(join(root, 'workspace.json'), 'utf8')
  const branch = join(root, 'office-' + JSON.parse(before).slot)
  await writeFile(join(root, '.consors-models.local.json'), 'private-test-value')
  const folder = join(branch, '.consors', 'desktop', key())
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, '交付.txt'), '第 2 版')
  assert.throws(() => copySet(branch, join(root, 'no-space'), inventory(branch), 0), /空间/)
  const link = join(folder, 'link.txt')
  await symlink(join(root, '.consors-models.local.json'), link)
  assert.throws(() => store.maintain({ op: 'backup', ...bound }))
  await rm(link)
  store.maintain({ op: 'backup', ...bound })
  const [backup] = store.status().sets
  const path = join(root, 'office-' + backup.slot)
  assert.deepEqual((await readdir(path)).sort(), ['.consors', 'manifest.json', 'page.json'])
  assert.ok(!(await readdir(join(path, '.consors'))).includes('cloud.sqlite'))
  assert.equal(await readFile(join(path, folder.slice(branch.length), '交付.txt'), 'utf8'), '第 2 版')
  assert.throws(() => store.maintain({ op: 'remove', ...bound, slot: backup.slot }), /至少/)
  const older = new DesktopWorkspace(root, '0.1.0')
  assert.throws(() => older.link({ raw, ...bound }), /新版/)
  await writeFile(join(path, 'page.json'), '{}')
  assert.throws(() => store.maintain({ op: 'restore', ...bound, slot: backup.slot }), /校验/)
  assert.equal(await readFile(join(root, 'workspace.json'), 'utf8'), before)
  assert.equal(store.status().name, save.companies[0].name)
  await mkdir(join(root, 'office-' + key()))
  assert.equal(store.status().revision, bound.revision)
})

test('M112 M111 原目录迁移、已写入页面的崩溃恢复、跨版本回退和缺库保护', async t => {
  const { root, raw, save } = await fixture(t)
  const host = await launch(t, root)
  const bound = await host.link(raw)
  await host.stop()
  const slot = JSON.parse(await readFile(join(root, 'workspace.json'), 'utf8')).slot
  const branch = join(root, 'office-' + slot)
  const legacy = join(root, '旧桌面')
  await mkdir(legacy)
  await cp(join(branch, '.consors'), join(legacy, '.consors'), { recursive: true })
  const store = new DesktopWorkspace(legacy, build)
  assert.equal(store.status().state, 'legacy')
  assert.throws(() => store.link({ source: 'legacy', raw, id: null }))
  const linked = store.link({ source: 'legacy', id: null, raw, client })
  store.initialized()
  save.active = save.companies[1].id
  const next = JSON.stringify(save)
  assert.throws(() => store.link({ raw: next, ...linked }))
  const recovered = store.link({ raw: next, ...linked, pending: linked.revision })
  assert.notEqual(recovered.revision, linked.revision)
  for (let n = 0; n < 12; n++) store.maintain({ op: 'backup', ...recovered })
  assert.throws(() => store.maintain({ op: 'backup', ...recovered }), /上限/)
  const upgraded = new DesktopWorkspace(legacy, '0.101.0')
  const update = upgraded.link({ raw: next, ...recovered })
  const [old] = upgraded.status().sets
  assert.equal(old.build, build)
  upgraded.maintain({ op: 'backup', ...update })
  assert.throws(() => upgraded.maintain({ op: 'backup', ...update }), /上限/)
  for (const item of upgraded.status().sets.filter(s => s.build === build && s.slot !== old.slot))
    upgraded.maintain({ op: 'remove', slot: item.slot, ...update })
  assert.throws(() => upgraded.maintain({ op: 'restore', slot: old.slot, ...update }), /不匹配/)
  store.maintain({ op: 'restore', slot: old.slot, ...update })
  assert.equal(store.status().name, save.companies[1].name)
  const restored = store.link({ raw: next, ...update })
  await rename(join(restored.root, '.consors/harness.sqlite'), join(root, 'missing.sqlite'))
  assert.equal(store.status().state, 'damaged')
  assert.throws(() => store.link({ raw: next, ...restored }), /缺失/)
  store.maintain({ op: 'restore', slot: old.slot, ...restored })
  assert.equal(store.status().state, 'ready')
})

test('M112 大存档顺序回读，过期分块拒绝，清理后仍可恢复，错误权限不签收', async t => {
  const { root, save, raw } = await fixture(t)
  const host = await launch(t, root)
  const binding = await host.link(raw)
  await host.stop()
  const store = new DesktopWorkspace(root, build)
  const changed = JSON.stringify({ ...save, note: '合成内容'.repeat(18000) })
  const { revision } = store.commit({ ...binding, raw: changed })
  const first = store.chunk(revision, 0)
  assert.equal(first.done, false)
  assert.throws(() => store.chunk(revision, 1), /暂停/)
  const bytes = [Buffer.from(first.data, 'base64')]
  for (let offset = bytes[0].length;;) {
    const part = store.chunk(revision, offset)
    const data = Buffer.from(part.data, 'base64')
    bytes.push(data)
    if (part.done) break
    offset += data.length
  }
  assert.equal(Buffer.concat(bytes).toString(), changed)
  assert.throws(() => store.chunk(binding.revision, 0))
  const command = { ...binding, revision, op: 'backup' }
  store.maintain(command)
  store.maintain(command)
  const [one, two] = store.status().sets
  store.maintain({ ...binding, op: 'remove', slot: one.slot })
  assert.equal(store.status().sets.length, 1)
  store.maintain({ ...binding, op: 'restore', slot: two.slot })
  const active = store.link({ raw: changed, ...binding })
  const { chmod } = await import('node:fs/promises')
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    await chmod(active.root, 0o500)
    try {
      assert.throws(() => store.commit({ ...active, raw }), /EACCES|EPERM/)
      assert.equal(store.status().revision, active.revision)
    } finally { await chmod(active.root, 0o700) }
  }
})

test('M112 当前数据库已损坏时能恢复完整副本，并保留故障现场', async t => {
  const { root, raw } = await fixture(t)
  const host = await launch(t, root)
  const bound = await host.link(raw)
  await host.stop()
  const store = new DesktopWorkspace(root, build)
  store.maintain({ op: 'backup', ...bound })
  const [good] = store.status().sets
  const broken = join(store.link({ ...bound, raw }).root, '.consors/harness.sqlite')
  await writeFile(broken, 'corrupt-synthetic-data')
  store.maintain({ op: 'restore', id: bound.id, slot: good.slot })
  assert.equal(await readFile(broken, 'utf8'), 'corrupt-synthetic-data')
  assert.equal(store.status().sets.length, 1)
  const restarted = await launch(t, root)
  await restarted.link(raw, bound)
  await restarted.stop()
})

test('M113 从 M112 内置服务接回交稿，切换公司使旧提醒失效，回退后按原编号读取', {
  skip: !process.env.CONSORS_PREVIOUS_APP || !process.env.CONSORS_TEST_APP, timeout: 30000,
}, async t => {
  const { root, save, raw } = await fixture(t)
  const [a, b] = save.companies
  const open = path => launch(t, root, join(resolve(path), 'Contents/Resources/runtime/backend/dist/bootstrap/desktop.js'),
    join(resolve(path), 'Contents/MacOS/node'))
  const older = await open(process.env.CONSORS_PREVIOUS_APP)
  const binding = await older.link(raw)
  const order = { op: 'submit', approved: true, owner: 'lin', engine: 'local', id: 'original',
    employees: [{ id: 'lin', name: '林夏', role: '主编', profile: { model: '', system: '', tools: ['draft_markdown', 'build_brief'] } }],
    goal: '核对名额', source: '开放日确认名额为 28 人。', grants: [], limit: 6 }
  const wait = async (service, id) => {
    for (let i = 0; i < 100; i++) {
      const { tasks } = await service.post(a.id, { op: 'read' }, api.harness)
      const task = tasks.find(row => row.id === id)
      if (task?.phase === 'done') return task
      await pause(20)
    }
    assert.fail('未收到本地交付')
  }
  await older.post(a.id, order, api.harness)
  const draft = await wait(older, 'original')
  assert.deepEqual(await older.ws('backup', binding), { ok: true })
  await older.stop()

  const next = await open(process.env.CONSORS_TEST_APP)
  const linked = await next.link(raw, binding)
  const versions = await next.ws('status')
  assert.equal(versions.sets.length, 1)
  assert.deepEqual(await next.send('activity', { op: 'poll' }), { count: 1, running: 0, notice: null })
  assert.equal((await wait(next, 'original')).deliveryVersion, draft.deliveryVersion)
  await next.post(a.id, { ...order, id: 'another' }, api.harness)
  await wait(next, 'another')
  const { count, notice } = await next.send('activity', { op: 'poll' })
  assert.equal(count, 2)
  const click = () => next.send('activity', { op: 'resolve', token: notice, company: a.id })
  assert.equal((await click()).root, 'another')
  const switched = await next.ws('commit', { ...linked, raw: JSON.stringify({ ...save, active: b.id }) })
  assert.ok(switched.revision)
  const back = await next.ws('commit', { ...linked, revision: switched.revision, raw })
  assert.ok(back.revision)
  assert.deepEqual(await click(), { source: 'expired' })
  assert.deepEqual(await next.ws('restore', { id: linked.id, slot: versions.sets[0].slot }), { ok: true })
  await next.stop()

  const rollback = await open(process.env.CONSORS_PREVIOUS_APP)
  await rollback.link(raw, binding)
  const board = await rollback.post(a.id, { op: 'read' }, api.harness)
  assert.deepEqual(board.tasks.map(row => row.id), ['original'])
  assert.equal(board.tasks[0].deliveryVersion, draft.deliveryVersion)
  await rollback.stop()
})
