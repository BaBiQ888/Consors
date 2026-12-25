import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { knowledgeAdmin, knowledgeReader } from '../backend/dist/modules/knowledge/adapters/sqlite.js'
import { manage } from '../backend/dist/modules/knowledge/application/catalog.js'
import { readKnowledge } from '../backend/dist/modules/employees/application/knowledge-tools.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { fixture, key } from './work-order-fixture.mjs'
import { load } from './load.mjs'
const { makeCompany } = await load('shared/domain/office/model.ts')
const { knowledgeTool } = await load('frontend/modules/employees/application/companyKnowledge.ts')
const { parseCompanyCall } = await load('shared/contracts/company-assistant.ts')
const { startGoalProject, goalProjectVersion } = await load('shared/domain/collaboration/project.ts')
const { entryDigest } = await load('frontend/modules/employees/hooks/entryClient.ts')

const signal = new AbortController().signal
const tenant = { space: spaceOf(key), company: 'venue' }
const put = { action: 'put', id: 'guide', title: '售后手册', body: '退换货需要合成凭证。', names: ['林夏'] }

async function company(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-access-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'knowledge.sqlite')
  const reader = knowledgeReader(path)
  const token = 'd'.repeat(64)
  const f = fixture(t, undefined, { env: { CONSORS_KNOWLEDGE_DB: path, CONSORS_KNOWLEDGE_ADMIN_TOKEN: token } })
  const c = makeCompany('合成公司', true)
  c.id = tenant.company
  c.staff[1].id = 'lin'
  c.staff[2].id = 'yan'
  c.staff[2].boss = 'lin'
  c.staff[1].memory = { personal: '不应透露的记忆' }
  const session = async owner => {
    const { session } = await f.request({ op: 'record', kind: 'reply', owner, id: 'kb/' + owner })
    return { owner, session: session.id, ...tenant, project: null }
  }
  const lin = await session('lin')
  const yan = await session('yan')
  const send = async (company, command) => {
    assert.equal(company, c.id)
    assert.equal(command.op, 'knowledgeAdmin')
    return f.request(command)
  }
  const plan = (args, credential = () => token) => {
    const call = parseCompanyCall({ name: args ? 'knowledge_manage' : 'knowledge_list', arguments: args ?? {} })
    return knowledgeTool(c, call.name, call.args, signal, credential, send)
  }
  return { c, path, reader, plan, lin, yan, token }
}

test('M105 A185 部门授权按当前名单，旧引用、过期和版本冲突不重复提交', async t => {
  const { plan, reader, lin, yan } = await company(t)
  const first = await plan(put)
  assert.deepEqual((await plan()).observation, [])
  assert.match(first.preview.join(' '), /林夏.*?合成凭证/)
  assert.doesNotMatch(JSON.stringify(first.observation), /合成凭证|不应透露|d{64}/)
  await first.execute(signal)
  await assert.rejects(first.execute(signal), /处理/)
  const ref = reader.search(lin, '退换货').reference
  assert.equal(reader.available(yan), false)
  const before = await plan({ action: 'revoke', id: put.id })
  const until = new Date(Date.now() + 120000).toISOString()
  const grant = await plan({ action: 'grant', id: put.id, department: '内容部', until })
  await grant.execute(signal)
  await assert.rejects(before.execute(signal), /未确认/)
  assert.equal(reader.locate(lin, ref), undefined)
  const hit = reader.search(yan, '退换货')
  assert.equal(hit.excerpt, put.body)
  const { observation } = await plan()
  assert.deepEqual(observation[0].readers.sort(), ['林夏', '阿言'].sort())
  assert.equal(observation[0].until, until)
  assert.ok(!JSON.stringify(observation).includes(lin.session))
  assert.doesNotMatch(JSON.stringify(observation), /合成凭证|不应透露|d{64}/)
  t.mock.method(Date, 'now', () => Date.parse(until))
  assert.equal(reader.available(lin), false)
  assert.equal(reader.search(yan, '退换货'), undefined)
  assert.equal(reader.locate(yan, hit.reference), undefined)
  assert.equal((await plan()).observation[0].status, '已过期')
  await assert.rejects(plan({ ...put, until }), /期限/)
})

