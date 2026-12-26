import { isEntry } from './is-entry.mjs'
// Portable worker. Accept only a station origin; credentials stay out of argv.
// This process never evaluates the document, opens its paths, or follows links.
import { setTimeout as sleep } from 'node:timers/promises'
import { executeDispatch, dispatchLeaseMs } from '../backend/dist/modules/organization/application/workers.js'

export function workerEndpoint(origin) {
  let parsed
  try {
    parsed = new URL(origin)
  } catch {
    throw Error('请提供同步站地址。')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash ||
    (parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:'))
  ) {
    throw Error('请填写 HTTPS 同步站根地址，只有本机回环地址允许 HTTP。')
  }
  return new URL('/api/worker60', parsed.origin)
}

export async function serve60({
  origin,
  key,
  once = false,
  signal,
  transport = fetch,
  log = console.log,
}) {
  const url = workerEndpoint(origin)
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key))
    throw Error('请在环境变量 CONSORS_WORKER_KEY 中设置有效的节点密钥。')
  async function post(command) {
    const deadline = AbortSignal.timeout(6500)
    const response = await transport(url, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      body: JSON.stringify({ ...command, key }),
    })
    if (!response.ok) throw Object.assign(Error('站点拒绝请求。'), { status: response.status })
    return response.json()
  }
  async function processOne() {
    const { task } = await post({ op: 'claim' })
    if (task === null) {
      if (once) log('没有可领取的任务。')
      return false
    }
    const identity = { job: task.id, lease: task.lease }
    const beat = () => post({ op: 'heartbeat', ...identity })
    // Confirm the lease after delivery of the input. The pure text rules
    // deliberately have small bounds; extend again before publishing if needed.
    await beat()
    const started = Date.now()
    const text = executeDispatch(task)
    signal?.throwIfAborted()
    if (Date.now() - started > dispatchLeaseMs / 3) await beat()
    const answer = await post({ op: 'complete', ...identity, text })
    if (answer.ok !== true) throw Error('未确认交付。')
    log(answer.duplicate ? '站点确认此前已经交付。' : '已完成 1 个任务。')
    return true
  }
  while (!signal?.aborted) {
    let pause = 1200
    try {
      const busy = await processOne()
      if (once) return
      if (busy) pause = 100
    } catch (e) {
      if (signal?.aborted) return
      if (e.status === 403 || e.status === 401)
        throw Error('节点授权已失效，请向组织管理员核对节点。')
      const warning =
        e.status === 409
          ? '该租约或结果已被拒绝。'
          : '站点未确认本次请求，请检查网络、地址和站点状态。'
      if (once) throw Error(warning)
      log(warning + '稍后重新领取。')
      pause = 4000
    }
    try {
      await sleep(pause, undefined, { signal })
    } catch (e) {
      if (!signal?.aborted) throw e
    }
  }
}

if (isEntry(import.meta.url)) {
  const args = process.argv.slice(2)
  const ctrl = new AbortController()
  process.once('SIGINT', () => ctrl.abort())
  process.once('SIGTERM', () => ctrl.abort())
  const key = process.env.CONSORS_WORKER_KEY
  delete process.env.CONSORS_WORKER_KEY
  if (!args.length || args.length > 2 || (args.length === 2 && args[1] !== '--once')) {
    console.error('用法  node scripts/worker60.mjs 同步站根地址 [--once]')
    process.exitCode = 1
  } else {
    try {
      await serve60({ origin: args[0], key, once: args[1] === '--once', signal: ctrl.signal })
    } catch (e) {
      console.error(e.message)
      process.exitCode = 1
    }
  }
}
