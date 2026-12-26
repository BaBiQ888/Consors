import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { spawnSync } from 'node:child_process'
import { linkSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { createEmployeeScheduler } from '../backend/dist/modules/employees/application/scheduler.js'
import { openEmployeeRepository, recordTurnUsage } from '../backend/dist/modules/employees/application/recovery.js'

const a = JSON.stringify(['client-a', 'bookshop'])
const b = JSON.stringify(['client-b', 'bookshop'])
const c = JSON.stringify(['client-a', 'gallery'])
function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'consors-m72-'))
  const path = join(folder, 'harness.sqlite')
  const handles = []
  t.after(() => {
    for (const db of handles) db.close()
    rmSync(folder, { recursive: true, force: true })
  })
  return {
    path,
    open() {
      const db = openEmployeeRepository(path)
      handles.push(db)
      return db
    },
  }
}
function task(id, phase, engine = 'local') {
  return {
    id,
    root: id,
    owner: 'lin',
    session: 'session-a',
    goal: '核查活动',
    source: '预约 36 席',
    team: ['lin'],
    engine,
    phase,
    limit: 8,
    result: '',
    created: 100,
    updated: 200,
    attempts: 1,
    history: [{ type: 'tool', at: 200, text: '已读资料', name: 'read_source' }],
    usage: { input: 0, output: 0, unknown: 0 },
  }
}
function company(...tasks) {
  return {
    company: 'bookshop',
    employees: [
      {
        id: 'lin',
        name: '林夏',
        role: '主管',
        profile: { system: '', model: '', tools: ['build_brief'] },
      },
    ],
    grants: [],
    sessions: [{ id: 'session-a', owner: 'lin', created: 100, updated: 200, turns: 2 }],
    tasks,
  }
}

test('M72 · 快照按客户端和公司隔离，读写不共享对象，删除不波及其他空间', () => {
  const db = openEmployeeRepository(':memory:')
  try {
    const state = company(task('A', 'queued'))
    db.write(a, state)
    state.tasks[0].source = '乙的文稿'
    db.write(b, state)
    db.write(c, { ...company(), company: 'gallery' })
    assert.deepEqual(db.keys(), [a, b, c])
    const copy = db.read(a)
    assert.equal(copy.tasks[0].source, '预约 36 席')
    copy.sessions[0].turns++
    assert.equal(db.read(a).sessions[0].turns, 2)
    db.remove(a)
    assert.equal(db.read(a), undefined)
    assert.equal(db.read(b).tasks[0].source, '乙的文稿')
    assert.deepEqual(db.keys(), [b, c])
  } finally {
    db.close()
    db.close()
  }
})

test('M72 · 拒绝跨公司写入、重复会话、错误归属及重复回执，保留原快照', (t) => {
  const db = fixture(t).open()
  const data = company(task('A', 'done'))
  db.write(a, data)
  assert.throws(() => db.write(c, data))
  for (const change of [
    (s) => s.sessions.push({ ...s.sessions[0], id: 'other' }),
    (s) => s.sessions.push({ ...s.sessions[0], owner: 'other' }),
    (s) => (s.tasks[0].owner = 'other'),
    (s) => s.tasks.push({ ...s.tasks[0] }),
    (s) => (s.tasks[0].usage.input = -1),
    (s) => (s.tasks[0].receipts = ['a', 'a']),
    (s) => (s.tasks[0].phase = 'corrupt'),
  ]) {
    const state = db.read(a)
    change(state)
    assert.throws(() => db.write(a, state))
    assert.deepEqual(db.read(a), data)
  }
})

test('M72 · 每次模型回执仅计一次，缺少或异常的用量留待核对，重启后仍去重', (t) => {
  const { open } = fixture(t)
  const db = open()
  const job = task('A', 'done', 'model')
  assert.equal(recordTurnUsage(job, 'r1', { input: 12, output: 6 }), true)
  assert.equal(recordTurnUsage(job, 'r1', { input: 100, output: 100 }), false)
  assert.equal(recordTurnUsage(job, 'r2', { input: 4, output: null }), true)
  assert.equal(recordTurnUsage(job, 'r3'), true)
  assert.equal(recordTurnUsage(job, 'r4', { input: -4, output: 2 }), true)
  assert.equal(recordTurnUsage(job, 'r5', { input: 0, output: 0 }), true)
  assert.throws(() => recordTurnUsage(job, '', { input: 1, output: 1 }))
  assert.deepEqual(job.usage, { input: 16, output: 8, unknown: 3 })
  db.write(a, company(job))
  db.close()
  const restored = open().read(a).tasks[0]
  for (const rid of job.receipts)
    assert.equal(recordTurnUsage(restored, rid, { input: 1, output: 1 }), false)
  assert.deepEqual(restored, job)
  const other = task('B', 'done', 'model')
  assert.equal(recordTurnUsage(other, 'r1', { input: 12, output: 6 }), true)
})

