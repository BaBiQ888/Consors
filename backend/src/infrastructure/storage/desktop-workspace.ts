import { randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { record } from '../../../../shared/contracts/agent-runtime.ts'
import {
  copySet, CorruptDatabase, directory, hash, inspectDatabases, inventory, pageLimit, read, requireState, stat, write,
} from './desktop-files.ts'

const uid = () => randomBytes(16).toString('hex')
const key = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)
const clientId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{48}$/.test(v)
const maximum = 12
const mismatch = '安装身份或存档版本已变化，已暂停写入。请核对本机工作区。'

interface Binding {
  format: 1
  id: string
  client: string
  slot: string
  build: string
  ready: boolean
}

function page(raw: unknown) {
  requireState(typeof raw === 'string' && Buffer.byteLength(raw) <= pageLimit, '公司存档超过 12 MiB。')
  const data: unknown = JSON.parse(raw)
  requireState(record(data) && Array.isArray(data.companies))
  const companies = data.companies.map((item: unknown) => {
    requireState(record(item) && typeof item.id === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(item.id) &&
      typeof item.name === 'string' && item.name.length <= 24 && Array.isArray(item.staff) && Array.isArray(item.tasks))
    return { id: item.id, name: item.name }
  })
  const active = companies.find(c => c.id === data.active)
  requireState(active && new Set(companies.map(c => c.id)).size === companies.length)
  const company: unknown = data.companies.find((c: unknown) => record(c) && c.id === active.id)
  requireState(record(company) && Array.isArray(company.tasks))
  const receipts = new Set<string>()
  if (record(company.duty) && Array.isArray(company.duty.pending))
    for (const ref of company.duty.pending) if (record(ref) && typeof ref.id === 'string') receipts.add(ref.id)
  for (const task of company.tasks)
    if (record(task) && (task.state === 'review' || task.state === 'failed') &&
        record(task.work) && typeof task.work.attempt === 'string')
      receipts.add(task.work.attempt)
  const focus = { company: active.id, receipts }
  return { raw, name: active.name, companies: companies.map(c => c.id), focus }
}

function readPage(root: string, binding: Binding) {
  const saved = read(join(root, 'page.json'), pageLimit * 2 + 2048)
  requireState(record(saved) && saved.format === 1 && saved.id === binding.id &&
    saved.client === binding.client && typeof saved.raw === 'string' && key(saved.revision) &&
    saved.sha === hash(saved.raw), mismatch)
  return { ...page(saved.raw), revision: saved.revision }
}

function savePage(root: string, binding: Binding, raw: string) {
  const revision = uid()
  write(join(root, 'page.json'), {
    format: 1, id: binding.id, client: binding.client, revision, raw, sha: hash(raw),
  })
  const saved = readPage(root, binding)
  requireState(saved.revision === revision && saved.raw === raw)
  return saved
}

function seal(root: string, slot: string, binding: Binding) {
  const saved = readPage(root, binding)
  const listing = inventory(root)
  const description = { slot, id: binding.id, build: binding.build, created: Date.now(),
    count: saved.companies.length, name: saved.name, size: listing.size }
  const manifest = { format: 1, ...description, files: listing.files }
  write(join(root, 'manifest.json'), { ...manifest, sha: hash(JSON.stringify(manifest)) })
}

function describe(root: string, slot: string, binding: Binding) {
  const file = read(join(root, 'manifest.json'), 2 * 1024 * 1024)
  requireState(record(file))
  const { sha, ...manifest } = file
  requireState(manifest.format === 1 && manifest.id === binding.id && manifest.slot === slot &&
    typeof manifest.build === 'string' && typeof manifest.created === 'number' &&
    typeof manifest.count === 'number' && typeof manifest.size === 'number' &&
    typeof manifest.name === 'string' && manifest.name.length <= 24 && Array.isArray(manifest.files) &&
    hash(JSON.stringify(manifest)) === sha)
  return { slot, name: manifest.name, size: manifest.size, count: manifest.count, build: manifest.build,
    created: manifest.created, fingerprint: hash(JSON.stringify(manifest.files)) }
}

