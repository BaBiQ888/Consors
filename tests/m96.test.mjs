import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { setImmediate as tick, setTimeout as pause } from 'node:timers/promises'
import { sandboxItems } from '../shared/dist/contracts/sandbox.js'
import { createEmployeeSandbox } from '../backend/dist/modules/tools/sandbox.js'
import { createDynamic } from '../backend/dist/modules/tools/browser.js'
import { createDesktop } from '../backend/dist/modules/tools/desktop.js'
import { createRuntime } from '../backend/dist/modules/tools/runtime.js'
import { mcpBinding } from '../backend/dist/modules/employees/adapters/mcp.js'
import { createEmployeeScheduler } from '../backend/dist/modules/employees/application/scheduler.js'
import {
  executeTool, grantedToolName, grantedTools, previewTool, validateGrants,
} from '../backend/dist/modules/employees/tool-runtime.js'

const origin = 'https://events.example.org'
const env = { CONSORS_EMPLOYEE_SANDBOX: '1', CONSORS_DYNAMIC_ORIGINS: origin }
const [web, stats, save] = sandboxItems
const space = 'a'.repeat(64)
const request = (item, args, overrides = {}) => ({
  item, args, space, env, taskId: 'work', root: 'work', company: 'shop', owner: 'lin',
  verify() {}, ...overrides,
})
const page = {
  kind: 'web', title: '周报', text: '33 席', origin, url: origin + '/', session: 'b'.repeat(48),
  labels: [
    { kind: 'click', href: origin + '/events', label: '展会' },
    { kind: 'click', href: origin + '/event?visitor=1', label: '私密' },
    { kind: 'click', href: 'https://other.example.org/events', label: '跨源' },
  ],
}

test('A162 · 员工按单授权，关闭开关、伪造声明、凭据、跨源和撤权在调用前被拒', async () => {
  const grant = { id: 'mcp:' + web.id, item: web, kind: 'mcp', owners: ['lin'] }
  const task = { id: 'work', root: 'work', owner: 'lin', team: ['lin', 'qiao'], engine: 'model' }
  const employees = task.team.map((id) => ({ id, profile: { model: '', tools: ['draft_markdown'] } }))
  const state = { company: 'shop', tasks: [task], employees, grants: [grant] }
  validateGrants(state.grants, employees)
  const call = { id: 'call', name: grantedToolName(grant), args: { origin } }
  assert.ok(grantedTools(state, task).some((tool) => tool.name === call.name))
  assert.ok(!grantedTools(state, { ...task, owner: 'qiao' }).some((tool) => tool.name === call.name))
  assert.equal((await previewTool(state, task, call, { env })).origin, 'local://consors/sandbox')
  assert.throws(() => mcpBinding(web, {}, call.args))
  assert.throws(() => mcpBinding({ ...web, schema: '{}' }, env, call.args))
  assert.throws(() => mcpBinding(save, env, { mode: 'save', name: 'abc', text: 'password = placeholder' }))
  for (const args of [{ origin: 'https://other.example.org' }, { origin, follow: '/login' },
    { origin, follow: '/x?y' }, { origin, cookie: 'placeholder' }])
    assert.throws(() => mcpBinding(web, env, args))
  await assert.rejects(executeTool(state, task, call, { env, space }), /确认/)
  grant.owners = []
  await assert.rejects(executeTool(state, task, call, { env, space, approved: true }), /授权/)
})

test('A162 · 首页只返回同源公开链接，重新核对后再访问，取消和撤权仍关闭会话', async () => {
  const calls = []
  const controller = new AbortController()
  const browse = async ({ site, action, session }, signal) => {
    calls.push(action)
    if (action === 'close') {
      assert.equal(session, page.session)
      assert.equal(signal, undefined)
      return { closed: true }
    }
    if (calls.length === 7) controller.abort()
    return { ...page, url: site }
  }
  const run = createEmployeeSandbox({ browse })
  const value = JSON.parse(await run(request(web, { origin })))
  assert.deepEqual(value.links, [{ label: '展会', path: '/events' }])
  assert.ok(!JSON.stringify(value).includes(page.session))
  const detail = JSON.parse(await run(request(web, { origin, follow: value.links[0].path })))
  assert.equal(detail.path, '/events')
  await assert.rejects(run(request(web, { origin }, { signal: controller.signal })))
  let checks = 0
  await assert.rejects(run(request(web, { origin, follow: '/events' }, {
    verify() { if (++checks > 1) throw Error('已撤权') },
  })), /撤权/)
  assert.deepEqual(calls, Array(5).fill(['open', 'close']).flat())
})

