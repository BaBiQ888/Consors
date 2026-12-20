import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, realpathSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { healthy, manage, matchesApi, profile, readJob, saveDescription } from '../scripts/macos-api.mjs'

const mac = { skip: process.platform !== 'darwin' }
function folder(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'consors & API ')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('macOS API · 目录与端口隔离，配置不携带终端凭据、临时代理或网页启动参数', (t) => {
  const dir = folder(t)
  const spec = profile(dir)
  assert.equal(spec.job.WorkingDirectory, dir)
  assert.deepEqual(spec.job.EnvironmentVariables, { CONSORS_API_PORT: '4398' })
  assert.equal(spec.job.KeepAlive, true)
  assert.ok(spec.job.ThrottleInterval >= 10)
  assert.deepEqual(spec.job.ProgramArguments, [process.execPath, resolve('backend/dist/start.js'), '--api-only'])
  assert.equal(profile(dir, '4398').target, spec.target)
  assert.notEqual(profile(folder(t)).target, spec.target)
  assert.notEqual(profile(dir, '4401').target, spec.target)
  for (const port of ['02222', '1000', '-1', '0', '65536', '4433;id', '4433\n'])
    assert.throws(() => profile(dir, port), /端口/)
  const valid = process.execPath + ' ' + spec.job.ProgramArguments[1] + ' --api-only'
  assert.ok(matchesApi(dir, valid))
  for (const wrong of [valid + ' --tools', valid.replace('start.js', 'other.js'), valid.replace('node ', 'other ')])
    assert.equal(matchesApi(dir, wrong), false)
  assert.ok(matchesApi(resolve('.consors/acceptance'), '/bin/node ../../backend/dist/start.js --api-only'))
})

test('macOS API · 配置文件权限和转义，保护原有文件及异名服务', mac, async (t) => {
  const spec = profile(folder(t))
  await saveDescription(spec)
  await saveDescription(spec)
  assert.equal(statSync(spec.path).mode & 0o777, 0o600)
  const plist = spawnSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', spec.path], { encoding: 'utf8' })
  assert.equal(plist.status, 0)
  assert.deepEqual(JSON.parse(plist.stdout), spec.job)
  writeFileSync(spec.path, 'different')
  await assert.rejects(saveDescription(spec), /已有不同/)
  assert.equal(readFileSync(spec.path, 'utf8'), 'different')
  spec.control = (op) => {
    assert.equal(op, 'print')
    return { status: 0, stdout: 'path = /other.plist\npid = 132\n' }
  }
  assert.throws(() => readJob(spec), /配置位置/)
  await assert.rejects(manage('down', spec), /配置位置/)
})

const absent = { status: 113, stderr: 'Could not find service' }
test('macOS API · 状态探针核对 PID，拒绝重定向、过大响应和错误会话', mac, async (t) => {
  let calls = 0
  const local = createHttpServer((req, res) => {
    calls++
    if (calls === 1) return res.writeHead(302, { Location: '/redirect' }).end()
    if (calls === 2) return res.writeHead(200, { 'Content-Length': '300000' }).end()
    if (calls === 3) return res.end(JSON.stringify({ duty: true, cloud: true, token: 'invalid' }))
    res.end(JSON.stringify({ duty: true, cloud: true, token: 'a'.repeat(48) }))
  })
  local.listen(0, '127.0.0.1')
  await once(local, 'listening')
  t.after(() => local.close())
  const { port } = local.address()
  assert.equal(await healthy(port, process.ppid), false)
  assert.equal(calls, 0)
  assert.equal(await healthy(port, process.pid), false)
  assert.equal(calls, 1)
  assert.equal(await healthy(port, process.pid), false)
  assert.equal(await healthy(port, process.pid), false)
  assert.equal(await healthy(port, process.pid), true)
  assert.equal(calls, 4)
})

async function reserve() {
  const probe = createServer((socket) => socket.destroy()).listen(0, '127.0.0.1')
  await once(probe, 'listening')
  return probe
}

test('macOS API · 无权查询、端口冲突和加载失败时不接管其他进程', async (t) => {
  const probe = await reserve()
  t.after(() => probe.close())
  const spec = profile(folder(t), String(probe.address().port))
  spec.control = () => ({ status: 1, stderr: 'private test diagnostic' })
  await assert.rejects(manage('up', spec), /无法查询/)
  spec.control = (op) => {
    assert.equal(op, 'print')
    return absent
  }
  await assert.rejects(manage('up', spec), /端口已占用/)
  await assert.rejects(manage('status', spec), /不属于/)
  await assert.rejects(manage('restart', spec), /没有对应/)
  assert.match(await manage('down', spec), /没有对应/)
  assert.equal(probe.listening, true)
  if (process.platform !== 'darwin') return
  await assert.rejects(manage('up', spec, '-1'), /进程号/)
  assert.equal(probe.listening, true)
  await new Promise((done) => probe.close(done))
  spec.control = (op) => op === 'print' ? absent : { status: 5, stderr: 'private test diagnostic' }
  await assert.rejects(manage('up', spec), (e) => /launchctl 5/.test(e.message) && !e.message.includes('private'))
})

// Only the service manager is controlled. Start the actual API with exactly the
// generated arguments, working directory and allow-listed environment.
test('macOS API · 真实后端就绪、重复启动、重启换凭据和停服保留数据', mac, async (t) => {
  const probe = await reserve()
  const spec = profile(folder(t), String(probe.address().port))
  await new Promise((done) => probe.close(done))
  let child
  let starts = 0
  const running = new Set()
  t.after(async () => {
    await Promise.all([...running].map(async (p) => {
      const exit = once(p, 'exit')
      p.kill('SIGTERM')
      await exit
    }))
  })
  spec.control = (op, target, path) => {
    if (op === 'bootstrap') {
      assert.equal(path, spec.path)
      assert.equal(child, undefined)
      const { ProgramArguments: [exe, ...args], WorkingDirectory: cwd, EnvironmentVariables: env } = spec.job
      const p = spawn(exe, args, { cwd, env, stdio: 'ignore' })
      running.add(p)
      p.once('exit', () => running.delete(p))
      child = p
      starts++
      return { status: 0 }
    }
    assert.equal(target, spec.target)
    if (op === 'print')
      return child ? { status: 0, stdout: 'path = ' + spec.path + '\npid = ' + child.pid } : absent
    assert.equal(op, 'bootout')
    child.kill('SIGTERM')
    child = undefined
    return { status: 0 }
  }
  const session = async () => (await (await fetch('http://127.0.0.1:' + spec.port + '/', {
    headers: { Connection: 'close' },
  })).json()).token
  assert.match(await manage('up', spec), /就绪/)
  const first = await session()
  assert.ok(first)
  const db = join(spec.dir, 'duty.sqlite')
  const inode = statSync(db).ino
  assert.match(await manage('status', spec), /就绪/)
  assert.match(await manage('up', spec), /就绪/)
  assert.equal(starts, 1)
  assert.match(await manage('restart', spec), /就绪/)
  assert.equal(starts, 2)
  assert.ok((await session()) !== first)
  assert.match(await manage('down', spec), /已停止/)
  assert.equal(statSync(db).ino, inode)
  assert.throws(() => statSync(spec.path), { code: 'ENOENT' })
})
