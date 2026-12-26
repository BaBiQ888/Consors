import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync, copyFileSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync,
  readSync, readdirSync, renameSync, rmSync, statfsSync, writeFileSync,
} from 'node:fs'
import { workspaceKey } from '../../modules/runtime/bindings.ts'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const pageLimit = 12 * 1024 * 1024
const capacity = 1024 * 1024 * 1024
const databases = ['duty.sqlite', 'harness.sqlite', 'workspace.sqlite', 'apps.sqlite']
export const hash = (raw: string) => createHash('sha256').update(raw).digest('hex')
export const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false })
export class WorkspaceError extends Error {}
export class CorruptDatabase extends WorkspaceError {
  constructor() { super('数据库已损坏，请从完整备份恢复。') }
}
export function requireState(ok: unknown, message = '工作区校验失败，原数据已保留。'): asserts ok {
  if (!ok) throw new WorkspaceError(message)
}
export function directory(path: string) {
  requireState(stat(path)?.isDirectory())
  return path
}
function regular(path: string, max = capacity) {
  const info = stat(path)
  requireState(info && info.isFile() && info.nlink === 1 && info.size <= max)
  return info
}
function sync(path: string) {
  const fd = openSync(path, process.platform === 'win32' ? 'r+' : 'r')
  try { fsyncSync(fd) } finally { closeSync(fd) }
}
export function syncDirectory(path: string) {
  if (process.platform !== 'win32') sync(path)
}
export function read(path: string, max = 128 * 1024): unknown {
  regular(path, max)
  return JSON.parse(readFileSync(path, 'utf8'))
}
export function write(path: string, value: object) {
  const raw = JSON.stringify(value)
  if (stat(path)) regular(path)
  const temp = path + '.' + randomUUID() + '.tmp'
  const fd = openSync(temp, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, raw)
      fsyncSync(fd)
    } finally { closeSync(fd) }
    requireState(readFileSync(temp, 'utf8') === raw)
    renameSync(temp, path)
    syncDirectory(dirname(path))
    requireState(readFileSync(path, 'utf8') === raw)
  } finally { rmSync(temp, { force: true }) }
}

function digest(path: string) {
  const fd = openSync(path, 'r')
  const buffer = Buffer.allocUnsafe(128 * 1024)
  const sha = createHash('sha256')
  try {
    for (;;) {
      const count = readSync(fd, buffer)
      if (!count) return sha.digest('hex')
      sha.update(buffer.subarray(0, count))
    }
  } finally { closeSync(fd) }
}

// Only office data belongs in a recovery set. Model settings and the separate
// cloud station (including session tokens) remain in the installation directory.
export function inventory(root: string, legacy = false) {
  const files: { name: string; bytes: number; sha: string }[] = []
  let size = 0
  const add = (name: string) => {
    const path = join(root, name)
    const { size: bytes } = regular(path)
    size += bytes
    requireState(size <= capacity && files.length < 4096, '工作区超过 1 GiB 或 4096 个文件，已停止复制。')
    files.push({ name, bytes, sha: digest(path) })
  }
  if (!legacy) add('page.json')
  const dir = directory(join(root, '.consors'))
  for (const name of readdirSync(dir).sort()) {
    if (legacy && /^cloud\.sqlite(?:-wal|-shm|-journal)?$/.test(name)) continue
    if (name === 'desktop') {
      const delivery = directory(join(dir, name))
      for (const key of readdirSync(delivery).sort()) {
        requireState(/^[a-f0-9]{32}$/.test(key))
        for (const doc of readdirSync(directory(join(delivery, key))).sort()) {
          requireState(/^[^./\\:*?"<>|\x00-\x1f][^/\\:*?"<>|\x00-\x1f]{0,95}\.(txt|xlsx|docx)$/.test(doc))
          add('.consors/desktop/' + key + '/' + doc)
        }
      }
    } else {
      // Never copy a base SQLite file without its uncheckpointed changes.
      requireState(databases.includes(name), '数据库尚未关闭或存在未知文件。请重新打开原工作区后重试。')
      add('.consors/' + name)
    }
  }
  for (const name of databases.slice(0, 2)) requireState(stat(join(dir, name)))
  return { files, size }
}

