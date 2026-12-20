// Local operator CLI. launchd owns only the API for this GUI login.
// The job description never serializes the invoking shell's environment.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, realpathSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { get } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { isEntry } from './is-entry.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const entry = join(root, 'backend/dist/start.js')
const uid = process.getuid?.()
const domain = 'gui/' + uid

export function profile(folder, port = '4398') {
  if (typeof port !== 'string' || !/^[1-9]\d{3,4}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
    throw Error('请使用 1024 到 65535 之间的 API 端口。')
  const cwd = realpathSync(resolve(root, folder || '.'))
  if (!lstatSync(cwd).isDirectory() || /[\x00-\x1f]/.test(cwd + entry + process.execPath))
    throw Error('请使用有效的本机工作目录。')
  const id = createHash('sha256').update(JSON.stringify([entry, cwd, port])).digest('hex').slice(0, 20)
  const label = 'org.consors.api.' + id
  const job = {
    Label: label,
    ProgramArguments: [process.execPath, entry, '--api-only'],
    WorkingDirectory: cwd,
    EnvironmentVariables: { CONSORS_API_PORT: port },
    KeepAlive: true,
    ThrottleInterval: 20,
    ExitTimeOut: 15,
    Umask: 0o077,
  }
  const dir = join(cwd, '.consors')
  return {
    port: Number(port), job, dir, path: join(dir, label + '.plist'),
    target: domain + '/' + label,
    control: (...args) => command('/bin/launchctl', args),
  }
}

function command(file, args, input) {
  const result = spawnSync(file, args, {
    input, encoding: 'utf8', timeout: 5000, maxBuffer: 256 * 1024,
  })
  if (result.error || result.signal) throw Error(file + ' 未完成，请检查当前用户的服务管理权限。')
  return result
}

// launchctl print may include other environment values. Never forward its output.
export function readJob(spec) {
  const reply = spec.control('print', spec.target)
  if (reply.status === 113 && /Could not find service/.test(reply.stderr)) return null
  if (reply.status) throw Error('无法查询当前用户的 launchd 服务。')
  const path = /^\s*path = (.+)$/m.exec(reply.stdout)?.[1]
  if (path !== spec.path) throw Error('同名服务的配置位置不一致，已保留该服务。')
  const pid = /^\s*pid = (\d+)$/m.exec(reply.stdout)?.[1]
  return { pid: Number(pid) || 0 }
}

export async function saveDescription(spec) {
  const result = command('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', '--', '-'], JSON.stringify(spec.job))
  if (result.status || !result.stdout.includes('<plist')) throw Error('无法生成 API 服务配置。')
  await mkdir(spec.dir, { recursive: true, mode: 0o700 })
  const owner = lstatSync(spec.dir)
  if (!owner.isDirectory() || owner.uid !== uid || (owner.mode & 0o022))
    throw Error('运行目录必须由当前用户持有，且不能允许其他用户写入。')
  try {
    await writeFile(spec.path, result.stdout, { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    const info = lstatSync(spec.path)
    if (!info.isFile() || info.uid !== uid || (info.mode & 0o077) ||
        info.size !== Buffer.byteLength(result.stdout) || await readFile(spec.path, 'utf8') !== result.stdout)
      throw Error('已有不同的服务配置，请先检查运行目录。')
  }
}

function busy(port) {
  return new Promise((resolve, reject) => {
    // Check bindability without contacting a foreign listener or racing a socket reset on exit.
    const probe = createServer((socket) => socket.destroy())
    probe.once('error', (e) => {
      if (e.code === 'EADDRINUSE') resolve(true)
      else reject(Error('无法确认 API 端口是否空闲。'))
    })
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(false)))
  })
}

export async function healthy(port, pid) {
  if (!pid) return false
  const owner = command('/usr/sbin/lsof', [
    '-nP', '-a', '-p', String(pid), '-iTCP@127.0.0.1:' + port, '-sTCP:LISTEN', '-t',
  ])
  if (owner.status || owner.stdout.trim() !== String(pid)) return false
  const { readBounded, parseBounded } = await import('../shared/dist/contracts/bytes.js')
  let response
  try {
    const signal = AbortSignal.timeout(1400)
    // The response contains a page credential. Keep the probe on loopback,
    // with no global proxy agent, redirects or response logging.
    response = await new Promise((ok, fail) => {
      get({ host: '127.0.0.1', port, agent: false, signal }, ok).once('error', fail)
    })
    if (response.statusCode !== 200 || Number(response.headers['content-length']) > 256 * 1024) return false
    const bytes = await readBounded(Readable.toWeb(response), 256 * 1024, signal)
    if (!bytes || signal.aborted) return false
    const info = parseBounded(bytes)
    return info?.duty === true && info.cloud === true && /^[a-f0-9]{48}$/.test(info.token)
  } catch {
    return false
  } finally {
    response?.destroy()
  }
}

