import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { compare, filename, manifestLimit, release, type Channel, type Release } from './manifest.ts'

type Phase = 'unavailable' | 'idle' | 'checking' | 'downloading' | 'current' | 'ready' | 'error' | 'installing'
export interface Staged {
  path: string
  recheck?(): void
  discard(): void
}
export type Prepare = (config: Channel, item: Release, path: string) => Staged

function read(path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info) return
  if (!info.isFile() || info.nlink !== 1 || info.size > manifestLimit) throw Error()
  return readFileSync(path)
}

function write(path: string, data: Buffer | string) {
  const part = path + '.' + randomUUID()
  writeFileSync(part, data, { flag: 'wx', mode: 0o600, flush: true })
  try { renameSync(part, path) }
  finally { rmSync(part, { force: true }) }
}

async function receive(request: typeof fetch, url: string, maximum: number, signal: AbortSignal,
  consume: (chunk: Uint8Array) => Promise<void>) {
  const response = await request(url, {
    redirect: 'error', credentials: 'omit', cache: 'no-store', signal, headers: { 'accept-encoding': 'identity' },
  })
  if (response.status !== 200 || !response.body || response.redirected ||
      (response.url && response.url !== url) || Number(response.headers.get('content-length')) > maximum) {
    await response.body?.cancel()
    throw Error()
  }
  const reader = response.body.getReader()
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return total
      signal.throwIfAborted()
      total += value.byteLength
      if (total > maximum) throw Error()
      await consume(value)
    }
  } finally { await reader.cancel().catch(() => {}) }
}

async function digest(path: string, item: Release) {
  const info = lstatSync(path)
  if (!info.isFile() || info.nlink !== 1 || info.size !== item.size) throw Error()
  const file = await open(path, 'r')
  try {
    const hash = createHash('sha256')
    for await (const bytes of file.createReadStream({ end: item.size })) hash.update(bytes)
    if (hash.digest('hex') !== item.sha256) throw Error()
  } finally { await file.close() }
}

export class DesktopUpdates {
  private phase: Phase = 'unavailable'
  private automatic = false
  private latest?: Release
  private request?: AbortController
  private timer?: NodeJS.Timeout
  private checked?: number
  private received = 0
  private result?: 'installed' | 'incomplete'
  private readonly folder: string
  private readonly enabled: string
  private readonly pending: string
  private readonly manifest: string
  private readonly artifact: string

  constructor(root: string, private readonly config: Channel | undefined, private readonly prepare: Prepare,
    private readonly requestFile: typeof fetch = fetch) {
    this.folder = join(root, 'desktop-updates')
    this.enabled = join(this.folder, 'automatic')
    this.pending = join(this.folder, 'pending')
    this.manifest = join(this.folder, 'latest.json')
    this.artifact = join(this.folder, config?.target === 'win32-x64' ? 'Setup.exe' : 'Office.zip')
    if (!config) return
    try {
      mkdirSync(this.folder, { recursive: true, mode: 0o700 })
      if (!lstatSync(this.folder).isDirectory()) return
      for (const name of readdirSync(this.folder)) {
        if (/^[a-f0-9-]{36}\.part$/.test(name)) rmSync(join(this.folder, name), { force: true })
      }
      const last = read(this.pending)
      if (last) {
        this.result = last.toString() === config.version + '/' + config.build ? 'installed' : 'incomplete'
        rmSync(this.pending)
      }
      this.automatic = read(this.enabled)?.toString() === 'yes'
      this.phase = 'idle'
      const cached = read(this.manifest)
      if (cached) {
        try {
          const item = release(cached, config, Date.now())
          if (compare(item, config) > 0 && lstatSync(this.artifact).isFile()) {
            this.latest = item
            this.phase = 'ready'
          } else rmSync(this.artifact, { force: true })
        } catch { this.phase = 'idle' }
      }
    } catch { this.phase = 'unavailable' }
  }

