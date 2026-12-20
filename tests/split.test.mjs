import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, cp, access, lstat, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { createServer as httpServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { backendContracts, frontendFiles } from '../scripts/release-inputs.mjs'
import { api } from '../shared/dist/contracts/api.js'
import { ports } from '../frontend/host/bridge.mjs'

async function copyBackend(root) {
  await cp('backend/dist', join(root, 'backend/dist'), {
    recursive: true,
    async filter(path) {
      const info = await lstat(path)
      if (info.isDirectory()) return !['node_modules', 'types'].includes(basename(path))
      return info.isFile() && path.endsWith('.js') && !path.endsWith('-verification.js')
    },
  })
  for (const file of ['Makefile', 'package.json', ...backendContracts, 'shared/plugins', 'shared/fixtures'])
    await cp(file, join(root, file), { recursive: true, filter: (path) => !path.endsWith('.ts') && !path.endsWith('.mts') })
  await assert.rejects(access(join(root, 'backend/src')))
  await assert.rejects(access(join(root, 'node_modules')))
  await assert.rejects(access(join(root, 'backend/dist/types')))
}

async function allocate() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  return probe
}
async function start(file, env, cwd, args = []) {
  const p = fork(join(cwd, file), args, { env, cwd, silent: true })
  let err = ''
  p.stderr.on('data', (s) => {
    err += s
  })
  p.stdout.resume()
  const exit = once(p, 'exit')
  const stop = async () => {
    if (p.exitCode === null && p.signalCode === null) p.kill('SIGTERM')
    await exit
  }
  try {
    const ready = await Promise.race([
      once(p, 'message', { signal: AbortSignal.timeout(10000) }),
      exit,
    ])
    assert.equal(ready[0], 'ready', err)
  } catch (error) {
    await stop()
    throw error
  }
  return stop
}
test('独立进程 · 端口冲突和非回环地址不得透传', () => {
  assert.throws(() => ports({ CONSORS_API_PORT: '4399' }))
  assert.throws(() => ports({ CONSORS_API_PORT: 'http://example.org' }))
})
test('独立前端 · 只携带网页宿主与传输契约即可解析端口', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'consors-host-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const file of frontendFiles) await cp(file, join(root, file))
  await assert.rejects(access(join(root, 'backend')))
  await assert.rejects(access(join(root, 'shared/contracts')))
  const host = await import(pathToFileURL(join(root, 'frontend/host/bridge.mjs')).href)
  assert.deepEqual(host.ports({}), ports({}))
})

