import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fork, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

async function available(port) {
  const server = createServer()
  try {
    await once(server.listen(port, '127.0.0.1'), 'listening')
    return server.address().port
  } catch (error) {
    if (port && error.code === 'EADDRINUSE') return available(0)
    throw error
  } finally {
    if (server.listening) await new Promise(done => server.close(done))
  }
}

test('M111 Mac 图形自检与独立网页同时运行，关闭桌面不影响网页', {
  skip: process.platform !== 'darwin' || !process.env.CONSORS_TEST_APP, timeout: 80000,
}, async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'consors desktop '))
  const stops = []
  t.after(async () => {
    for (const stop of stops.reverse()) await stop()
    await rm(cwd, { recursive: true, force: true })
  })
  const web = await available(4399)
  const backend = await available(4398)
  const env = { CONSORS_PORT: String(web), CONSORS_API_PORT: String(backend) }
  async function start(file, args) {
    const child = fork(resolve(file), args, { env, cwd, silent: true })
    const exit = once(child, 'exit')
    stops.push(async () => { if (child.exitCode === null) child.kill(); await exit })
    assert.equal((await Promise.race([once(child, 'message', { signal: AbortSignal.timeout(8000) }), exit]))[0], 'ready')
  }
  await start('backend/dist/start.js', ['--api-only'])
  await start('frontend/start.mjs', [])
  const page = async () => {
    const response = await fetch('http://127.0.0.1:' + web)
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /meta name="consors-duty"/)
    assert.doesNotMatch(html, /__TAURI__/)
    return html.match(/name="consors-duty" data-token="([^"]+)"/)?.[1]
  }
  const token = await page()
  assert.ok(token)
  const binary = join(resolve(process.env.CONSORS_TEST_APP), 'Contents/MacOS/Consors')
  const child = spawn(binary, ['--self-test'], {
    cwd, env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, TMPDIR: cwd },
    timeout: 60000,
  })
  const exit = once(child, 'exit')
  let result = ''
  child.stdout.on('data', chunk => { result += chunk })
  const [code] = await exit
  assert.equal(code, 0)
  assert.match(result, /WebGL, service, hidden job and restore OK/)
  assert.match(result, /import preview and copy OK/)
  assert.match(result, /backup, restore and identity repair OK/)
  assert.match(result, /menu, pending order and Markdown OK/)
  assert.match(result, /attachment consent OK/)
  assert.equal(await page(), token)
  t.diagnostic('Web ' + web + ' / API ' + backend + ' · ' + result.trim())
})