  start() {
    if (!this.automatic || this.phase === 'unavailable' || this.timer) return
    void this.check()
    this.timer = setInterval(() => void this.check(), 12 * 3600000).unref()
  }

  status() {
    return { phase: this.phase, automatic: this.automatic, checked: this.checked, result: this.result,
      build: this.config?.build, version: this.latest?.version, nextBuild: this.latest?.build,
      size: this.latest?.size, received: this.received }
  }

  command(action: unknown) {
    if (action === 'status') return this.status()
    if (this.phase === 'unavailable' || this.phase === 'installing') throw Error()
    if (action === 'enable') {
      write(this.enabled, 'yes')
      this.automatic = true
      this.start()
    } else if (action === 'disable') {
      rmSync(this.enabled, { force: true })
      this.automatic = false
      clearInterval(this.timer)
      this.timer = undefined
      this.request?.abort()
    } else if (action === 'check') void this.check()
    else if (action === 'cancel') this.request?.abort()
    else throw Error()
    return this.status()
  }

  async check() {
    const config = this.config
    if (!config || this.request || this.phase === 'unavailable' || this.phase === 'installing') return
    const controller = this.request = new AbortController()
    this.phase = 'checking'
    this.received = 0
    const part = join(this.folder, randomUUID() + '.part')
    const timeout = setTimeout(() => controller.abort('timeout'), 120000).unref()
    try {
      const chunks: Buffer[] = []
      await receive(this.requestFile, config.base + config.target + '.json', manifestLimit,
        controller.signal, async chunk => { chunks.push(Buffer.from(chunk)) })
      const signed = Buffer.concat(chunks)
      const item = release(signed, config, Date.now())
      controller.signal.throwIfAborted()
      this.checked = Date.now()
      if (this.latest && (compare(item, this.latest) < 0 ||
          (!compare(item, this.latest) && this.latest.sha256 !== item.sha256))) throw Error()
      if (compare(item, config) < 0) throw Error()
      if (!compare(item, config)) {
        this.phase = 'current'
        return
      }
      this.latest = item
      if (lstatSync(this.artifact, { throwIfNoEntry: false })?.isFile()) {
        try {
          await digest(this.artifact, item)
          controller.signal.throwIfAborted()
          write(this.manifest, signed)
          this.phase = 'ready'
          return
        } catch { controller.signal.throwIfAborted() }
      }
      this.phase = 'downloading'
      const file = await open(part, 'wx', 0o600)
      try {
        await receive(this.requestFile, config.base + filename(config.target, item), item.size,
          controller.signal, async chunk => {
            await file.writeFile(chunk)
            this.received += chunk.byteLength
          })
        await file.sync()
      } finally { await file.close() }
      await digest(part, item)
      controller.signal.throwIfAborted()
      if (item.expires <= Date.now()) throw Error()
      renameSync(part, this.artifact)
      write(this.manifest, signed)
      this.phase = 'ready'
    } catch {
      this.phase = controller.signal.aborted && controller.signal.reason !== 'timeout' ? 'idle' : 'error'
    } finally {
      clearTimeout(timeout)
      this.request = undefined
      try { rmSync(part, { force: true }) } catch { this.phase = 'error' }
    }
  }

  async install(backup: () => Promise<void>) {
    if (!this.config || this.phase !== 'ready' || !this.latest) throw Error()
    this.phase = 'installing'
    let staged: Staged | undefined
    try {
      const signed = read(this.manifest)
      if (!signed) throw Error()
      const item = release(signed, this.config, Date.now())
      if (compare(item, this.config) <= 0 || compare(item, this.latest) || item.sha256 !== this.latest.sha256)
        throw Error()
      await digest(this.artifact, item)
      staged = this.prepare(this.config, item, this.artifact)
      await backup()
      staged.recheck?.()
      if (item.expires <= Date.now()) throw Error()
      write(this.pending, item.version + '/' + item.build)
      return { handoff: staged.path, sha256: item.sha256 }
    } catch (error) {
      this.phase = 'error'
      staged?.discard()
      throw error
    }
  }
}