// The current pointer is the only commit point. A staged directory can never
// be mistaken for the live office, including after a crash during restore.
export class DesktopWorkspace {
  private readonly pointer: string
  focus?: { company: string; receipts: ReadonlySet<string> }
  private transfer?: { revision: string; next: number; data: Buffer }
  constructor(private readonly root: string, private readonly build: string) {
    this.pointer = join(root, 'workspace.json')
  }

  private path(slot: string) {
    requireState(key(slot))
    return join(this.root, 'office-' + slot)
  }

  private binding(): Binding {
    const b = read(this.pointer)
    requireState(record(b) && b.format === 1 && key(b.slot) && key(b.id) && clientId(b.client) &&
      typeof b.build === 'string' && typeof b.ready === 'boolean', mismatch)
    return { format: 1, id: b.id, slot: b.slot, client: b.client, build: b.build, ready: b.ready }
  }

  private current(b: Binding) {
    const root = directory(this.path(b.slot))
    const dir = directory(join(root, '.consors'))
    if (b.ready) for (const file of ['harness.sqlite', 'duty.sqlite']) {
      const info = stat(join(dir, file))
      requireState(info?.isFile() && info.nlink === 1 && info.size > 0, '本机数据库缺失，请从完整备份恢复。')
    }
    return readPage(root, b)
  }

  private list(b: Binding) {
    const sets = []
    for (const entry of readdirSync(this.root)) {
      if (!entry.startsWith('office-')) continue
      const slot = entry.slice(7)
      if (!key(slot) || slot === b.slot) continue
      try {
        const { fingerprint: _, ...summary } = describe(directory(this.path(slot)), slot, b)
        sets.push(summary)
      } catch { /* Incomplete or damaged copies are preserved but never offered. */ }
    }
    return sets.sort((a, b) => b.created - a.created)
  }

  status() {
    if (!stat(this.pointer)) {
      requireState(!readdirSync(this.root).some(name => /^office-[a-f0-9]{32}$/.test(name)), mismatch)
      const dir = join(this.root, '.consors')
      const legacy = !!stat(dir) && readdirSync(directory(dir)).some(name => !name.startsWith('cloud.sqlite'))
      return { state: legacy ? 'legacy' : 'new', sets: [] }
    }
    const b = this.binding()
    const sets = this.list(b)
    try {
      const saved = this.current(b)
      return { state: 'ready', id: b.id, client: b.client, revision: saved.revision, name: saved.name,
        count: saved.companies.length, build: b.build, sets }
    } catch {
      return { state: 'damaged', id: b.id, sets }
    }
  }

  // Read back the native copy only after the user has selected recovery.
  chunk(revision: unknown, offset: unknown) {
    if (offset === 0) {
      const saved = this.current(this.binding())
      requireState(revision === saved.revision, mismatch)
      this.transfer = { revision, next: 0, data: Buffer.from(saved.raw) }
    }
    const source = this.transfer
    requireState(source && revision === source.revision && offset === source.next, mismatch)
    const part = source.data.subarray(source.next, source.next + 65536)
    source.next += part.length
    const done = source.next === source.data.length
    if (done) this.transfer = undefined
    return { data: part.toString('base64'), offset, done }
  }

  link(input: Record<string, unknown>) {
    const { client, id } = input
    const saved = page(input.raw)
    requireState(clientId(client), mismatch)
    if (!stat(this.pointer)) {
      const state = this.status().state
      requireState(id === null && (state === 'new' || state === 'legacy') && input.source === state, mismatch)
      const b: Binding = { format: 1, id: uid(), client, slot: uid(), ready: false, build: this.build }
      const root = this.path(b.slot)
      if (state === 'legacy') {
        const original = inventory(this.root, true)
        copySet(this.root, root, original)
        try { inspectDatabases(root, client, saved.companies, false) }
        catch (error) { rmSync(root, { recursive: true, force: true }); throw error }
      } else mkdirSync(join(root, '.consors'), { recursive: true, mode: 0o700 })
      try {
        savePage(root, b, saved.raw)
        write(this.pointer, b)
      } catch (error) {
        if (!stat(this.pointer)) rmSync(root, { recursive: true, force: true })
        throw error
      }
    } else {
      const b = this.binding()
      requireState(id === b.id && client === b.client, mismatch)
      const current = this.current(b)
      if (current.raw !== saved.raw) {
        requireState(input.pending === current.revision && b.build === this.build, mismatch)
        savePage(this.path(b.slot), b, saved.raw)
      }
      if (b.build !== this.build) {
        requireState(this.build.localeCompare(b.build, 'en', { numeric: true }) > 0,
          '请使用与工作区匹配的新版客户端。')
        this.switch(b, b.slot, true)
      }
    }
    const b = this.binding()
    const current = this.current(b)
    this.focus = current.focus
    return { id: b.id, client: b.client, revision: current.revision, root: this.path(b.slot) }
  }