test('M72 · 同一时刻仅允许一个服务持有数据库，关闭后可以重新领取', (t) => {
  const { open } = fixture(t)
  const first = open()
  first.write(a, company(task('A', 'thinking')))
  assert.throws(open, { errcode: 5 })
  assert.equal(first.read(a).tasks[0].phase, 'thinking')
  first.close()
  const second = open()
  assert.equal(second.read(a).tasks[0].phase, 'queued')
  assert.throws(open, { errcode: 5 })
})

test('M72 · 子进程意外退出后恢复同一会话，重排纯本地任务，模型和外部工具回执不明时不重发', (t) => {
  const { open, path } = fixture(t)
  const data = company(
    task('local', 'thinking'),
    task('model', 'thinking', 'model'),
    task('pure', 'running', 'model'),
    task('remote', 'running', 'model'),
    task('confirm', 'approval', 'model'),
    task('waiting', 'waiting'),
    task('complete', 'done'),
    task('halt', 'stopped'),
    task('need', 'help'),
    task('pending', 'queued'),
    task('review', 'uncertain', 'model'),
  )
  for (const item of data.tasks.slice(0, 5)) {
    item.pending = { id: 'call-' + item.id, name: item.id, args: {}, signature: 'auth' }
  }
  const external = data.tasks[3]
  external.pending.external = true
  recordTurnUsage(external, 'call-remote', { input: 10, output: 8 })
  const moduleUrl = new URL(
    '../backend/dist/modules/employees/application/recovery.js',
    import.meta.url,
  ).href
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { openEmployeeRepository } from ${JSON.stringify(moduleUrl)}
    const db = openEmployeeRepository(process.argv[1])
    db.write(process.argv[2],JSON.parse(process.argv[3]))
    process.kill(process.pid,'SIGKILL')
  `,
      path,
      a,
      JSON.stringify(data),
    ],
    { encoding: 'utf8', timeout: 15000 },
  )
  assert.equal(result.signal, 'SIGKILL', result.stderr)
  const db = open(),
    state = db.read(a)
  assert.deepEqual(state.sessions, data.sessions)
  assert.deepEqual(state.tasks.slice(4), data.tasks.slice(4))
  const [local, model, pure, remote] = state.tasks
  for (const it of [local, pure]) {
    assert.equal(it.phase, 'queued')
    assert.equal(it.pending, undefined)
  }
  for (const it of [model, remote]) {
    assert.equal(it.phase, 'uncertain')
    assert.equal(it.pending.id, 'call-' + it.id)
    assert.equal(recordTurnUsage(it, it.pending.id, { input: 4, output: 1 }), false)
  }
  assert.deepEqual(model.usage, { input: 0, output: 0, unknown: 1 })
  assert.deepEqual(remote.usage, { input: 10, output: 8, unknown: 0 })
  for (const it of state.tasks.slice(0, 4)) {
    assert.equal(it.attempts, 1)
    assert.deepEqual(it.history[0], data.tasks[0].history[0])
    assert.equal(it.history[1].type, 'recovery')
    assert.equal(it.history[1].call, 'call-' + it.id)
  }
  db.close()
  assert.deepEqual(open().read(a), state)
})

test('M72 · 某一空间损坏时整轮恢复回滚，文件锁释放且已有效的数据原样保留', (t) => {
  const { open, path } = fixture(t)
  const first = open()
  const data = company(task('A', 'thinking', 'model'))
  first.write(a, data)
  first.write(b, company())
  first.close()
  const corrupt = new DatabaseSync(path)
  const before = corrupt.prepare('SELECT body FROM m72_state WHERE scope=?').get(a)
  const beforeSession = corrupt.prepare('SELECT * FROM employee_sessions ORDER BY space').all()
  corrupt.prepare("UPDATE m72_state SET body='{}' WHERE scope=?").run(b)
  corrupt.close()
  assert.throws(open, /记录无效/)
  const raw = new DatabaseSync(path)
  try {
    const snapshot = raw.prepare('SELECT body FROM m72_state WHERE scope=?').get(a)
    assert.equal(snapshot.body, before.body)
    assert.deepEqual(
      raw.prepare('SELECT * FROM employee_sessions ORDER BY space').all(),
      beforeSession,
    )
    const { sessionSchema, ...state } = JSON.parse(snapshot.body)
    assert.equal(sessionSchema, 1)
    assert.deepEqual({ ...state, sessions: data.sessions }, data)
  } finally {
    raw.close()
  }
})

test('M72 · 拒绝符号链接和硬链接的数据库文件', (t) => {
  const { open, path } = fixture(t)
  open().close()
  symlinkSync(path, path + '-soft')
  assert.throws(() => openEmployeeRepository(path + '-soft'), /独立的普通文件/)
  linkSync(path, path + '-hard')
  assert.throws(() => openEmployeeRepository(path + '-hard'), /独立的普通文件/)
})

function runtime(store, decide, execute) {
  const failed = []
  const agent = createEmployeeScheduler({
    store,
    decide,
    execute,
    charge: recordTurnUsage,
    tools: () => [
      { name: 'lookup', kind: 'builtin', description: '摘录', parameters: { type: 'object' } },
      { name: 'remote', kind: 'mcp', description: '外部查询', parameters: { type: 'object' } },
    ],
    onError(e) {
      failed.push(e)
    },
  })
  for (const key of store.keys()) agent.kick(key)
  return {
    ...agent,
    async waitFor(phase) {
      for (let i = 0; i < 50; i++) {
        await tick()
        if (failed.length) throw failed[0]
        const job = store.read(a).tasks[0]
        if (job.phase === phase) return job
      }
      assert.fail('任务未进入 ' + phase)
    },
    close() {
      agent.close()
      store.close()
      assert.deepEqual(failed, [])
    },
  }
}

test('M72 · 运行时重启自动续跑本地任务，原有会话保留，迟到结果无法覆盖新稿', async (t) => {
  const { open } = fixture(t)
  const first = open()
  first.write(a, company(task('copy', 'queued')))
  const decision = ({ task }) =>
    task.history.some((e) => e.name === 'lookup' && e.type === 'tool')
      ? { action: 'finish', text: task.history.at(-1).text }
      : { action: 'tool', name: 'lookup', args: {} }
  const late = Promise.withResolvers()
  const worker = runtime(first, decision, () => late.promise)
  const run = await worker.waitFor('running')
  assert.equal(run.session, 'session-a')
  worker.close()
  const second = open()
  const resumed = runtime(second, decision, () => '新稿')
  const done = await resumed.waitFor('done')
  assert.equal(done.result, '新稿')
  assert.equal(done.attempts, 4)
  assert.equal(done.session, 'session-a')
  assert.equal(second.read(a).sessions.length, 1)
  assert.equal(second.read(a).sessions[0].turns, 5)
  late.resolve('过期稿')
  await tick()
  assert.deepEqual(second.read(a).tasks[0], done)
  resumed.close()
})

test('M72 · 确认中的 MCP 调用可重开核对，已发出的调用中断后不会重复执行', async (t) => {
  const { open } = fixture(t)
  const first = open()
  const data = company(task('meeting', 'queued', 'model'))
  data.employees[0].profile.tools.push('draft_markdown')
  first.write(a, data)
  let requests = 0,
    calls = 0
  const late = Promise.withResolvers()
  const decide = () => {
    requests++
    return {
      action: 'tool',
      name: 'remote',
      args: { query: '名额' },
      usage: { input: 15, output: 4 },
    }
  }
  const execute = () => {
    calls++
    return late.promise
  }
  const worker = runtime(first, decide, execute)
  const pending = await worker.waitFor('approval')
  worker.close()
  const second = open()
  const resumed = runtime(second, decide, execute)
  assert.deepEqual(await resumed.waitFor('approval'), pending)
  assert.equal(calls, 0)
  assert.throws(() => resumed.confirm(a, 'meeting', 'wrong', true))
  resumed.confirm(a, 'meeting', pending.pending.id, true)
  await resumed.waitFor('running')
  assert.throws(() => resumed.confirm(a, 'meeting', pending.pending.id, true))
  resumed.close()
  const third = open()
  const final = runtime(third, decide, execute)
  late.resolve('迟到的回执')
  const state = await final.waitFor('uncertain')
  assert.equal(requests, 1)
  assert.equal(calls, 1)
  assert.deepEqual(state.usage, { input: 15, output: 4, unknown: 0 })
  assert.throws(() => final.confirm(a, 'meeting', pending.pending.id, true))
  assert.equal(state.receipts.length, 1)
  assert.equal(state.pending.id, pending.pending.id)
  final.close()
})

test('M72 · 本机后台重启即接续已排队任务，不依赖页面请求唤醒，重复提交不重复协作', async (t) => {
  const { openHarness } = await import('../backend/dist/modules/employees/runtime.js')
  const { path } = fixture(t)
  const launch = () =>
    openHarness({
      path,
      settings: {},
      duty: {},
      transport: () => {
        throw Error('本地演练不可联网')
      },
    })
  const employees = ['lin', 'man'].map((id) => ({
    id,
    name: id,
    role: '员工',
    profile: { tools: ['build_brief'], system: '', model: null },
  }))
  const command = {
    op: 'submit',
    approved: true,
    id: 'run1',
    owner: 'lin',
    engine: 'local',
    limit: 12,
    goal: '整理活动摘录',
    source: '周日上午，活动预留 36 个名额。',
    grants: [],
    employees,
  }
  let service = launch()
  const request = (cmd) => service.request({ client: 'c'.repeat(48), company: 'shop', ...cmd })
  try {
    const initial = await request(command)
    assert.equal(initial.tasks[0].phase, 'queued')
    service.close()
    service = launch()
    // No reads, UI, or follow-up calls. Let the local job and reply pass
    // through the service's own immediate queue after startup.
    for (let i = 0; i < 50; i++) await tick()
    const done = await request({ op: 'read' })
    assert.deepEqual(
      done.tasks.map((t) => t.phase),
      ['done', 'done'],
    )
    assert.equal(done.sessions.length, 2)
    assert.match(done.tasks[0].result, /36/)
    assert.ok(done.tasks[0].history.some((e) => e.type === 'reply'))
    service.close()
    service = launch()
    const retry = await request(command)
    assert.notEqual(retry.revision, done.revision)
    assert.deepEqual(retry, { ...done, revision: retry.revision })
  } finally {
    service.close()
  }
})

test('M72 · 模型等待回执时重启，原调用只计一次，人工核对能结束原单而不重发', async (t) => {
  const { openHarness } = await import('../backend/dist/modules/employees/runtime.js')
  const { openDuty } = await import('../backend/dist/modules/workforce/application/duty.js')
  const { config } = await import('../backend/dist/http/gateway.js')
  const { path } = fixture(t)
  const settings = config({ CONSORS_MODEL: 'review72' })
  const scope = { company: 'bookshop', client: 'd'.repeat(48) }
  const pending = Promise.withResolvers()
  let requests = 0
  const transport = () => {
    requests++
    return pending.promise
  }
  const launch = () => {
    const duty = openDuty({ path: path + '.duty', settings, transport })
    const service = openHarness({ path, settings, duty, transport })
    return {
      close() {
        service.close()
        duty.close()
      },
      account: (action = 'sync', extra = {}) => duty.request({ ...scope, action, ...extra }),
      request: (cmd) => service.request({ ...scope, ...cmd }),
    }
  }
  let host = launch()
  try {
    host.account('limit', { target: '', calls: 3, usd: null })
    const submit = {
      op: 'submit',
      approved: true,
      id: 'claim72',
      owner: 'lin',
      engine: 'model',
      limit: 3,
      goal: '核查活动',
      source: '36 个名额。',
      grants: [],
      employees: [
        {
          id: 'lin',
          name: '林夏',
          role: '主管',
          profile: { model: '', system: '', tools: ['draft_markdown'] },
        },
      ],
      routes: [
        {
          owner: 'lin',
          alias: settings.model,
          model: settings.model,
          destination: new URL(settings.endpoint).origin,
        },
      ],
    }
    await host.request(submit)
    for (let i = 0; i < 50 && !requests; i++) await tick()
    assert.equal(requests, 1)
    const original = await host.request({ op: 'read' })
    assert.equal(original.tasks[0].phase, 'thinking')
    assert.equal(host.account().jobs[0].status, 'calling')
    host.close()
    host = launch()
    pending.reject(Error('本次未收到回执'))
    await tick()
    const read = await host.request({ op: 'read' })
    const [job] = read.tasks
    assert.equal(job.phase, 'uncertain')
    assert.equal(job.usage.unknown, 1)
    assert.equal(job.session, original.tasks[0].session)
    assert.equal(host.account().jobs[0].status, 'uncertain')
    const confirm = { op: 'resolve', id: job.id, call: job.pending.id, approved: true }
    await assert.rejects(host.request({ ...confirm, approved: false }))
    await assert.rejects(host.request({ ...confirm, call: 'outdated' }))
    const ended = await host.request(confirm)
    assert.equal(ended.tasks[0].phase, 'stopped')
    assert.equal(ended.tasks[0].pending, undefined)
    assert.equal(ended.tasks[0].history.at(-1).type, 'resolved')
    await assert.rejects(host.request(confirm))
    host.close()
    host = launch()
    const replay = await host.request(submit)
    assert.notEqual(replay.revision, ended.revision)
    assert.deepEqual(replay, { ...ended, revision: replay.revision })
    assert.equal(host.account().jobs.length, 1)
    assert.equal(host.account().totals.used, 1)
    assert.equal(requests, 1)
  } finally {
    host.close()
  }
})
