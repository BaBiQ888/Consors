import { firstSave, storeKey } from '../../shared/domain/office/model'
import { readWorkspace } from '../../frontend/modules/platform/application/storage'
import type { DesktopClient, DesktopWorkspace, RecoverySet, UpdateAction } from '../../frontend/infrastructure/transport/desktop'
import { action, client, OfficeActive, update, workspace } from './client'

const clientKey = 'consors:duty:v1'
const pairKey = 'consors:desktop:pair:v1'
const pendingKey = 'consors:desktop:pending:v1'
const recoveryKey = 'consors:desktop:result:v1'
const mismatch = '页面与本机工作区不一致，已暂停写入。请核对公司后恢复。'
type Binding = { client: string; id: string; revision: string }
type Status = { sets: RecoverySet[] } & (
  | { state: 'new' | 'legacy' }
  | { state: 'damaged'; id: string }
  | ({ state: 'ready'; name: string; count: number } & Binding)
)
type Part = { offset: number; data: string; done: boolean }
export const status = () => workspace<Status>({ op: 'status' })

function write(key: string, value: string) {
  localStorage.setItem(key, value)
  if (localStorage.getItem(key) !== value) throw Error('页面存储回读失败。')
}

function install(binding: Binding, raw: string) {
  readWorkspace(raw)
  localStorage.removeItem(pendingKey)
  write(storeKey, raw)
  write(clientKey, binding.client)
  write(pairKey, binding.id)
}

async function recover(current: Status) {
  if (current.state !== 'ready') throw Error(mismatch)
  const parts: Uint8Array[] = []
  let offset = 0
  for (;;) {
    const part = await workspace<Part>({ op: 'page', revision: current.revision, offset })
    const bytes = Uint8Array.from(atob(part.data), c => c.charCodeAt(0))
    if (part.offset !== offset || !bytes.length || bytes.length > 65536) throw Error(mismatch)
    offset += bytes.length
    if (offset > 12 * 1024 * 1024) throw Error(mismatch)
    parts.push(bytes)
    if (part.done) break
  }
  const bytes = new Uint8Array(offset)
  let start = 0
  for (const part of parts) {
    bytes.set(part, start)
    start += part.byteLength
  }
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  install(current, raw)
  sessionStorage.removeItem('consors:entry:pending:v1')
}

export async function repair(current: Status, slot?: string) {
  if (current.state !== 'ready' && current.state !== 'damaged') throw Error(mismatch)
  if (slot) await workspace({ op: 'restore', id: current.id, slot })
  await recover(await status())
  sessionStorage.setItem(recoveryKey, '已恢复本机工作区。请先在「工作」核对工单和费用。')
  location.reload()
}

export function reportResult() {
  const message = sessionStorage.getItem(recoveryKey)
  if (message) sessionStorage.removeItem(recoveryKey)
  return message
}

// Web Storage is the synchronous write-ahead copy. A business command must
// wait for its durable native revision, including the IDs being acknowledged.
export class Archive implements DesktopWorkspace {
  private pending?: Promise<void>
  private next?: string
  private error?: Error
  private paused = false
  constructor(private binding: Binding, private raw: string, private fail: (message: string) => void) {}

  inspect() {
    if (this.error) throw this.error
    if (this.paused || localStorage.getItem(pairKey) !== this.binding.id ||
      localStorage.getItem(clientKey) !== this.binding.client ||
      localStorage.getItem(storeKey) !== this.raw) throw Error(mismatch)
  }

  identity() {
    this.inspect()
    return this.binding.client
  }

  saved(raw: string) {
    this.raw = raw
    this.inspect()
    this.next = raw
    if (this.pending) return
    this.pending = Promise.resolve().then(() => this.drain())
  }

  private async drain() {
    try {
      while (this.next) {
        const raw = this.next
        this.next = undefined
        write(pendingKey, this.binding.revision)
        const { revision } = await workspace<{ revision: string }>({ op: 'commit', ...this.binding, raw })
        this.binding.revision = revision
        if (!this.next) localStorage.removeItem(pendingKey)
      }
    } catch (error) {
      this.error = error instanceof Error ? error : Error('本机存档写入未确认。')
      this.fail(this.error.message)
    } finally { this.pending = undefined }
  }

  async flush() {
    while (this.pending) await this.pending
    this.inspect()
  }

  async updates(action: UpdateAction) {
    if (action !== 'install') return update(action)
    await this.flush()
    this.paused = true
    try {
      const { id, revision, client } = this.binding
      return await update(action, { id, revision, client })
    } catch (error) {
      if (error instanceof OfficeActive) this.paused = false
      else this.fail(error instanceof Error ? error.message : '升级状态未知，请重新打开工作区核对。')
      throw error
    }
  }

  async list() {
    return (await status()).sets
  }

  async maintain(op: 'backup' | 'restore' | 'remove', slot?: string) {
    await this.flush()
    if (op === 'remove') {
      await workspace({ op, slot, id: this.binding.id })
      return
    }
    if (op === 'restore' && !slot) throw Error('请选择一份备份。')
    this.paused = true
    try {
      if (op === 'restore' && slot) return await repair(await status(), slot)
      await workspace({ op: 'backup', ...this.binding })
      sessionStorage.setItem(recoveryKey, '已创建并校验本机工作区备份。')
      location.reload()
    } catch (error) {
      if (error instanceof OfficeActive) this.paused = false
      else this.fail(error instanceof Error ? error.message : '操作未确认，请重新打开工作区核对。')
      throw error
    }
  }
}

export async function connect(current: Status, fail: (message: string) => void): Promise<DesktopClient> {
  const id = localStorage.getItem(pairKey)
  let raw = localStorage.getItem(storeKey)
  let identity = localStorage.getItem(clientKey)
  if (current.state === 'new' && !raw && !identity && !id) {
    raw = JSON.stringify(firstSave())
    identity = Array.from(crypto.getRandomValues(new Uint8Array(24)), v => v.toString(16).padStart(2, '0')).join('')
  } else if (current.state === 'new' || current.state === 'damaged' || !identity || !raw ||
    (current.state === 'legacy' ? !!id : current.state !== 'ready' ||
      current.id !== id || current.client !== identity)) {
    throw Error(mismatch)
  }
  readWorkspace(raw)
  const binding = await workspace<Binding>({ op: 'link', source: current.state, id, client: identity,
    raw, pending: localStorage.getItem(pendingKey) })
  install(binding, raw)
  const archive = new Archive(binding, raw, fail)
  return {
    platform: await action('windows') ? 'windows' : 'mac',
    workspace: archive,
    updates: action => archive.updates(action),
    identity: () => archive.identity(),
    hide: client.hide,
    alerts: client.alerts,
    saveMarkdown: client.saveMarkdown,
    async resolve(company, token) {
      await archive.flush()
      return client.resolve(company, token)
    },
    async request(path, body, revision, signal) {
      await archive.flush()
      return client.request(path, body, revision, signal)
    },
  }
}
