import { fork } from 'node:child_process'
import { ports } from '../frontend/host/bridge.mjs'
try {
  process.loadEnvFile('.env.local')
} catch (e) {
  if (e.code !== 'ENOENT') throw Error('无法读取 .env.local')
}
const config = ports(process.env)
const children = new Set()
let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
}
function launch(file, args, env) {
  const child = fork(new URL(file, import.meta.url), args, { env })
  children.add(child)
  child.once('error', () => stop(1))
  child.once('exit', (code) => {
    children.delete(child)
    stop(code || 1)
  })
  return child
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop())
const backend = launch(
  '../backend/dist/start.js',
  ['--api-only', ...(process.argv.includes('--tools') ? ['--tools'] : [])],
  process.env,
)
backend.once('message', (status) => {
  if (stopping || status !== 'ready') return
  launch('../frontend/start.mjs', [], {
    CONSORS_API_PORT: String(config.api),
    CONSORS_PORT: String(config.web),
  })
})