test(
  '独立进程 · UI、API 各自仅携带运行文件，停机、恢复、凭据轮换和端口隔离',
  { timeout: 30000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'consors-split-'))
    const stops = []
    t.after(async () => {
      for (const stop of stops.reverse()) await stop()
      await rm(root, { recursive: true, force: true })
    })
    const ui = join(root, 'web'),
      server = join(root, 'service')
    for (const file of frontendFiles) await cp(file, join(ui, file), { recursive: true })
    await copyBackend(server)
    await assert.rejects(access(join(ui, 'backend')))
    await assert.rejects(access(join(server, 'Consors.html')))
    const [a, b] = await Promise.all([allocate(), allocate()])
    const env = {
      CONSORS_PORT: String(a.address().port),
      CONSORS_API_PORT: String(b.address().port),
      HOME: root,
      PATH: process.env.PATH,
      TMPDIR: root,
    }
    const web = 'http://127.0.0.1:' + env.CONSORS_PORT,
      service = 'http://127.0.0.1:' + env.CONSORS_API_PORT
    await Promise.all([a, b].map((p) => new Promise((done) => p.close(done))))
    stops.push(await start('frontend/start.mjs', env, ui))
    const down = await fetch(web)
    assert.equal(down.status, 503)
    await down.text()
    async function launch() {
      const stop = await start(
        'backend/dist/start.js',
        { ...env, CONSORS_API_KEY: 'fixture-key-must-stay-in-backend' },
        server,
        ['--api-only'],
      )
      stops.push(stop)
      return stop
    }
    const close = await launch()
    const session = await (await fetch(service)).json()
    assert.equal(session.duty, true)
    assert.deepEqual(session.agentRuntime, ['duty', 'harness'])
    assert.ok(!JSON.stringify(session).includes('fixture-key-must-stay-in-backend'))
    const page = await fetch(web)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('cache-control'), 'no-store')
    const html = await page.text()
    assert.ok(html.includes('name="consors-duty" data-token="' + session.token + '"'))
    assert.ok(html.includes("connect-src 'self'"))
    assert.ok(html.includes('data-agent-runtime="duty harness"'))
    // Keep the same web and API processes across partial builds and atomic replacements.
    const file = join(ui, 'Consors.html')
    const original = await readFile(file, 'utf8')
    const build = (label) => original.replace('</head>', '<!-- build-' + label + ' --></head>')
    const refresh = async (expected) => {
      const res = await fetch(web)
      assert.equal(res.status, 200)
      const content = await res.text()
      assert.ok(content.includes('name="consors-duty" data-token="' + session.token + '"'))
      assert.ok(content.endsWith('</html>'))
      assert.equal(content.match(/<!-- build-([AB]) -->/)?.[1], expected)
    }
    try {
      await writeFile(file, build('A'))
      await refresh('A')
      await writeFile(file, build('B').split('<body>')[0])
      await refresh('A')
      await writeFile(file + '.next', build('B'))
      await rename(file + '.next', file)
      await refresh('B')
      assert.equal(Buffer.byteLength(build('A')), Buffer.byteLength(build('B')))
      await writeFile(file + '.next', build('A'))
      await rename(file + '.next', file)
      await refresh('A')
    } finally {
      await writeFile(file, original)
    }
    await refresh(undefined)
    const post = async (path, token, origin = web, body = { action: 'station' }) => {
      const res = await fetch(web + path, {
        method: 'POST',
        headers: { origin, 'Content-Type': 'application/json', 'X-Consors': token },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      return [res.status, data]
    }
    const command = { client: 'a'.repeat(48), company: 'demo', op: 'sessions' }
    const [code, reply] = await post(api.agentRuntime, session.token, web, {
      source: 'harness', version: 1, command,
    })
    assert.equal(code, 200)
    assert.equal(reply.action, 'sessions')
    assert.deepEqual(reply.receipt, (await post(api.harness, session.token, web, command))[1])
    const [status, info] = await post(api.cloud, session.token)
    assert.equal(status, 200, JSON.stringify(info))
    assert.match(info.station, /^[a-f0-9]{12}$/)
    for (const path of [api.worker, api.webhook, api.openWork, api.openApps, api.cloud + '?x=1', '/api/missing'])
      assert.equal((await post(path, session.token))[0], 404)
    assert.equal((await post(api.cloud, session.token, 'https://other.invalid'))[0], 403)
    assert.equal((await post(api.cloud, 'expired'))[0], 403)
    await close()
    assert.equal((await post(api.cloud, session.token))[0], 503)
    await launch()
    const next = await (await fetch(service)).json()
    assert.notEqual(session.token, next.token)
    assert.equal((await post(api.cloud, session.token))[0], 403)
    const [ready, result] = await post(api.cloud, next.token)
    assert.equal(ready, 200)
    assert.match(result.station, /^[a-f0-9]{12}$/)
    assert.notEqual(result.station, info.station) // station codes identify a process, not a database
  },
)

