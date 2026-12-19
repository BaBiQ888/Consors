import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { checkInventory } from '../scripts/backend-types.mjs'
import { inspect } from '../scripts/architecture.mjs'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { createHandler } from '../backend/dist/http/gateway.js'
import { api } from '../shared/dist/contracts/api.js'

test('后端工程 · 所有后端源文件都须进入严格编译，禁止手写脚本例外', () => {
  const src = 'backend/src/new.ts'
  const declaration = 'backend/src/generated/worker.d.ts'
  const typed = new Set([src, declaration])
  checkInventory([src, declaration], typed)
  for (const file of ['new.mjs', 'new.js', 'raw.cjs', 'raw.ts', 'new.d.mjs'])
    assert.throws(() => checkInventory([src, 'backend/src/' + file], typed), /严格 TypeScript/)
  assert.throws(() => checkInventory(['backend/old.ts'], new Set(['backend/old.ts'])), /严格 TypeScript/)
  for (const file of ['raw.mjs', 'raw.ts', 'raw.js'])
    assert.throws(() => checkInventory(['backend/src/generated/' + file], typed), /生成目录/)
})

test('后端工程 · 源码目录只保留 TypeScript，运行文件统一从 dist 加载', async () => {
  const files = await readdir('backend/src', { recursive: true, withFileTypes: true })
  const outputs = new Set(await readdir('backend/dist', { recursive: true }))
  for (const entry of files.filter((file) => file.isFile())) {
    assert.match(entry.name, /\.ts$/)
    if (!entry.name.endsWith('.d.ts')) {
      const target = relative('backend/src', join(entry.parentPath, entry.name)).replace(/\.ts$/, '.js')
      assert.ok(outputs.has(target), target)
    }
  }
  assert.ok(outputs.has(join('generated', 'worker.js')))
  assert.ok(!(await readdir('shared/contracts')).some((file) => /\.[cm]?js$/.test(file)))
})

test('后端工程 · 应用层与内核通过接口取得适配器，禁止绕过类型和分层', () => {
  const app = 'backend/src/modules/employees/application/sessions.ts'
  assert.throws(() => inspect(app, 'const bypass: any = {}'), /不能使用 any/)
  assert.throws(() => inspect(app, "import '../adapters/sessions.ts'"), /端口/)
  assert.throws(() => inspect(app, "import type { Pool } from 'pg'"), /适配器/)
  assert.throws(() => inspect('backend/src/modules/runtime/kernel.ts', "import 'node:sqlite'"), /基础设施/)
  const dependency = inspect(app, "import type { SessionRepository } from '../domain/session.ts'")
  assert.ok(dependency.refs.has('backend/src/modules/employees/domain/session.ts'))
  assert.equal(dependency.runtime.size, 0)
})

test('M68/M80 进程内 · 新旧入口共享员工会话，越权、幂等、偏好冲突和重启', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'consors-typed-session-'))
  let office
  t.after(async () => {
    await office?.close()
    await rm(dir, { recursive: true, force: true })
  })
  async function open() {
    const config = options(['--api-only'], {})
    const { origin, token } = config.settings
    office = await services(config, {}, dir)
    const handler = createHandler(config.settings, null, assert.fail, office.duty, office.cloud, office.harness)
    return async (fields, legacy = false, status = 200) => {
      const command = { client: 'a'.repeat(48), company: 'fixture', ...fields }
      const route = legacy ? api.harness : api.agentRuntime
      const response = await handler(new Request(origin + route, {
        method: 'POST',
        headers: { host: new URL(origin).host, origin, 'X-Consors': token, 'Content-Type': 'application/json' },
        body: JSON.stringify(legacy ? command : { version: 1, source: 'harness', command }),
      }))
      const body = await response.json()
      assert.equal(response.status, status, JSON.stringify(body))
      if (legacy || !response.ok) return body
      assert.equal(body.action, command.op)
      return body.receipt
    }
  }

  const send = await open()
  const record = { op: 'record', kind: 'reply', owner: 'lin', id: 'event-1' }
  const list = { op: 'sessions', owners: ['lin', 'lin'] }
  await send({ ...record, kind: 'private' }, false, 400)
  assert.deepEqual((await send(list)).sessions, [])
  const { session } = await send(record)
  assert.equal(session.turns, 1)
  assert.deepEqual((await send(record, true)).session, session)
  assert.deepEqual((await send(list, true)).sessions, [session])
  assert.deepEqual((await send({ ...list, company: 'another' })).sessions, [])
  assert.deepEqual((await send({ ...list, client: 'b'.repeat(48) })).sessions, [])
  await send({ ...list, owners: ['bad/id'] }, false, 400)
  const preference = { op: 'preference', approved: true, previous: '', text: '  简短  ', session: session.id, owner: 'lin' }
  await send({ ...preference, approved: false }, false, 400)
  await send(preference)
  await send({ ...preference, text: '旧窗口' }, true, 400)
  const saved = await send(list)
  assert.equal(saved.sessions[0].preference, '简短')
  assert.deepEqual(await send({ op: 'read', ifRevision: saved.revision }), {
    unchanged: true, revision: saved.revision,
  })
  await office.close()
  const again = await open()
  assert.deepEqual((await again(record)).session, saved.sessions[0])
  assert.deepEqual((await again(list, true)).sessions, saved.sessions)
})