test('M105 A186 目标项目工单按来源版本检索，跨项目、换人、撤回与重授均隔离', async t => {
  const { c, plan, reader, lin, yan } = await company(t)
  const id = startGoalProject(c, { title: '夏季售后', goal: '查条款', owner: 'lin', material: '不应出现在目录' })
  const command = { ...put, project: '夏季售后' }
  const stale = await plan(command)
  c.goalProjects[0].criteria = '需附出处'
  await assert.rejects(stale.execute(signal), /范围/)
  const taskVersion = () => entryDigest(JSON.stringify([
    JSON.stringify([c.id, 'team', id, null]), goalProjectVersion(c.goalProjects[0]),
  ]))
  const version = await taskVersion()
  await (await plan(command)).execute(signal)
  const scope = { ...lin, project: { id, version } }
  assert.equal(reader.available(lin), false)
  assert.equal(reader.available({ ...scope, project: { id: 'goal-other', version } }), false)
  assert.equal(reader.available({ ...yan, project: scope.project }), false)
  assert.equal(reader.available({ ...scope, owner: 'copied' }), false)
  const hit = reader.search(scope, '退换货')
  const event = { type: 'tool', name: 'search_knowledge', call: 'query',
    args: { reference: hit.reference }, text: '知识库出处 ' + hit.reference }
  const task = { owner: 'lin', session: lin.session, team: ['lin'], id: 'order', root: 'order',
    phase: 'thinking', engine: 'model', history: [event], origin: { kind: 'team', id, version } }
  const state = { company: tenant.company, tasks: [task], sessions: [{ owner: 'lin', id: lin.session }],
    employees: [{ id: 'lin', profile: { model: '', autonomous: true, tools: ['cite_lines'] } }] }
  const read = () => readKnowledge(reader, { state, task, key })
  const view = read()
  assert.match(view.input.observations.get(event), /合成凭证/)
  c.goalProjects[0].criteria = '只要摘要'
  task.origin.version = await taskVersion()
  assert.equal(read(), undefined)
  task.origin.version = version
  await (await plan({ action: 'revoke', id: put.id })).execute(signal)
  assert.throws(() => view.verify())
  assert.equal(read(), undefined)
  await (await plan({ action: 'grant', id: put.id, names: ['林夏'] })).execute(signal)
  assert.equal(read().input.observations.size, 0)
  await (await plan({ action: 'delete', id: put.id })).execute(signal)
  assert.deepEqual((await plan()).observation, [])
})

test('M105 A185 凭据、会话、连接变化与多余字段均不能获得授权', async t => {
  const { c, plan, token } = await company(t)
  await assert.rejects(plan(put, () => ''), /凭据/)
  await assert.rejects(plan(put, () => '1'.repeat(64)), /凭据/)
  await assert.rejects(knowledgeTool(c, 'knowledge_list', {}, signal, () => token,
    async () => { throw Error(token) }), e => !e.message.includes(token))
  await assert.rejects(plan({ ...put, names: ['小满'] }), /会话/)
  await assert.rejects(plan({ ...put, department: '内容部' }), /读者/)
  assert.throws(() => plan({ ...put, credential: token }))
  let current = token
  const proposal = await plan(put, () => current)
  current = ''
  await assert.rejects(proposal.execute(signal), /连接/)
  assert.deepEqual((await plan()).observation, [])
})

test('M105 A185 旧库只读兼容，首次成功修改原子升级，失败回滚版本与读者', async t => {
  const { reader, lin, plan, path } = await company(t)
  await (await plan(put)).execute(signal)
  const check = (operation) => {
    const db = new DatabaseSync(path)
    try { return operation(db) } finally { db.close() }
  }
  check(db => db.exec('ALTER TABLE sources DROP COLUMN expires; PRAGMA user_version=9801'))
  const version = () => check(db => db.prepare('PRAGMA user_version').get().user_version)
  const entry = reader.search(lin, '退换货')
  assert.equal(entry.excerpt, put.body)
  const admin = knowledgeAdmin(path)
  const command = { ...tenant, id: put.id, op: 'grant', approved: true, readers: [{ owner: 'lin', session: lin.session }],
    expected: '0'.repeat(32), project: null }
  assert.throws(() => manage(admin, command))
  assert.equal(version(), 9801)
  assert.equal(reader.locate(lin, entry.reference).excerpt, put.body)
  await (await plan({ action: 'grant', id: put.id, names: ['阿言'] })).execute(signal)
  assert.equal(version(), 9802)
  assert.equal(reader.available(lin), false)
})
