import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openLedger } from '../backend/dist/modules/workforce/persistence/ledger.js'
import { workStatusQuery } from '../backend/dist/modules/workforce/persistence/work-status.js'

const settings = config({ CONSORS_MODEL: 'status-fixture' })
const scope = { client: 'b'.repeat(48), company: 'studio' }
const space = createHash('sha256')
  .update(scope.client + '|' + scope.company)
  .digest('hex')
const query = { ...scope, limit: 20 }
const row = (id, status = 'done', updated = 100) => ({
  id,
  owner: 'writer',
  target: 'project',
  kind: 'private',
  status,
  updated,
})
const ids = (page) => page.items.map((r) => r.id)
function fixture(t, options = {}) {
  const service = openDuty({ settings, path: ':memory:', ...options })
  t.after(() => service.close())
  return service
}
function database(t, fill) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-duty-status-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'duty.sqlite')
  const ledger = openLedger(path)
  try {
    fill?.(ledger)
  } finally {
    ledger.close()
  }
  return path
}

test('M76 值班从预算到排队和模型执行，主动停止后迟到结果不能改写状态', async (t) => {
  const gate = Promise.withResolvers()
  const sent = []
  const duty = fixture(t, {
    transport: (url, init) => {
      sent.push(init.signal)
      return gate.promise
    },
  })
  const current = () => duty.workStatus(query).items[0].status
  const change = (data) => duty.request({ ...scope, ...data })
  const limit = (calls) => change({ action: 'limit', target: '', calls, usd: null })
  limit(0)
  change({
    action: 'submit',
    ticket: {
      kind: 'private',
      id: 'job',
      engine: 'model',
      target: 'task',
      role: '编辑',
      prompt: '核对时间',
      name: settings.model,
      source: { id: 'doc', name: '示例文件', text: '模拟正文' },
      scope: { company: scope.company, owner: 'writer', task: 'task', source: 'doc' },
    },
  })
  const blocked = duty.workStatus(query)
  assert.equal(current(), 'budget')
  assert.equal(duty.workStatusRevision(query), blocked.revision)
  assert.equal(sent.length, 0)
  limit(2)
  change({ action: 'resume', id: 'job' })
  assert.equal(current(), 'queued')
  assert.notEqual(duty.workStatusRevision(query), blocked.revision)
  await nextTurn()
  assert.equal(current(), 'calling')
  assert.equal(sent.length, 1)
  change({ action: 'stop', id: 'job' })
  assert.equal(sent[0].aborted, true)
  assert.equal(current(), 'cancelled')
  const stopped = duty.workStatus(query)
  gate.resolve(Response.json({ choices: [{ message: { content: '迟到的内容' } }] }))
  await nextTurn()
  assert.deepEqual(duty.workStatus(query), stopped)
  assert.equal(sent.length, 1)
})

test('M76 值班按当前执行人显示发言、返工、封面和团队步骤，不重复列自主单费用', (t) => {
  const path = database(t, (ledger) => {
    const record = (data) => ledger.record(space, data)
    record({ ...row('private'), sessionId: 'hidden', message: 'hidden', usage: { input: 123 } })
    record({ ...row('reply'), kind: 'reply', name: 'hidden' })
    record({ ...row('rev'), kind: 'revision' })
    record({ ...row('team'), teamRun: 'group' })
    record({ ...row('routine'), cycle: { id: 'auto', prompt: 'hidden' } })
    record({ ...row('design', 'designing'), kind: 'article', designer: 'artist' })
    const waiting = { ...row('queued', 'queued'), kind: 'article', designer: 'artist' }
    record(waiting)
    ledger.checkpoint(space, waiting, { body: 'hidden' })
    record({ ...row('turn', 'uncertain'), kind: 'agent', harness: true })
    record({ id: 'only_stop', updated: 102, status: 'cancelled' })
    ledger.record('foreign', row('foreign', 'budget'))
  })
  const duty = fixture(t, { path })
  const page = duty.workStatus(query)
  assert.deepEqual(
    page.items.map((r) => [r.id, r.owner, r.kind]),
    [
      ['design', 'artist', 'cover'],
      ['queued', 'artist', 'cover'],
      ['private', 'writer', 'private'],
      ['reply', 'writer', 'reply'],
      ['rev', 'writer', 'revision'],
      ['routine', 'writer', 'schedule'],
      ['team', 'writer', 'team'],
    ],
  )
  assert.deepEqual(ids(duty.workStatus({ ...query, owner: 'artist' })), ['design', 'queued'])
  assert.deepEqual(ids(duty.workStatus({ ...query, owner: 'writ' })), [])
  assert.deepEqual(ids(duty.workStatus({ ...query, company: 'other' })), [])
  assert.deepEqual(ids(duty.workStatus({ ...query, client: 'c'.repeat(48) })), [])
  for (const item of page.items)
    assert.deepEqual(Object.keys(item).sort(), [
      'id',
      'kind',
      'owner',
      'status',
      'target',
      'updated',
    ])
  assert.doesNotMatch(JSON.stringify(page), /hidden|turn|foreign|only_stop/)
})

