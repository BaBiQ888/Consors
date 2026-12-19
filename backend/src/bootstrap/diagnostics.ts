import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { RuntimeMonitor, type TurnMeasurement } from '../infrastructure/observability/monitor.ts'
import { sessionLimits, type SessionService } from '../modules/employees/application/sessions.ts'
import type { Environment } from '../infrastructure/storage/config.ts'

function integer(env: Environment, name: string) {
  const raw = env[name]
  if (raw === undefined) return
  if (!/^[1-9][0-9]{0,6}$/.test(raw)) throw Error(name + ' 必须是正整数。')
  return Number(raw)
}

export const queueLimits = (env: Environment) => sessionLimits({
  maxActive: integer(env, 'CONSORS_QUEUE_ACTIVE'),
  maxWaiting: integer(env, 'CONSORS_QUEUE_WAITING'),
  perOwner: integer(env, 'CONSORS_QUEUE_OWNER'),
  perSpace: integer(env, 'CONSORS_QUEUE_SPACE'),
  waitMs: integer(env, 'CONSORS_QUEUE_WAIT_MS'),
})

export function monitorPeriod(env: Environment) {
  const ms = integer(env, 'CONSORS_MONITOR_MS')
  if (ms !== undefined && (ms < 1000 || ms > 300000))
    throw Error('CONSORS_MONITOR_MS 须为 1000 至 300000 毫秒。')
  return ms
}

// Drop rather than retain unbounded samples behind a slow log reader.
export function emitDiagnostic(event: object) {
  if (!process.stderr.destroyed && !process.stderr.writableNeedDrain)
    process.stderr.write(JSON.stringify(event) + '\n')
}

async function officeBytes(dir: string) {
  let bytes = 0
  for (const file of ['duty.sqlite', 'harness.sqlite']) {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try {
        bytes += (await stat(join(dir, file + suffix))).size
      } catch (error) {
        if (!suffix || !(error instanceof Error && 'code' in error && error.code === 'ENOENT'))
          return null
      }
    }
  }
  return bytes
}

// Own one sampler per office. No raw input, result, path or error is a log field.
export function observeOffice(
  ms: number, sessions: Pick<SessionService, 'diagnostics'>, dir?: string,
  write = emitDiagnostic,
) {
  const monitor = new RuntimeMonitor()
  let closed = false
  let pending = false
  function send(event: object) {
    if (!closed) {
      try { write(event) } catch { /* Monitoring is best effort. */ }
    }
  }
  async function sample() {
    if (pending || closed) return
    pending = true
    try {
      const diskBytes = dir ? await officeBytes(dir) : null
      if (closed) return
      const { active, waiting, blocked, expired, cancelled, spaces } = sessions.diagnostics()
      const report = monitor.sample({ active, waiting, diskBytes, connections: dir ? 2 : null })
      send({ type: 'office.sample', ...report, queue: { blocked, expired, cancelled, spaces } })
    } catch {
      send({ type: 'office.sampleUnavailable' })
    } finally {
      pending = false
    }
  }
  const clock = setInterval(() => { void sample() }, ms)
  clock.unref()
  return {
    sample,
    correlate: monitor.correlate,
    record(turn: TurnMeasurement) {
      if (closed) return
      const work = monitor.record(turn)
      if (work) {
        const { source, elapsedMs, waitMs, failed } = turn
        send({ type: 'office.turn', at: Date.now(), work, source, elapsedMs, waitMs, failed })
      }
    },
    close() {
      closed = true
      clearInterval(clock)
    },
  }
}