  initialized() {
    const b = this.binding()
    if (!b.ready) {
      b.ready = true
      this.current(b)
      write(this.pointer, b)
    }
  }

  commit(input: Record<string, unknown>) {
    this.transfer = undefined
    const b = this.binding()
    requireState(input.id === b.id && input.client === b.client && this.current(b).revision === input.revision, mismatch)
    const saved = savePage(this.path(b.slot), b, page(input.raw).raw)
    this.focus = saved.focus
    return { revision: saved.revision }
  }

  private switch(b: Binding, slot: string, upgrade = false) {
    const original = directory(this.path(slot))
    const listing = inventory(original)
    if (!upgrade) {
      const expected = describe(original, slot, b)
      requireState(hash(JSON.stringify(listing.files)) === expected.fingerprint &&
        expected.build === this.build, '备份校验失败或程序版本不匹配。请使用创建备份时的版本。')
    }
    const next = { ...b, slot: uid(), build: this.build, ready: true }
    const target = this.path(next.slot)
    copySet(original, target, listing)
    try {
      const saved = readPage(target, b)
      inspectDatabases(target, b.client, saved.companies, true)
      savePage(target, next, saved.raw)
      // A damaged live branch must not block restoring a verified copy.
      // Keep its files intact without advertising them as another backup.
      let previous: ReturnType<typeof readPage> | undefined
      try { previous = this.current(b) } catch (error) {
        if (upgrade) throw error
      }
      if (previous) {
        const old = this.path(b.slot)
        try {
          inspectDatabases(old, b.client, previous.companies, true)
          seal(old, b.slot, b)
        } catch (error) {
          if (upgrade || !(error instanceof CorruptDatabase)) throw error
        }
      }
    } catch (error) {
      rmSync(target, { recursive: true, force: true })
      throw error
    }
    requireState(this.binding().slot === b.slot, mismatch)
    write(this.pointer, next)
  }

  maintain(input: Record<string, unknown>) {
    this.transfer = undefined
    const b = this.binding()
    const sets = this.list(b)
    const slot = input.slot
    requireState(input.id === b.id, mismatch)
    if (input.op === 'remove') {
      requireState(key(slot) && slot !== b.slot && sets.some(s => s.slot === slot) && sets.length > 1,
        '请保留至少一份可恢复的备份。')
      const other = sets.find(s => s.slot !== slot && s.build === this.build)
      requireState(other, '请保留当前版本的可用备份。')
      const root = directory(this.path(other.slot))
      requireState(hash(JSON.stringify(inventory(root).files)) === describe(root, other.slot, b).fingerprint)
      const old = this.path(slot)
      const trash = join(this.root, '.removing-' + uid())
      renameSync(old, trash)
      rmSync(trash, { recursive: true })
      return
    }
    // A migration keeps the previous workspace. At capacity the new version
    // needs one verified set before it is safe to remove any old set.
    const firstAfterUpgrade = input.op === 'backup' && !sets.some(s => s.build === this.build)
    requireState(sets.length < maximum || firstAfterUpgrade || (input.op === 'restore' && (sets.length === maximum || this.status().state === 'damaged')),
      '备份已达上限，请先移除较早的备份。')
    if (input.op === 'restore') {
      requireState(key(slot) && sets.some(item => item.slot === slot) && slot !== b.slot)
      this.switch(b, slot)
    } else {
      requireState(input.op === 'backup' && b.ready && input.revision === this.current(b).revision, mismatch)
      const original = this.path(b.slot)
      const next = uid()
      const target = this.path(next)
      copySet(original, target, inventory(original))
      try {
        const saved = readPage(target, b)
        inspectDatabases(target, b.client, saved.companies, true)
        seal(target, next, b)
      } catch (error) {
        rmSync(target, { recursive: true, force: true })
        throw error
      }
    }
  }
}