test('A162 · 专用凭据输入框由本人接管，未读取页面正文或传递会话票据', async () => {
  let closed = 0, takeover = 0
  const browser = createDynamic({
    env,
    dns: async (host) => {
      assert.equal(host, 'events.example.org')
      return ['93.184.216.34']
    },
    request: () => assert.fail('测试不应联网'),
    load: () => ({ path: '/mock', chromium: {
      launch: async (options) => {
        assert.equal(options.chromiumSandbox, true)
        assert.equal(options.env.CONSORS_EMPLOYEE_SANDBOX, undefined)
        return {
          close: async () => { closed++ },
          on() {},
          newContext: async () => ({
            setDefaultTimeout() {}, on() {}, async routeWebSocket() {}, async route() {},
            newPage: async () => ({
              async goto(site) { assert.equal(site, origin + '/') }, on() {}, url: () => origin + '/',
              locator: (selector) => {
                assert.match(selector, /type=password/)
                return { count: async () => 1 }
              },
            }),
          }),
        }
      },
    } }),
  })
  const run = createEmployeeSandbox({ browse: (cmd, signal) => browser(cmd, signal, true) })
  const result = await run(request(web, { origin }, { requestTakeover() {
    assert.equal(closed, 1)
    takeover++
  } }))
  assert.equal(takeover, 1)
  assert.match(result, /本人接管/)
  assert.doesNotMatch(result, /[a-f0-9]{48}/)
})

test('A163 · 仅交付本次 UTF-8 文件，同名不覆盖，员工、客户端和任务各自隔离', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'consors-sandbox-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const launched = []
  const desktop = createDesktop({ directory, openApp: async (data) => launched.push(data) })
  const run = createEmployeeSandbox({ desktop })
  const args = { mode: 'reveal', name: '核对表', text: '合计 33' }
  for (const scope of [{}, { taskId: 'next' }, { owner: 'qiao' }, { space: 'b'.repeat(64) }]) {
    const result = await run(request(save, args, scope))
    assert.equal(JSON.parse(result).name, '核对表.txt')
    assert.doesNotMatch(result, /nonce|folder|client|path/)
  }
  assert.equal(new Set(launched.map((item) => item.path)).size, 4)
  for (const item of launched) {
    assert.equal(item.mode, 'reveal')
    assert.equal(await readFile(item.path, 'utf8'), args.text)
  }
  await assert.rejects(run(request(save, args)))
  await assert.rejects(run(request(save, { ...args, name: '../host' })))
  await assert.rejects(run(request(save, { ...args, mode: 'open' })))
  assert.equal(launched.length, 4)
})

test('A163 · 访达显示本单文本，拒绝覆盖及越界路径', {
  skip: process.env.CONSORS_TEST_FINDER !== '1' && '需要显式允许在 Mac 显示临时文件',
}, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'consors-reveal-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const run = createEmployeeSandbox({ desktop: createDesktop({ directory }) })
  const args = { mode: 'reveal', name: '验收样例', text: '合计 33' }
  const result = await run(request(save, args))
  assert.equal(JSON.parse(result).name, '验收样例.txt')
  assert.doesNotMatch(result, /nonce|folder|client|path/)
  await assert.rejects(run(request(save, { ...args, text: '不可覆盖' })))
  await assert.rejects(run(request(save, { ...args, name: '../other' })))
})

test('A163/A164 · Docker 实算后中断在运行的容器，回收后票据失效', {
  skip: process.env.CONSORS_TEST_DOCKER !== '1' && '需要显式允许本机 Docker',
  timeout: 45000,
}, async (t) => {
  const config = await mkdtemp(join(tmpdir(), 'consors-docker-'))
  t.after(() => rm(config, { recursive: true, force: true }))
  const socket = existsSync('/var/run/docker.sock') ? '/var/run/docker.sock' : join(homedir(), '.docker/run/docker.sock')
  const list = async () => {
    const { stdout } = await promisify(execFile)('docker', [
      '--config', config, '--host', 'unix://' + socket, 'ps', '-a', '--filter', 'name=consors-m44-',
      '--format', '{{.Names}} {{.State}}',
    ], { timeout: 3000 })
    return stdout.trim().split('\n').filter(Boolean)
  }
  const before = new Set((await list()).map((row) => row.split(' ')[0]))
  const added = async () => (await list()).filter((row) => !before.has(row.split(' ')[0]))
  const runtime = createRuntime({ env: {} })
  const run = createEmployeeSandbox({ runtime })
  const result = await run(request(stats, { values: [10, 23] }))
  assert.deepEqual(JSON.parse(result), { count: 2, total: 33, median: 16.5 })
  assert.deepEqual(await added(), [])

  const job = { language: 'javascript', code: 'setTimeout(() => {}, 7000)', files: [], packages: [] }
  const { token } = await runtime({ action: 'preview', job })
  const command = { action: 'run', token, job, confirmed: true }
  const stop = new AbortController()
  const pending = assert.rejects(runtime(command, stop.signal), /停止/)
  try {
    const deadline = Date.now() + 5000
    while (!(await added()).some((row) => row.endsWith(' running'))) {
      assert.ok(Date.now() < deadline, '未观察到运行中的容器')
      await pause(80)
    }
  } finally {
    stop.abort()
    await pending
  }
  assert.deepEqual(await added(), [])
  await assert.rejects(runtime(command), /失效/)
})

