// Rebuild with the production compiler, then run only emitted ESM. A second
// save during compilation queues one more build before the API can restart.
import { spawn } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'

let service, compiler, timer
let pending = false
let busy = false
let stopping = false

function run(...args) {
  return spawn(process.execPath, args, { stdio: 'inherit' })
}

async function refresh() {
  if (busy || stopping) return
  busy = true
  pending = false
  try {
    if (service && service.exitCode === null && !service.signalCode) {
      service.kill('SIGTERM')
      await once(service, 'exit')
    }
    if (stopping) return
    compiler = run('scripts/build-server.mjs')
    const [code] = await once(compiler, 'exit')
    compiler = undefined
    if (stopping || pending) return
    if (code !== 0) {
      console.error('构建失败，等待修改后重试。')
      return
    }
    service = run('backend/dist/start.js', '--api-only', ...process.argv.slice(2))
    service.on('error', (error) => console.error(error.message))
  } finally {
    busy = false
    if (pending && !stopping) schedule()
  }
}

function schedule() {
  pending = true
  clearTimeout(timer)
  timer = setTimeout(refresh, 150)
}

// Poll source metadata only. Native recursive watchers can exhaust the file
// descriptor limit on development machines and also watch our own outputs.
function snapshot(dir) {
  let state = ''
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!['dist', 'node_modules'].includes(entry.name)) state += snapshot(path)
    } else if (entry.isFile() && /\.(?:tsx?|mjs|json)$/.test(path)) {
      const info = statSync(path, { throwIfNoEntry: false })
      if (info) state += path + ':' + info.mtimeMs + ':' + info.size + '\n'
    }
  }
  return state
}
const sources = () => snapshot('backend') + snapshot('shared')
let previous = sources()
const watcher = setInterval(() => {
  try {
    const current = sources()
    if (current !== previous) schedule()
    previous = current
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(error.message)
  }
}, 1000)

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stopping = true
    clearTimeout(timer)
    clearInterval(watcher)
    compiler?.kill('SIGTERM')
    service?.kill('SIGTERM')
  })
}
await refresh()
