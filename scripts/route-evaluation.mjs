// Thin host. Comparison accepts a bounded JSON document on stdin only.
import { routeCommand } from '../backend/dist/modules/evaluation/route-controller.js'

const abort = new AbortController()
const stop = () => abort.abort()
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
async function evidence() {
  if (process.stdin.isTTY) throw Error()
  const input = []
  let bytes = 0
  const cancel = () => process.stdin.destroy()
  const timer = setTimeout(stop, 30000)
  abort.signal.addEventListener('abort', cancel, { once: true })
  try {
    for await (const chunk of process.stdin) {
      bytes += chunk.length
      if (bytes > 65536) throw Error()
      input.push(chunk)
    }
    return Buffer.concat(input).toString('utf8')
  } finally {
    clearTimeout(timer)
    abort.signal.removeEventListener('abort', cancel)
  }
}
try {
  const args = process.argv.slice(2)
  const input = args.includes('--mode=compare') ? await evidence() : ''
  const output = await routeCommand(args, process.env, input, abort.signal)
  console.log(JSON.stringify(output, null, 2))
  if ((output.mode === 'live' && !output.passed) ||
      (output.mode === 'compare' && !output.recommended)) process.exitCode = 1
  if (abort.signal.aborted) process.exitCode = 130
} catch {
  console.error('未完成评测路由。请检查模型、授权和同集数据。已发送的请求须先核账，不能自动重试。')
  process.exitCode = abort.signal.aborted ? 130 : 2
} finally {
  process.removeListener('SIGINT', stop)
  process.removeListener('SIGTERM', stop)
}
