import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { checkInventory } from '../scripts/backend-types.mjs'
import { inspect } from '../scripts/architecture.mjs'
import { options, services } from '../backend/bootstrap/services.mjs'
import { createHandler } from '../backend/http/gateway.mjs'
import { api } from '../shared/contracts/api.mjs'

test('后端工程 · 所有后端源文件都须进入严格编译，禁止手写脚本例外', () => {
  const src = 'backend/new.ts'
  const out = 'backend/new.mjs'
  const typed = new Set([src])
  checkInventory([src, out], typed)
  checkInventory([src], typed)
  for (const path of ['backend/old.mjs', 'backend/raw.cjs', 'backend/raw.js', 'backend/raw.ts'])
    assert.throws(() => checkInventory([src, path], typed), /严格 TypeScript/)
  assert.throws(() => checkInventory([out], new Set()), /严格 TypeScript/)
  checkInventory(['backend/generated/worker.mjs'], typed)
  for (const file of ['raw.mjs', 'raw.ts', 'raw.js'])
    assert.throws(() => checkInventory(['backend/generated/' + file], typed), /生成目录/)
  assert.throws(() => checkInventory(['backend/a.d.mjs'], new Set(['backend/a.d.ts'])), /严格 TypeScript/)
})

test('后端工程 · 应用层与内核通过接口取得适配器，禁止绕过类型和分层', () => {
  const app = 'backend/modules/employees/application/sessions.ts'
  assert.throws(() => inspect(app, 'const bypass: any = {}'), /不能使用 any/)
  assert.throws(() => inspect(app, "import '../adapters/sessions.ts'"), /端口/)
  assert.throws(() => inspect(app, "import type { Pool } from 'pg'"), /适配器/)
  assert.throws(() => inspect('backend/modules/runtime/kernel.ts', "import 'node:sqlite'"), /基础设施/)
  const dependency = inspect(app, "import type { SessionRepository } from '../domain/session.ts'")
  assert.ok(dependency.refs.has('backend/modules/employees/domain/session.ts'))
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
