import type { Database } from '../../../infrastructure/storage/database.ts'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import type { HistoryEntry, WorkTask } from '../domain/types.ts'
import { createHash, type Hash } from 'node:crypto'
import { deflateSync, inflateSync } from 'node:zlib'
import { exact } from '../domain/schema.ts'

interface PayloadRow {
  digest: string
  codec: 'raw' | 'deflate'
  bytes: number
  body: Uint8Array
}

type StoredText = string | { $workText: string }
export type StoredEvent = Omit<HistoryEntry, 'text'> & {
  text?: StoredText
  readFromRoot?: string
}
export type StoredTask = Omit<WorkTask, 'history' | 'source' | 'priorDraft' | 'result'> & {
  history: StoredEvent[]
  source?: StoredText
  sourceFromRoot?: string
  priorDraft?: StoredText
  result?: StoredText
}
export interface PayloadSnapshot {
  tasks: StoredTask[]
  payloads?: { version: number; refs: number; digest: string }
}

const threshold = 4096
const maxBytes = 128 * 1024
const maxTotal = 96 * 1024 * 1024
const maxRefs = maxTotal / threshold
const pageSize = 32
const taskFields = ['source', 'priorDraft', 'result'] as const
type Field = typeof taskFields[number] | 'text'
const token = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

function check(valid: unknown): asserts valid {
  if (!valid) throw Error('工作正文引用或内容无效，请核对数据库与备份。')
}

export function initializePayloads(db: Database) {
  const pg = db.dialect === 'postgres'
  const key = pg ? 'TEXT COLLATE "C"' : 'TEXT'
  db.exec(`CREATE TABLE IF NOT EXISTS employee_work_payloads(
    space ${key} NOT NULL REFERENCES employee_spaces(space) ON DELETE CASCADE,
    digest ${key} NOT NULL CHECK(length(digest)=64),
    codec TEXT NOT NULL CHECK(codec IN ('raw','deflate')),
    bytes INTEGER NOT NULL CHECK(bytes BETWEEN ${threshold} AND ${maxBytes}),
    body ${pg ? 'BYTEA' : 'BLOB'} NOT NULL CHECK(length(body) BETWEEN 1 AND bytes),
    PRIMARY KEY(space,digest)
  )${pg ? '' : ' STRICT, WITHOUT ROWID'}`)
}

// A malformed legacy string stays inline. Converting lone surrogates to UTF-8
// would silently replace code units and change the authorized observation.
// Oversized legacy fields likewise stay inline. Normal task and observation
// limits are below 128 KiB, even at three UTF-8 bytes per UTF-16 code unit.
function large(value: unknown): value is string {
  if (typeof value !== 'string' || value.length * 3 < threshold || value.length > maxBytes)
    return false
  const bytes = Buffer.byteLength(value)
  return bytes >= threshold && bytes <= maxBytes && value.isWellFormed()
}

export function needsPayloadSplit(tasks: StoredTask[]) {
  return tasks.some((task) =>
    taskFields.some((key) => large(task[key])) || task.history.some((event) => large(event.text)))
}

function digestOf(space: string, value: string | Uint8Array) {
  return createHash('sha256').update(space).update('\0').update(value).digest('hex')
}

export function payloadRef(space: string, value?: string) {
  if (large(value)) return digestOf(space, value)
}

function decode(space: string, row: PayloadRow) {
  const { bytes, digest, codec, body } = row
  check(Number.isSafeInteger(bytes) && bytes >= threshold && bytes <= maxBytes &&
    body instanceof Uint8Array && body.byteLength > 0 && body.byteLength <= bytes)
  let raw = body
  if (codec === 'deflate') {
    // Node's info mode returns the engine with the buffer. Check both fields
    // since the general inflateSync signature also covers byte-only mode.
    const result: unknown = inflateSync(body, { info: true, maxOutputLength: bytes })
    check(record(result) && result.buffer instanceof Uint8Array && record(result.engine) &&
      result.engine.bytesWritten === body.byteLength)
    raw = result.buffer
  } else check(codec === 'raw')
  check(raw.byteLength === bytes && digestOf(space, raw) === digest)
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
}

// Source pages request only the already authorized, visible root results.
// Never hydrate the whole space to resolve a page of at most eight items.
export function readPayloads(db: Database, space: string, refs: string[]) {
  check(Array.isArray(refs) && refs.length <= 8 && refs.every(token))
  const texts = new Map<string, string>()
  if (!refs.length) return texts
  const ids = [...new Set(refs)]
  const rows = db.prepare<PayloadRow>(`SELECT digest,codec,bytes,body FROM employee_work_payloads
    WHERE space=? AND digest IN (${ids.map(() => '?').join(',')})`).all(space, ...ids)
  for (const row of rows) texts.set(row.digest, decode(space, row))
  check(ids.every((id) => texts.has(id)))
  return texts
}

