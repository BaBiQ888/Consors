import { object } from '../domain/cloud.ts'
import { check, project, report, type InspectionRepository } from '../domain/inspection.ts'

export class InspectionService {
  private readonly timer: NodeJS.Timeout
  private readonly store: InspectionRepository
  private readonly clock: () => number
  private readonly requestCloud: (data: unknown) => Promise<unknown>

  constructor(
    store: InspectionRepository,
    clock: () => number,
    request: (data: unknown) => Promise<unknown>,
  ) {
    this.store = store
    this.clock = clock
    this.requestCloud = request
    this.tick()
    this.timer = setInterval(() => {
      try {
        this.tick()
      } catch {
        console.error('云端巡检暂未完成，请检查存储服务。')
      }
    }, 1500)
    this.timer.unref()
  }

  private tick() {
    const now = this.clock()
    for (const row of this.store.ready(now))
      this.store.complete(row.id, row.version, now, report(row.payload))
  }

  async request(data: unknown) {
    if (!object(data) || data.action !== 'inspection') {
      const result = await this.requestCloud(data)
      if (object(data) && data.action === 'push' && object(result) && object(result.item)) {
        const { id, version } = result.item
        if (typeof id === 'string' && typeof version === 'number' && version > 1)
          this.store.discardOlder(id, version)
      }
      return result
    }
    const { op, session, id, version, delay = 0 } = data
    check(
      typeof op === 'string' &&
        ['queue', 'cancel', 'status'].includes(op) &&
        typeof delay === 'number' &&
        [0, 60, 3600].includes(delay),
      '请检查巡检时间和操作。',
    )
    // Always reauthorize against the currently accessible cloud snapshot.
    const snapshot = await this.requestCloud({ action: 'pull', session, id })
    check(
      typeof id === 'string' &&
        typeof version === 'number' &&
        object(snapshot) &&
        object(snapshot.item) &&
        snapshot.item.version === version &&
        typeof snapshot.raw === 'string',
      '快照已更新，请刷新后选择当前版本。',
      409,
    )
    if (op === 'queue')
      this.store.queue(id, version, this.clock() + 1000 * delay, project(snapshot.raw))
    if (op === 'cancel') this.store.cancel(id, version)
    this.tick()
    const job = this.store.read(id)
    return { job: job?.version === version ? job : null }
  }

  stop() {
    clearInterval(this.timer)
  }
}