test('A163/A164 · 隔离容器仅读数字列，拒绝错误回执，中止后按随机容器名清理', async () => {
  const calls = []
  const controller = new AbortController()
  let total = 33
  const runtime = createRuntime({ env: {}, docker: async (args, input, signal) => {
    if (args[0] === 'image') return 'sha256:' + 'a'.repeat(64) + ' linux none'
    calls.push(args)
    if (args[0] === 'rm') return ''
    assert.ok(args.includes('--network=none') && args.includes('--read-only') && args.includes('--rm'))
    assert.ok(!args.some((v) => /^(-v|--mount|--volume)/.test(v)))
    assert.deepEqual(JSON.parse(input).files, [{ name: 'values.json', text: '[10,23]' }])
    if (calls.length === 3) {
      controller.abort()
      signal.throwIfAborted()
    }
    return JSON.stringify({
      ok: true, stdout: JSON.stringify({ count: 2, total, median: 16.5 }), stderr: '', files: [],
    })
  } })
  const run = createEmployeeSandbox({ runtime })
  const args = { values: [10, 23] }
  assert.deepEqual(JSON.parse(await run(request(stats, args))), { count: 2, total: 33, median: 16.5 })
  await assert.rejects(run(request(stats, { ...args, code: 'unapproved' })))
  total = 34
  await assert.rejects(run(request(stats, args)))
  await assert.rejects(run(request(stats, args, { signal: controller.signal })))
  const last = calls.at(-1)
  assert.deepEqual(last, ['rm', '--force', calls.at(-2).find((v) => v.startsWith('--name=')).slice(7)])
})

test('A164 · 可信接管结束为求助，关闭结果不明会暂停，旧确认不能重放', async (t) => {
  for (const closed of [true, false]) {
    let opens = 0
    const run = createEmployeeSandbox({ browse: async ({ action }) => {
      if (action === 'close') return { closed }
      opens++
      return { ...page, text: '请输入验证码', labels: [] }
    } })
    const key = JSON.stringify(['client', 'shop'])
    let state = {
      company: 'shop',
      employees: [{ id: 'lin', name: '林', role: '复核', profile: {
        model: '', tools: ['draft_markdown'], system: '',
      } }],
      sessions: [{ id: 'one', owner: 'lin', created: 1, updated: 1, turns: 1 }],
      tasks: [{ id: 'work', root: 'work', owner: 'lin', team: ['lin'], session: 'one', goal: '核对',
        engine: 'model', phase: 'queued', limit: 5, created: 1, updated: 1, attempts: 0,
        history: [], result: '', source: '', usage: { input: 0, output: 0, unknown: 0 } }],
    }
    const failures = []
    const agent = createEmployeeScheduler({
      store: { read: () => structuredClone(state), write: (_, s) => { state = structuredClone(s) } },
      charge() {}, onError: (error) => failures.push(error),
      tools: () => [{ name: 'inspect', kind: 'mcp', description: '读取网页', parameters: { type: 'object' } }],
      decide: () => ({ action: 'tool', name: 'inspect', args: { origin }, usage: { input: 1, output: 1 } }),
      execute: (_, __, call, options) => {
        assert.equal(options.approved, true)
        return run(request(web, call.args, options))
      },
    })
    t.after(() => agent.close())
    const waitFor = async (phase) => {
      for (let i = 0; i < 50 && state.tasks[0].phase !== phase; i++) await tick()
      assert.deepEqual(failures, [])
      assert.equal(state.tasks[0].phase, phase)
    }
    agent.kick(key)
    await waitFor('approval')
    assert.equal(opens, 0)
    const id = state.tasks[0].pending.id
    agent.confirm(key, 'work', id, true)
    await waitFor(closed ? 'help' : 'uncertain')
    assert.throws(() => agent.confirm(key, 'work', id, true))
    assert.equal(opens, 1)
    assert.doesNotMatch(JSON.stringify(state), /请输入验证码/)
  }
})
