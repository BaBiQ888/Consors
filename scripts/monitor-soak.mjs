import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick, setTimeout as pause } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { RuntimeMonitor } from '../backend/dist/infrastructure/observability/monitor.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { isEntry } from './is-entry.mjs'

const weekMs = 7 * 24 * 60 * 60 * 1000
const maxBatches = weekMs / 60000
const workers = ['east', 'west'].flatMap((company) =>
  ['writer', 'editor'].map((owner) => ({ space: spaceOf(JSON.stringify(['sample', company])), owner })),
)

function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      seconds: { type: 'string', default: '2' },
      'interval-ms': { type: 'string', default: '250' },
      inject: { type: 'boolean', default: false },
    },
  })
  function integer(name, min, max) {
    const n = Number(values[name])
    if (!/^\d+$/.test(values[name]) || n < min || n > max)
      throw Error('--' + name + ' 超出允许范围。')
    return n
  }
  const durationMs = integer('seconds', 1, weekMs / 1000) * 1000
  const intervalMs = integer('interval-ms', 50, 60000)
  const periods = Math.ceil(durationMs / intervalMs)
  if (periods > maxBatches) throw Error('采样批次超过 10080，请增大 --interval-ms。')
  return { durationMs, intervalMs, periods, inject: values.inject }
}

function diskBytes(path) {
  const total = ['', '-wal', '-shm', '-journal'].reduce(
    (sum, suffix) => sum + (statSync(path + suffix, { throwIfNoEntry: false })?.size ?? 0),
    0,
  )
  if (total > 32 * 1024 * 1024) throw Error('临时数据库已达到观测上限。')
  return total
}

// Only four synthetic identities survive a batch. No observation, task body
// or completed promise is retained for the duration of the experiment.
async function batch(kernel, sessions, identities, period, inject, sample) {
  const running = new Set()
  const tasks = inject ? [...workers, ...workers] : workers
  const jobs = tasks.map(({ space, owner }, index) =>
    kernel.turn({ space, owner, source: 'duty', kind: 'reply', id: 'probe-' + period + '-' + index },
      async (session) => {
        const key = space + '/' + owner
        if (running.has(key) || (identities.has(key) && identities.get(key) !== session.id))
          throw Error('员工并发或会话身份异常。')
        running.add(key)
        identities.set(key, session.id)
        await tick()
        running.delete(key)
      }),
  )
  // Capture the live queue before the first setImmediate. Hold no execution
  // slot while waiting for a slow output stream.
  let pressure, results
  try {
    if (inject) pressure = sample('backlog')
  } finally {
    results = await Promise.allSettled(jobs)
  }
  const { active, waiting } = sessions.stats()
  if (active || waiting || results.some((job) => job.status === 'rejected'))
    throw Error('会话未正常排空。')
  if (new Set(identities.values()).size !== workers.length)
    throw Error('员工会话未按公司和员工隔离。')
  const drained = sample('drained')
  if (inject && (!pressure.open.includes('waiting') || drained.open.includes('waiting') ||
    !drained.alerts.some((e) => e.metric === 'waiting' && e.state === 'recovered')))
    throw Error('排队告警未按预期触发并恢复。')
  return pressure ? [pressure, drained] : [drained]
}

