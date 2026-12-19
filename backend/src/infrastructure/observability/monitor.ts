import { createHmac, randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'

export interface WorkIdentity {
  source: 'duty' | 'harness'
  space: string
  owner: string
  id: string
}

export interface TurnMeasurement extends WorkIdentity {
  elapsedMs: number
  waitMs: number
  failed: boolean
}

interface Observation {
  at: number
  source: WorkIdentity['source']
  work: string
  elapsedMs: number
  waitMs: number
  failed: boolean
}

const gauges = ['active', 'waiting', 'connections', 'busy', 'timers', 'diskBytes'] as const
type Gauge = typeof gauges[number]
export type RuntimeGauges = Partial<Record<Gauge, number | null>>
type Metric = Gauge | 'heapBytes' | 'rssBytes' | 'cpuPercent' | 'elapsedMs' | 'waitMs' | 'errorRate'
type Thresholds = Partial<Record<Metric, number>>
interface Alert {
  metric: Metric
  state: 'raised' | 'recovered'
  value: number
  threshold: number
  at: number
}

const metrics: readonly Metric[] = [
  ...gauges, 'heapBytes', 'rssBytes', 'cpuPercent', 'elapsedMs', 'waitMs', 'errorRate',
]
const defaults: Thresholds = {
  elapsedMs: 60_000, waitMs: 15_000, errorRate: 0.25, waiting: 192,
  heapBytes: 512 * 1024 * 1024, rssBytes: 1024 * 1024 * 1024, timers: 512,
}

function count(value: number | undefined | null) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function percentiles(values: number[]) {
  values.sort((a, b) => a - b)
  const at = (p: number) => values[Math.ceil(values.length * p / 100) - 1] ?? null
  return { p50: at(50), p95: at(95), p99: at(99) }
}

function summarize(events: Observation[]) {
  const failures = events.reduce((sum, event) => sum + Number(event.failed), 0)
  return {
    count: events.length,
    failures,
    errorRate: events.length ? failures / events.length : null,
    elapsedMs: percentiles(events.map((event) => event.elapsedMs)),
    waitMs: percentiles(events.map((event) => event.waitMs)),
    recent: events.slice(-16).map((event) => ({ ...event })),
  }
}

const token = (value: unknown) => typeof value === 'string' && value.length > 0 &&
  value.length <= 256 && !value.includes('\0')
const duration = (value: number) => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER

// Observations never carry the job, prompt, exception or caller-owned objects.
// A new monitor cannot correlate identifiers from another worker or restart.
export class RuntimeMonitor {
  readonly #secret = randomBytes(32)
  readonly #window: number
  readonly #turns: Observation[] = []
  readonly #thresholds: Thresholds
  readonly #open = new Set<Metric>()
  readonly #alerts: Alert[] = []
  #total = 0
  #errors = 0
  #cpu = process.cpuUsage()
  #clock = performance.now()
  #at = Date.now()
  #resources: Record<Gauge | 'heapBytes' | 'rssBytes' | 'cpuPercent', number | null> = {
    active: null, waiting: null, connections: null, busy: null, timers: null,
    diskBytes: null, heapBytes: null, rssBytes: null, cpuPercent: null,
  }

  constructor({ window = 256, thresholds = {} }: { window?: number; thresholds?: Thresholds } = {}) {
    if (!Number.isInteger(window) || window < 1 || window > 4096) throw Error('监测窗口超出范围。')
    if (!thresholds || typeof thresholds !== 'object' || Array.isArray(thresholds) ||
      Object.keys(thresholds).some((key) => !metrics.some((metric) => metric === key)))
      throw Error('未知监测指标。')
    this.#window = window
    this.#thresholds = { ...defaults, ...thresholds }
    for (const key of metrics) {
      const value = this.#thresholds[key]
      if (Object.hasOwn(this.#thresholds, key) && (typeof value !== 'number' ||
        !Number.isFinite(value) || value <= 0 || value > (key === 'errorRate' ? 1 : Number.MAX_SAFE_INTEGER)))
        throw Error('告警阈值超出范围。')
    }
  }

  readonly correlate = ({ source, space, owner, id }: WorkIdentity) => {
    if ((source !== 'duty' && source !== 'harness') || !token(space) || !token(owner) || !token(id))
      throw Error('工单定位信息无效。')
    return createHmac('sha256', this.#secret)
      .update(JSON.stringify([source, space, owner, id])).digest('hex').slice(0, 32)
  }

  // O(1) hot path. Compute the two distributions only when a sample is requested.
  readonly record = (turn: TurnMeasurement) => {
    if (!turn || !duration(turn.elapsedMs) || !duration(turn.waitMs) || typeof turn.failed !== 'boolean')
      return
    let work: string
    try {
      work = this.correlate(turn)
    } catch {
      return
    }
    const { source, elapsedMs, waitMs, failed } = turn
    this.#turns[this.#total % this.#window] = { work, at: Date.now(), source, elapsedMs, waitMs, failed }
    this.#total++
    if (failed) this.#errors++
    return work
  }

  #summary(work?: string) {
    const start = this.#total % this.#window
    const events = this.#turns.slice(start).concat(this.#turns.slice(0, start))
    return summarize(work === undefined ? events : events.filter((e) => e.work === work))
  }

  #report(summary: ReturnType<typeof summarize>, scoped: boolean) {
    return {
      at: this.#at,
      total: scoped ? summary.count : this.#total,
      errors: scoped ? summary.failures : this.#errors,
      ...summary,
      resources: { ...this.#resources },
      alerts: this.#alerts.map((alert) => ({ ...alert })),
      open: [...this.#open],
    }
  }

  readonly snapshot = (work?: string) => this.#report(this.#summary(work), work !== undefined)

  // Read process counters only on demand. The bootstrap owns scheduling,
  // directory selection, pool health, cancellation and delivery of reports.
  readonly sample = (input: RuntimeGauges = {}) => {
    const memory = process.memoryUsage()
    const cpu = process.cpuUsage()
    const now = performance.now()
    const interval = now - this.#clock
    const micros = (cpu.user - this.#cpu.user) + (cpu.system - this.#cpu.system)
    this.#clock = now
    this.#cpu = cpu
    this.#at = Date.now()
    this.#resources = {
      heapBytes: count(memory.heapUsed),
      rssBytes: count(memory.rss),
      cpuPercent: interval >= 1 && micros >= 0 ? Math.round(micros * 10 / interval) / 100 : null,
      timers: input.timers === undefined ?
        process.getActiveResourcesInfo().reduce((n, name) => n + Number(name === 'Timeout'), 0) :
        count(input.timers),
      active: count(input.active), waiting: count(input.waiting), connections: count(input.connections),
      busy: count(input.busy), diskBytes: count(input.diskBytes),
    }

    const summary = this.#summary()
    const values = {
      ...this.#resources, elapsedMs: summary.elapsedMs.p95, waitMs: summary.waitMs.p95,
      errorRate: summary.errorRate,
    }
    for (const metric of metrics) {
      const threshold = this.#thresholds[metric]
      const value = values[metric]
      if (threshold === undefined || value === null) continue
      const raised = this.#open.has(metric)
      if (raised ? value >= threshold * 0.8 : value < threshold) continue
      if (raised) this.#open.delete(metric)
      else this.#open.add(metric)
      if (this.#alerts.length === 32) this.#alerts.shift()
      this.#alerts.push({ metric, threshold, value, at: this.#at, state: raised ? 'recovered' : 'raised' })
    }
    return this.#report(summary, false)
  }
}
