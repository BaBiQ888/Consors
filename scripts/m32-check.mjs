// Launch the packaged service in an empty directory. Never load a user's local
// .env.local, credentials, company files or SQLite databases for this check.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

async function ports() {
  const held = []
  try {
    for (let i = 0; i < 2; i++) {
      const socket = createServer().listen(0, '127.0.0.1')
      await once(socket, 'listening')
      held.push(socket)
    }
    return held.map((s) => String(s.address().port))
  } finally {
    await Promise.all(held.map((socket) => new Promise((resolve) => socket.close(resolve))))
  }
}

async function verify(origin, toolsPort, dir) {
  const home = await fetch(origin, { signal: AbortSignal.timeout(8000), redirect: 'error' })
  assert.equal(home.status, 200)
  const html = await home.text()
  const token = html.match(/<meta name="consors-duty" data-token="([^"]+)"/)?.[1]
  assert.ok(token, '未加载本机值班服务')
  const call = async (data, expected = 200) => {
    const res = await fetch(origin + '/api/tools', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: { 'x-consors': token, origin, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
    const body = await res.json()
    assert.equal(res.status, expected, body.error)
    return body
  }
  const { connectors } = await call({ action: 'catalog' })
  assert.deepEqual(connectors.map((c) => c.adapter).sort(), ['archive', 'calendar', 'checklist'])
  for (const { adapter, id, key, origin: target } of connectors) {
    assert.equal(target, 'http://127.0.0.1:' + toolsPort)
    const isMcp = adapter === 'checklist'
    const probe = await call({ id, key, action: isMcp ? 'list' : 'probe', confirm: true })
    if (isMcp) assert.equal(probe.tools[0].name, 'review_checklist')
    else assert.equal(probe.status, 204)
    const input = isMcp
      ? { text: '- [ ] 核对封面授权' }
      : {
          title: '本机联调',
          body: '核对周报和引语授权。',
          ...(adapter === 'calendar' ? { day: '2028-02-29' } : {}),
        }
    const request = {
      id,
      key,
      company: 'checkCompany',
      owner: 'checkStaff',
      tool: isMcp ? 'review_checklist' : '',
      input,
    }
    if (isMcp) request.schema = JSON.stringify(probe.tools[0].inputSchema, null, 2)
    const prepare = async () => {
      const { nonce } = await call({ ...request, action: 'prepare' })
      return { ...request, action: 'run', nonce }
    }
    const ticket = await prepare()
    const output = await call(ticket)
    await call(ticket, 400)
    if (isMcp) {
      assert.match(output.text, /第 1 行 · 待核对负责人和期限/)
      console.log('✓ MCP 初始化、目录匹配、行动项核查和单次确认')
      continue
    }
    const { file } = output
    const root = join(dir, '.consors/tool-deliveries', file.group)
    assert.match(file.name, /^[a-f0-9]{32}\.(md|ics)$/)
    const bytes = await readFile(join(root, file.name))
    assert.equal(bytes.toString(), output.text)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256)
    assert.equal(file.duplicate, false)
    const retry = await call(await prepare())
    assert.equal(retry.file.duplicate, true)
    assert.equal(retry.file.name, file.name)
    if (adapter === 'calendar') {
      assert.match(output.text, /DTEND;VALUE=DATE:20280301/)
      assert.equal((await readdir(root)).length, 2)
    }
    console.log(
      '✓ ' +
        (adapter === 'calendar' ? 'iCalendar 日程' : 'Markdown 归档') +
        '，应用连接、落盘、去重及 SHA-256',
    )
  }
}

const [officePort, toolsPort] = await ports()
const dir = await mkdtemp(join(tmpdir(), 'consors-tool-check-'))
const child = spawn(
  process.execPath,
  [fileURLToPath(new URL('../backend/dist/start.js', import.meta.url)), '--tools'],
  {
    cwd: dir,
    env: { CONSORS_PORT: officePort, CONSORS_TOOLS_PORT: toolsPort },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)
const stopped = once(child, 'close')
let startup = ''
child.stderr.on('data', (chunk) => {
  startup = (startup + chunk.toString()).slice(-350)
})
const timer = setTimeout(() => child.kill(), 15000)
try {
  const started = await Promise.race([
    once(child.stdout, 'data').then(() => true),
    stopped.then(() => false),
  ])
  clearTimeout(timer)
  if (!started) throw Error('工具服务未启动。' + startup)
  console.log('自检专用回环端口，工作台 ' + officePort + '，工具 ' + toolsPort)
  await verify('http://127.0.0.1:' + officePort, toolsPort, dir)
} finally {
  clearTimeout(timer)
  if (child.exitCode === null && child.signalCode === null) child.kill()
  await stopped
  await rm(dir, { recursive: true, force: true })
}
console.log('自检通过。临时工作区已清理。')