export async function monitorSoak(args = [], { signal, emit = () => {} } = {}) {
  const limit = options(args)
  const monitor = new RuntimeMonitor({ window: 256, thresholds: { waiting: 3 } })
  const root = mkdtempSync(join(tmpdir(), 'consors-monitor-'))
  const path = join(root, 'sessions.sqlite')
  const identities = new Map()
  let store, sessions, started, wall, elapsed, final, batches = 0, gap = false, sampleGap = false
  try {
    store = openEmployeeRepository(path)
    sessions = createSessions(store.sessionStore, { maxActive: 2 })
    const kernel = createKernel(sessions, (event) => monitor.record(event))
    started = performance.now()
    wall = Date.now()
    const offset = () => performance.now() - started
    const sample = (phase) => {
      const snapshot = monitor.sample({
        ...sessions.stats(),
        connections: 1,
        diskBytes: diskBytes(path),
      })
      const { at, total, errors, count, elapsedMs, waitMs, resources, open, alerts } = snapshot
      return {
        type: 'sample', phase, offsetMs: Math.floor(offset()), at, total, errors, count,
        elapsedMs, waitMs, resources, open, alerts,
      }
    }
    const until = async (deadline) => {
      while (!signal?.aborted && offset() < deadline) {
        try {
          await pause(Math.ceil(deadline - offset()), undefined, { signal })
        } catch (error) {
          if (!signal?.aborted || error.name !== 'AbortError') throw error
        }
      }
      // A host suspend can stop the monotonic clock on some platforms.
      if (Math.abs(Date.now() - wall - offset()) > limit.intervalMs) gap = true
    }
    for (let i = 0; i < limit.periods && !signal?.aborted; i++) {
      await until(i * limit.intervalMs)
      if (signal?.aborted || offset() >= limit.durationMs) break
      // Never rush through missed periods after a stall.
      i = Math.max(i, Math.floor(offset() / limit.intervalMs))
      const rows = await batch(kernel, sessions, identities, i, limit.inject && !batches, sample)
      // Count alone cannot detect a late final batch or a delayed end sample.
      const deadline = Math.min((i + 1) * limit.intervalMs, limit.durationMs)
      if (i !== batches || rows.at(-1).offsetMs >= deadline) sampleGap = true
      batches++
      for (const row of rows) await emit(row)
    }
    await until(limit.durationMs)
    elapsed = Math.floor(offset())
    final = sample('end')
    if (final.offsetMs >= limit.durationMs + limit.intervalMs) sampleGap = true
    const expected = workers.length * (batches + Number(limit.inject && batches > 0))
    if (final.total !== expected || final.errors) throw Error('监测轮次不完整。')
    await emit(final)
  } finally {
    try {
      sessions?.close()
    } finally {
      try {
        store?.close()
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  }
  const complete = !signal?.aborted && !gap && !sampleGap && batches === limit.periods && elapsed >= limit.durationMs
  return {
    type: 'summary', node: process.version, storage: 'sqlite', ...limit,
    stoppedBy: signal?.aborted ? 'signal' : 'deadline',
    complete, sevenDays: complete && limit.durationMs === weekMs,
    clockGap: gap, sampleGap, elapsed, batches, employees: identities.size,
    turns: final.total, errors: final.errors, injectionRecovered: limit.inject && batches > 0,
    ...sessions.stats(),
  }
}

if (isEntry(import.meta.url)) {
  const controller = new AbortController()
  function stop(name) {
    process.exitCode = name === 'SIGINT' ? 130 : 143
    controller.abort()
  }
  const outputError = () => {
    process.exitCode = 1
    controller.abort()
  }
  process.stdout.on('error', outputError)
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  try {
    async function emit(row) {
      const line = JSON.stringify(row) + '\n'
      if (Buffer.byteLength(line) > 16384) throw Error('采样行超限。')
      if (process.stdout.destroyed) throw Error('输出已关闭。')
      // Await even small writes. No queued backlog, and an output failure
      // cannot be mistaken for a complete observation.
      let timer
      try {
        await new Promise((resolve, reject) => {
          timer = setTimeout(() => reject(Error('输出超时。')), 10000)
          process.stdout.write(line, (error) => error ? reject(error) : resolve())
        })
      } finally {
        clearTimeout(timer)
      }
    }
    const result = await monitorSoak(process.argv.slice(2), { signal: controller.signal, emit })
    await emit(result)
    if (!result.complete && !process.exitCode) process.exitCode = 1
  } catch {
    console.error('隔离观测中止，请核对参数、临时存储空间、输出和运行状态。')
    process.exitCode ||= 1
  } finally {
    process.stdout.off('error', outputError)
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}