// Before replacing a foreground API, prove that this login can load, serve
// and unload an isolated API. No private configuration is copied to the probe.
async function preflight() {
  const socket = createServer((client) => client.destroy())
  await new Promise((ok, fail) => socket.once('error', fail).listen(0, '127.0.0.1', ok))
  const { port } = socket.address()
  await new Promise((ok) => socket.close(ok))
  const folder = await mkdtemp(join(tmpdir(), 'consors-api-'))
  const probe = profile(folder, String(port))
  try {
    await manage('up', probe)
  } finally {
    await stop(probe)
    await rm(folder, { recursive: true, force: true })
  }
}

export function matchesApi(cwd, executable) {
  return [entry, relative(cwd, entry)].some((file) => {
    const tail = ' ' + file + ' --api-only'
    return executable.endsWith(tail) && /(^|\/)node$/.test(executable.slice(0, -tail.length))
  })
}

async function replace(spec, pid) {
  if (!/^[1-9]\d{0,8}$/.test(pid)) throw Error('请指定原 API 的进程号。')
  const verify = async () => {
    const cwd = spec.job.WorkingDirectory
    const location = command('/usr/sbin/lsof', ['-a', '-u', String(uid), '-p', pid, '-d', 'cwd', '-Fn'])
    const child = command('/bin/ps', ['-ww', '-p', pid, '-o', 'command='])
    if (location.status || child.status || !location.stdout.split('\n').includes('n' + cwd) ||
        !matchesApi(cwd, child.stdout.trim()) || !await healthy(spec.port, Number(pid)))
      throw Error('无法确认原进程属于此目录、当前用户和端口，未停止服务。')
  }
  await verify()
  await preflight()
  await verify()
  process.kill(Number(pid), 'SIGTERM')
  const end = Date.now() + 15000
  while (await busy(spec.port)) {
    if (Date.now() >= end) throw Error('原端口未释放，未强制停止进程。')
    await delay(250)
  }
}

async function stop(spec) {
  if (!readJob(spec)) return
  if (spec.control('bootout', spec.target).status)
    throw Error('无法停止该服务，请检查当前登录用户的权限。')
  const end = Date.now() + 17000
  while (readJob(spec) || await busy(spec.port)) {
    if (Date.now() >= end) throw Error('服务仍在退出或端口已被其他程序使用，未启动第二个后端。')
    await delay(250)
  }
  await unlink(spec.path).catch((e) => { if (e.code !== 'ENOENT') throw e })
}

async function waitReady(spec) {
  const end = Date.now() + 12000
  do {
    const active = readJob(spec)
    if (active && await healthy(spec.port, active.pid)) return active.pid
    await delay(300)
  } while (Date.now() < end)
  throw Error('API 启动超时，请检查后端构建、数据目录、端口和本机配置。')
}

export async function manage(action, spec, replacePid) {
  if (!['up', 'down', 'status', 'restart'].includes(action)) throw Error('未知 API 管理命令。')
  const current = readJob(spec)
  if (action === 'down') {
    await stop(spec)
    return current ? '常驻 API 已停止，数据保留。' : '没有对应的常驻 API。'
  }
  if (action === 'status' && !current) {
    if (await busy(spec.port)) throw Error('端口有其他进程监听，不属于该常驻 API。')
    throw Error('常驻 API 尚未启动。')
  }
  if (action === 'restart' && !current) throw Error('没有对应的常驻 API，请先执行 make api-up。')
  if (!lstatSync(entry, { throwIfNoEntry: false })?.isFile())
    throw Error('缺少已构建的 API，请先构建后端。')
  if (action === 'restart') await stop(spec)
  const start = !current || action === 'restart'
  if (start) {
    const occupied = await busy(spec.port)
    if (occupied && !(replacePid && action === 'up'))
      throw Error('API 端口已占用，请先停止原服务。未终止任何其他进程。')
    await saveDescription(spec)
    if (occupied) await replace(spec, replacePid)
    const result = spec.control('bootstrap', domain, spec.path)
    if (result.status) {
      const denied = /not permitted|permission denied/i.test(result.stderr)
      const cause = denied ? '当前会话没有管理权限' : '请检查当前图形登录会话、目录和权限'
      throw Error('macOS 未加载常驻 API（launchctl ' + result.status + '），' + cause + '。')
    }
  }
  try {
    const pid = await waitReady(spec)
    return '常驻 API 已就绪 · 127.0.0.1:' + spec.port + ' · PID ' + pid + ' · 未调用外部模型'
  } catch (error) {
    if (start) await stop(spec)
    throw error
  }
}

if (isEntry(import.meta.url)) {
  try {
    if (process.platform !== 'darwin' || !uid) throw Error('请使用 macOS 普通登录用户管理常驻 API。')
    const spec = profile(process.env.API_DIR, process.env.CONSORS_API_PORT || '4398')
    console.log(await manage(process.argv[2], spec, process.env.REPLACE_PID))
  } catch (error) {
    console.error(error.code ? '操作失败，请检查工作目录和权限。' : error.message)
    process.exitCode = 1
  }
}