// Use the same traversal for packing and verifying. Copy only objects that
// change, so saving never replaces in-flight observations with references.
function visit(
  tasks: StoredTask[],
  replace: (
    value: StoredText | undefined, task: StoredTask, field: Field, i?: number, event?: StoredEvent
  ) => StoredText | undefined,
) {
  return tasks.map((task) => {
    let copy = task
    for (const field of taskFields) {
      const next = replace(task[field], task, field)
      if (next === undefined) continue
      if (copy === task) copy = { ...task }
      copy[field] = next
    }
    for (const [i, event] of task.history.entries()) {
      const next = replace(event.text, task, 'text', i, event)
      if (next === undefined) continue
      if (copy === task) copy = { ...task }
      if (copy.history === task.history) copy.history = task.history.slice()
      copy.history[i] = { ...event, text: next }
    }
    return copy
  })
}

// Duplicate strings share a row but every occurrence is bound to its own
// task and observation. A moved marker must not redirect another employee.
function manifest(space: string) {
  let hash: Hash | undefined
  let refs = 0
  return {
    add(digest: string, task: StoredTask, field: Field, i?: number, event?: StoredEvent) {
      check(++refs <= maxRefs)
      hash ??= createHash('sha256').update(space)
      hash.update(JSON.stringify([task.id, task.root, task.owner, field, i,
        event?.type, event?.call, digest]))
    },
    finish() {
      check(hash)
      return { version: 1, refs, digest: hash.digest('hex') }
    },
  }
}

export function workPayloads(db: Database) {
  const count = db.prepare<{ n: number }>('SELECT count(*) AS n FROM employee_work_payloads WHERE space=?')
  const keys = db.prepare<{ digest: string }>(`SELECT digest FROM employee_work_payloads
    WHERE space=? LIMIT ${maxRefs + 1}`)
  const page = db.prepare<PayloadRow>(`SELECT digest,codec,bytes,body FROM employee_work_payloads
    WHERE space=? AND digest>? ORDER BY digest LIMIT ${pageSize}`)
  const insert = db.prepare(`INSERT INTO employee_work_payloads(space,digest,codec,bytes,body)
    VALUES(?,?,?,?,?)`)
  const remove = db.prepare('DELETE FROM employee_work_payloads WHERE space=? AND digest=?')

  // The caller owns the transaction, including the parent space, snapshot,
  // derived indices and stale row deletion. No process-wide content cache.
  function save(space: string, tasks: StoredTask[]): PayloadSnapshot {
    const previous = keys.all(space)
    check(previous.length <= maxRefs)
    const stale = new Set(previous.map((row) => row.digest))
    const seen = new Map<string, string>()
    const journal = manifest(space)
    let total = 0
    const packed = visit(tasks, (value, task, field, i, event) => {
      check(value === undefined || value === null || typeof value === 'string')
      if (!large(value)) return
      const bytes = Buffer.byteLength(value)
      total += bytes
      check(bytes <= maxBytes && total <= maxTotal)
      let digest = seen.get(value)
      if (!digest) {
        digest = digestOf(space, value)
        seen.set(value, digest)
        if (!stale.delete(digest)) {
          const raw = Buffer.from(value)
          const compressed = deflateSync(raw, { level: 1 })
          const use = compressed.length <= bytes * 0.875
          insert.run(space, digest, use ? 'deflate' : 'raw', bytes, use ? compressed : raw)
        }
      }
      journal.add(digest, task, field, i, event)
      return { $workText: digest }
    })
    for (const digest of stale) remove.run(space, digest)
    return seen.size ? { tasks: packed, payloads: journal.finish() } : { tasks }
  }

  function restore(space: string, snapshot: PayloadSnapshot, strict = false) {
    const { payloads, tasks } = snapshot
    const journal = manifest(space)
    const counts = new Map<string, number>()
    visit(tasks, (value, task, field, i, event) => {
      if (value === undefined || value === null || typeof value === 'string') return undefined
      check(exact(value, ['$workText']) && token(value.$workText))
      const digest = value.$workText
      journal.add(digest, task, field, i, event)
      counts.set(digest, (counts.get(digest) ?? 0) + 1)
      return undefined
    })
    // At startup also reject unreferenced rows, including after a full final
    // page. Normal reads do not pay for a separate count or empty table scan.
    if (strict) check(count.get(space)?.n === counts.size)
    if (!counts.size) {
      check(payloads === undefined)
      return 0
    }
    const expected = journal.finish()
    check(exact(payloads, ['version', 'refs', 'digest']) && payloads.version === 1 &&
      payloads.refs === expected.refs && payloads.digest === expected.digest)
    const texts = new Map<string, string>()
    let cursor = '', total = 0
    while (texts.size < counts.size) {
      const rows = page.all(space, cursor)
      check(rows.length > 0)
      for (const row of rows) {
        const occurrences = counts.get(row.digest)
        check(occurrences && row.digest > cursor)
        total += occurrences * row.bytes
        check(total <= maxTotal)
        texts.set(row.digest, decode(space, row))
        cursor = row.digest
      }
    }
    snapshot.tasks = visit(tasks, (value) => {
      if (value && typeof value === 'object') return texts.get(value.$workText)
    })
    delete snapshot.payloads
    return texts.size
  }
  return { save, restore }
}
