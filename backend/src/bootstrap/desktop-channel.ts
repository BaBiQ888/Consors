import { randomUUID } from 'node:crypto'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import type { GatewaySettings } from '../application/gateway-ports.ts'
import { publicSession } from '../http/page.ts'
import { pageLimit } from '../http/routes.ts'

const chunkSize = 64 * 1024
const invalid = () => Error('桌面服务请求无效或已过期，请重新打开工作台。')

interface Job {
  controller: AbortController
  timer: NodeJS.Timeout
  status?: number
  bytes?: Buffer
  offset: number
}

export class DesktopChannel {
  private readonly jobs = new Map<string, Job>()
  private revision = randomUUID()
  private credential: string

  constructor(
    private readonly settings: GatewaySettings,
    private readonly handle: (request: Request) => Promise<Response>,
    private readonly client?: string,
  ) {
    this.credential = settings.token
  }

  get pending() { return this.jobs.size }

  private cancel(id: string) {
    const job = this.jobs.get(id)
    if (!job) return
    this.jobs.delete(id)
    clearTimeout(job.timer)
    job.controller.abort()
  }

  close() {
    for (const id of this.jobs.keys()) this.cancel(id)
  }

  private take(id: string, job: Job, offset: unknown) {
    if (!job.bytes || job.offset !== offset) throw invalid()
    const data = job.bytes.subarray(job.offset, job.offset + chunkSize)
    job.offset += data.length
    const done = job.offset === job.bytes.length
    if (done) this.cancel(id)
    return { status: job.status, offset, data: data.toString('base64'), done }
  }

  async run(kind: string, id: string, input: unknown) {
    if (!record(input) || !/^[a-f0-9]{32}$/.test(id)) throw invalid()
    if (kind === 'session' && !Object.keys(input).length) {
      if (this.credential !== this.settings.token) {
        this.credential = this.settings.token
        this.revision = randomUUID()
      }
      // The page sees a configuration revision. The HTTP credential never leaves this process.
      return { ...publicSession(this.settings, true, true, true), token: this.revision }
    }
    if (kind === 'cancel' && !Object.keys(input).length) {
      this.cancel(id)
      return {}
    }
    const previous = this.jobs.get(id)
    if (kind === 'read' && previous && Object.keys(input).length === 1)
      return this.take(id, previous, input.offset)
    const { path, body, revision } = input
    if (kind !== 'open' || previous || Object.keys(input).length !== 3 ||
        typeof path !== 'string' || typeof body !== 'string' ||
        revision !== this.revision || this.credential !== this.settings.token) throw invalid()
    const limit = pageLimit(path)
    if (!limit || Buffer.byteLength(body) > limit) throw invalid()
    if (this.client) {
      const data: unknown = JSON.parse(body)
      if (!record(data) || ('client' in data && data.client !== this.client) ||
          (record(data.command) && 'client' in data.command && data.command.client !== this.client)) throw invalid()
    }
    if (this.jobs.size >= 16) throw Error('桌面服务正忙，请稍后再试。')
    const controller = new AbortController()
    const job: Job = {
      controller, offset: 0,
      timer: setTimeout(() => this.cancel(id), 180_000).unref(),
    }
    this.jobs.set(id, job)
    try {
      const origin = this.settings.origin
      const response = await this.handle(new Request(origin + path, {
        method: 'POST', body, signal: controller.signal,
        headers: { origin, host: new URL(origin).host, 'x-consors': this.credential, 'content-type': 'application/json' },
      }))
      // GatewayController currently materializes one JSON response. Only expose one
      // bounded chunk per pull, including for large workspace snapshots.
      job.status = response.status
      job.bytes = Buffer.from(await response.arrayBuffer())
      if (this.jobs.get(id) !== job) throw invalid()
      return this.take(id, job, 0)
    } catch (error) {
      if (this.jobs.get(id) === job) this.cancel(id)
      throw error
    }
  }
}