export function copySet(root: string, target: string, listing: ReturnType<typeof inventory>,
  available?: number) {
  const disk = statfsSync(dirname(target))
  requireState((available ?? disk.bavail * disk.bsize) >= listing.size + 16 * 1024 * 1024,
    '剩余空间不足，需留出一份工作区和至少 16 MiB 余量。')
  mkdirSync(target, { mode: 0o700 })
  try {
    for (const file of listing.files) {
      const src = join(root, file.name)
      const dest = join(target, file.name)
      regular(src)
      mkdirSync(dirname(dest), { recursive: true, mode: 0o700 })
      copyFileSync(src, dest, constants.COPYFILE_EXCL)
      sync(dest)
      requireState(regular(dest).size === file.bytes && digest(dest) === file.sha)
      syncDirectory(dirname(dest))
    }
    syncDirectory(target)
    syncDirectory(dirname(target))
  } catch (error) {
    rmSync(target, { recursive: true, force: true })
    throw error
  }
}

// Only inspect unsealed branches after the service has released all databases.
export function inspectDatabases(root: string, client: string, companies: string[], idle: boolean) {
  const spaces = new Set(companies.map(company => workspaceKey(client, company)))
  const busy = '还有运行中的工作或定时计划，请先结束或暂停，再创建或恢复备份。'
  for (const name of databases) {
    const path = join(root, '.consors', name)
    if (!stat(path)) continue
    regular(path)
    const db = new DatabaseSync(path)
    try {
      db.exec('PRAGMA trusted_schema=OFF')
      const version = db.prepare('PRAGMA user_version').get()?.user_version
      if (name === 'harness.sqlite' || name === 'duty.sqlite')
        requireState(typeof version === 'number' && version <= (name === 'harness.sqlite' ? 3 : 1),
          '数据库版本较新，请使用匹配的客户端。')
      if (db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') throw new CorruptDatabase()
      if (name === 'harness.sqlite') {
        for (const row of db.prepare('SELECT scope FROM m72_state').iterate()) {
          const pair: unknown = JSON.parse(String(row.scope))
          requireState(Array.isArray(pair) && pair[0] === client, '员工记录属于其他安装身份，已停止写入。')
        }
        if (idle) requireState(!db.prepare("SELECT 1 FROM m72_state, json_each(body,'$.tasks') t WHERE json_extract(t.value,'$.phase') IN ('queued','running','thinking','waiting','listening') LIMIT 1").get(), busy)
      }
      if (name === 'duty.sqlite') {
        for (const row of db.prepare('SELECT space FROM runs UNION SELECT space FROM limits UNION SELECT space FROM team_runs UNION SELECT space FROM schedules').iterate())
          requireState(spaces.has(String(row.space)), '账本和公司身份不一致，已停止写入。')
        if (idle) {
          requireState(!db.prepare("SELECT 1 FROM runs WHERE ticket IS NOT NULL OR json_extract(receipt,'$.status')='calling' LIMIT 1").get(), busy)
          requireState(!db.prepare("SELECT 1 FROM team_runs WHERE input IS NOT NULL AND json_extract(summary,'$.status')='running' LIMIT 1").get(), busy)
          requireState(!db.prepare('SELECT 1 FROM schedules WHERE next IS NOT NULL LIMIT 1').get(), busy)
        }
      }
    } catch (error) {
      // SQLITE_CORRUPT and SQLITE_NOTADB. Busy, permission and version
      // failures must not be mistaken for a corrupt branch.
      if (error instanceof Error && 'errcode' in error &&
        (error.errcode === 11 || error.errcode === 26)) throw new CorruptDatabase()
      throw error
    } finally { db.close() }
  }
}
