import { CloudError, check, object, short, MiB } from './cloud.ts'
const companyFields = new Set([
  'id',
  'name',
  'depts',
  'staff',
  'layout',
  'items',
  'tasks',
  'projects',
  'preferences',
  'events',
  'm13',
  'm14',
  'm15',
  'm16',
  'm17',
  'm18',
  'm19',
  'm20',
  'm21',
  'm24',
  'm25',
  'm26',
  'm27',
  'portfolio',
])
const privateFields = new Set([
  'password',
  'passwd',
  'passphrase',
  'token',
  'accesstoken',
  'refreshtoken',
  'session',
  'sessionid',
  'apikey',
  'secret',
  'clientsecret',
  'privatekey',
  'credential',
  'credentials',
  'authorization',
  'bearer',
  'cookie',
  'invite',
  'duty',
  'proto',
  'prototype',
  'constructor',
])

// Bound container depth before JSON.parse allocates the entire object graph.
// Escaped quotes and brackets in article text do not count as containers.
function checkDepth(raw: string) {
  let quoted = false
  let depth = 0
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quoted && ch === '\\') i++
    else if (ch === '"') quoted = !quoted
    else if (!quoted) {
      if (ch === '{' || ch === '[') check(++depth <= 64, 400, '存档嵌套太深。')
      else if (ch === '}' || ch === ']') depth--
    }
  }
}

function identified(record: unknown): record is { id: string } {
  return object(record) && typeof record.id === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(record.id)
}

function examine(value: unknown) {
  if (value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    value.forEach(examine)
  } else if (object(value)) {
    for (const key of Object.keys(value)) {
      check(
        !privateFields.has(key.replace(/[-_]/g, '').toLowerCase()),
        400,
        '请移除凭证及本机授权信息。',
      )
      examine(value[key])
    }
  }
}

// Storage only. The client still runs its complete restore validator and issues a
// new local identity before importing. No saved payload may run as a job here.
export function inspect(raw: unknown) {
  check(typeof raw === 'string' && raw.isWellFormed(), 400, '请选择有效的公司存档。')
  const bytes = Buffer.byteLength(raw)
  check(bytes <= 8 * MiB, 413, '单份公司存档最多 8 MiB。')
  checkDepth(raw)
  let envelope: unknown
  try {
    envelope = JSON.parse(raw)
  } catch {
    throw new CloudError(400, '存档内容无法读取。')
  }
  const c = object(envelope) ? envelope.company : undefined
  check(
    object(envelope) &&
      envelope.format === 'consors-company' &&
      envelope.version === 1 &&
      Object.keys(envelope).length === 3 &&
      object(c) &&
      typeof c.id === 'string' &&
      /^[a-zA-Z0-9]{1,64}$/.test(c.id) &&
      short(c.name, 24) &&
      Object.keys(c).every((k) => companyFields.has(k)) &&
      Array.isArray(c.staff) &&
      c.staff.length <= 64 &&
      Array.isArray(c.depts) &&
      c.depts.length <= 1000 &&
      c.depts.every((n: unknown) => short(n, 24)) &&
      Array.isArray(c.items) &&
      c.items.length <= 200 &&
      Array.isArray(c.tasks) &&
      c.tasks.length <= 10000 &&
      Array.isArray(c.events) &&
      c.events.length <= 40 &&
      (c.projects === undefined || Array.isArray(c.projects)) &&
      (c.portfolio === undefined ||
        (object(c.portfolio) &&
          typeof c.portfolio.active === 'string' &&
          Array.isArray(c.portfolio.projects) &&
          c.portfolio.projects.length <= 8)) &&
      (c.preferences === undefined || Array.isArray(c.preferences)),
    400,
    '请使用移除本机及跨公司授权的公司存档。',
  )
  for (const list of [c.staff, c.items, c.tasks]) {
    check(
      list.every(identified) && new Set(list.map((v) => v.id)).size === list.length,
      400,
      '公司记录编号不正确。',
    )
  }
  if (c.m14 !== undefined) {
    check(
      object(c.m14) &&
        Array.isArray(c.m14.installed) &&
        c.m14.installed.every(
          (x: unknown) => object(x) && Array.isArray(x.owners) && !x.owners.length,
        ),
      400,
      '同步前请移除工具授权。',
    )
  }
  examine(c)
  return { name: c.name, bytes }
}

export interface Snapshot {
  id: string
  name: string
  version: number
  updated: number
  bytes: number
  device: string | null
}
export interface SnapshotData extends Snapshot {
  raw: string
}
export interface SnapshotWrite extends SnapshotData {
  owner: string
  base: number
  retain?: boolean
}
export interface SnapshotRepository {
  write<T>(work: () => T): T
  current(owner: string, id: string): Pick<Snapshot, 'version' | 'bytes'> | undefined
  totals(owner: string): { count: number; bytes: number }
  save(data: SnapshotWrite): boolean
  list(owner: string): Snapshot[]
  history(owner: string, id: string): Snapshot[]
  revision(owner: string, id: string, version: number): SnapshotData | undefined
  pull(owner: string, id: string): SnapshotData | undefined
}