test('M76 值班复合游标按活跃优先、时间倒序和编号升序定位，不遗漏同毫秒或跨组记录', (t) => {
  const path = database(t, (ledger) => {
    for (const r of [
      row('late', 'done', Number.MAX_SAFE_INTEGER),
      row('z', 'failed', 0),
      row('b', 'needsInput', 3),
      row('a1', 'queued', 3),
      row('a', 'uncertain', 3),
      row('old', 'running', 1),
      row('new', 'budget', 8),
    ])
      ledger.record(space, r)
  })
  const duty = fixture(t, { path })
  const get = (before) => duty.workStatus({ ...query, limit: 3, before })
  const first = get()
  assert.deepEqual(ids(first), ['new', 'a', 'a1'])
  const second = get({ active: 1, updated: 3, id: 'a1' })
  assert.deepEqual(ids(second), ['b', 'old', 'late'])
  const third = get({ active: 0, updated: Number.MAX_SAFE_INTEGER, id: 'late' })
  assert.deepEqual(ids(third), ['z'])
  assert.equal(first.revision, second.revision)
  assert.equal(first.revision, third.revision)
  assert.deepEqual(ids(get({ active: 0, updated: 0, id: 'z' })), [])
})

test('M76 列表只读且版本绑定空间、连接、员工与窗口，重启失效，异常入参拒绝', (t) => {
  const path = database(t, (ledger) => {
    const r = row('delivery')
    ledger.record(space, r)
    ledger.finish(space, r, 'done', 'hidden', { body: 'hidden' })
  })
  const duty = openDuty({ settings, path })
  let generation
  try {
    const read = (args) => duty.request({ ...scope, action: 'sync', ...args })
    const version = read({ since: '' }).version
    generation = duty.workStatusRevision(query)
    assert.equal(duty.workStatus(query).revision, generation)
    assert.equal(read({ since: version }).unchanged, true)
    assert.equal(read({ view: 'receipt', pending: ['delivery'] }).jobs[0].result.body, 'hidden')
    read({ action: 'stop', company: 'another', id: 'unrelated' })
    assert.equal(duty.workStatusRevision(query), generation)
    for (const extra of [
      { company: 'other' },
      { client: 'c'.repeat(48) },
      { owner: 'writer' },
      { limit: 1 },
    ])
      assert.notEqual(duty.workStatusRevision({ ...query, ...extra }), generation)
    for (const extra of [
      { limit: 0 },
      { limit: 52 },
      { limit: 2.5 },
      { owner: null },
      { owner: '%' },
      { company: '' },
      { client: '0' },
      { before: null },
      { before: { active: 2, id: 'a', updated: 0 } },
      { before: { active: 1, id: 'a', updated: -1 } },
      { before: { active: 1, id: '!', updated: 0 } },
    ])
      assert.throws(() => duty.workStatus({ ...query, ...extra }), { name: 'DutyError' })
  } finally {
    duty.close()
  }
  assert.notEqual(fixture(t, { path }).workStatusRevision(query), generation)
})

test('M76 旧账本升级后按公司与员工范围查询，翻页使用索引且不创建临时排序树', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'consors-old-status-'))
  const path = join(dir, 'legacy.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const old = new DatabaseSync(path)
  try {
    old.exec(`CREATE TABLE runs (space TEXT,id TEXT,receipt TEXT NOT NULL,ticket TEXT,
      checkpoint TEXT,result TEXT,binding TEXT,PRIMARY KEY(space,id));BEGIN`)
    const insert = old.prepare('INSERT INTO runs(space,id,receipt) VALUES(?,?,?)')
    for (let i = 0; i < 2000; i++) {
      const id = 'job' + String(i).padStart(4, '0')
      insert.run(space, id, JSON.stringify({ ...row(id), owner: i % 2 ? 'writer' : 'reviewer' }))
    }
    old.exec('COMMIT')
  } finally {
    old.close()
  }
  const ledger = openLedger(path)
  try {
    for (const filtered of [true, false]) {
      const params = filtered ? [space, 'writer'] : [space]
      const details = ledger.db
        .prepare('EXPLAIN QUERY PLAN ' + workStatusQuery(filtered, true))
        .all(...params, 0, 100, 'job1000', 51)
        .map((r) => r.detail)
        .join(' ')
      assert.match(
        details,
        filtered
          ? /SEARCH runs USING INDEX duty_owner_position/
          : /SEARCH runs USING INDEX duty_work_position/,
      )
      assert.match(details, />\?/)
      assert.doesNotMatch(details, /TEMP B-TREE/)
      t.diagnostic(details)
    }
    const list = ledger.workStatusPage(space, 'writer', 51, {
      active: 0,
      updated: 100,
      id: 'job1000',
    })
    assert.equal(list.length, 51)
    assert.equal(list[0].id, 'job1001')
    assert.equal(list.at(-1).id, 'job1101')
  } finally {
    ledger.close()
  }
})