test('独立进程 · 拒绝连接后恢复上游，只处理新消息，原账仍待核对', { timeout: 30000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'consors-reconnect-'))
  const stops = []
  const received = []
  const provider = httpServer((req, res) => {
    received.push(req.url)
    req.resume()
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已连接' }] }],
      usage: { input_tokens: 5, output_tokens: 2 },
    }))
  })
  t.after(async () => {
    for (const stop of stops.reverse()) await stop()
    provider.closeAllConnections()
    provider.close()
    await rm(root, { recursive: true, force: true })
  })
  await copyBackend(root)
  for (const file of frontendFiles) await cp(file, join(root, file), { recursive: true })
  const [web, service, upstream] = await Promise.all([allocate(), allocate(), allocate()])
  t.after(() => {
    for (const server of [web, service, upstream]) if (server.listening) server.close()
  })
  const address = 'http://127.0.0.1:' + web.address().port
  const port = upstream.address().port
  const env = {
    HOME: root, PATH: process.env.PATH, TMPDIR: root,
    CONSORS_PORT: String(web.address().port), CONSORS_API_PORT: String(service.address().port),
  }
  await Promise.all([web, service].map((p) => new Promise((done) => p.close(done))))
  stops.push(await start('backend/dist/start.js', {
    ...env, CONSORS_MODEL: 'fixture', CONSORS_MODEL_PROTOCOL: 'openai-responses',
    CONSORS_BASE_URL: 'http://127.0.0.1:' + port + '/v1',
  }, root, ['--api-only']))
  stops.push(await start('frontend/start.mjs', env, root))
  const page = await (await fetch(address)).text()
  const token = page.match(/name="consors-duty" data-token="([^"]+)"/)[1]
  const scope = { company: 'isolated', client: 'c'.repeat(48) }
  async function duty(data) {
    const res = await fetch(address + api.agentRuntime, {
      method: 'POST',
      headers: { origin: address, 'X-Consors': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 1, source: 'duty', command: { ...scope, ...data } }),
    })
    const reply = await res.json()
    assert.equal(res.status, 200, reply.error)
    return reply.receipt
  }
  async function send(id, text) {
    const ticket = {
      id, name: 'fixture', kind: 'private', engine: 'model', role: '助理', target: 'task' + id,
      prompt: '简要回复', source: { id: 'doc', name: '消息', text },
      scope: { company: scope.company, owner: 'editor', source: 'doc', task: 'task' + id },
    }
    await duty({ action: 'submit', ticket })
    for (let i = 0; i < 150; i++) {
      const receipt = await duty({ action: 'sync', pending: [id] })
      const job = receipt.jobs.find((row) => row.id === id)
      if (job && ['done', 'failed', 'budget', 'uncertain'].includes(job.status)) return job
      await delay(10)
    }
    assert.fail('未收到工作回执')
  }
  await duty({ action: 'limit', target: '', calls: 2, usd: null })
  await new Promise((done) => upstream.close(done))
  const first = await send('first', '第一条')
  assert.equal(first.status, 'uncertain')
  assert.match(first.message, /代理.*拒绝连接/)
  assert.doesNotMatch(first.message, /127[.]0[.]0[.]1|ECONNREFUSED/)
  provider.listen(port, '127.0.0.1')
  await once(provider, 'listening')
  const second = await send('second', '新消息')
  assert.equal(second.status, 'done', second.message)
  assert.match(second.result.output.body, /已连接/)
  const final = await duty({ action: 'sync', pending: ['first', 'second'] })
  assert.equal(final.jobs.find((row) => row.id === 'first').status, 'uncertain')
  assert.equal(final.totals.used, 2)
  assert.equal(final.totals.held, 0)
  assert.deepEqual(received, ['/v1/responses'])
})

test('独立后端 · 仅用 ESM 运行文件即可加载网关、注入供应商并读取会话', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'consors-esm-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await copyBackend(root)
  const load = (path) => import(pathToFileURL(join(root, path)).href)
  const { createHandler } = await load('backend/dist/http/gateway.js')
  const { options, services } = await load('backend/dist/bootstrap/services.js')
  const env = { CONSORS_MODEL: 'fixture' }
  const config = options(['--api-only'], env)
  const app = await services(config, env, join(root, 'state'))
  try {
    const { settings } = config
    const { origin, token } = settings
    const headers = { host: new URL(origin).host, origin, 'X-Consors': token, 'Content-Type': 'application/json' }
    const post = (handler, path, body) =>
      handler(new Request(origin + path, { method: 'POST', headers, body: JSON.stringify(body) }))
    const office = createHandler(settings, null, assert.fail, app.duty, app.cloud, app.harness)
    const query = await post(office, api.agentRuntime, {
      version: 1, source: 'harness', command: { client: 'c'.repeat(48), company: 'fixture', op: 'sessions' },
    })
    assert.equal(query.status, 200)
    assert.deepEqual((await query.json()).receipt.sessions, [])
    const generate = createHandler(settings, null, async () =>
      Response.json({ choices: [{ finish_reason: 'stop', message: { content: '完成' } }] }))
    const reply = await post(generate, api.generate, { role: '编辑', prompt: '摘录', source: '合成样本' })
    assert.equal(reply.status, 200)
    assert.equal((await reply.json()).body, '完成')
  } finally {
    await app.close()
  }
})
