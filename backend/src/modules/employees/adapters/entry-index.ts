import type { Database } from '../../../infrastructure/storage/database.ts'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { validWorkOrigin } from '../../../../../shared/contracts/work-status.ts'
import type { WorkOrigin } from '../domain/types.ts'
import type { EntryCard } from '../application/entry.ts'
import { hash } from '../domain/turns.ts'
import { readPayloads, payloadRef } from './work-payloads.ts'

export function initializeEntryIndex(db: Database) {
  const pg = db.dialect === 'postgres'
  const key = pg ? 'TEXT COLLATE "C"' : 'TEXT'
  db.exec(`CREATE TABLE IF NOT EXISTS employee_entry_index(
    space ${key} NOT NULL, id ${key} NOT NULL,
    origin_kind ${key} NOT NULL, origin_id ${key} NOT NULL,
    topic INTEGER NOT NULL CHECK(topic BETWEEN -1 AND 3),
    ordinal ${pg ? 'BIGINT' : 'INTEGER'} NOT NULL CHECK(ordinal > 0),
    card TEXT NOT NULL, result_ref ${key}, seal TEXT NOT NULL CHECK(length(seal)=64),
    PRIMARY KEY(space,id),
    FOREIGN KEY(space,id) REFERENCES employee_work_status(space,id) ON DELETE CASCADE,
    FOREIGN KEY(space,result_ref) REFERENCES employee_work_payloads(space,digest)
      DEFERRABLE INITIALLY DEFERRED
  )${pg ? '' : ' STRICT, WITHOUT ROWID'};
  CREATE INDEX IF NOT EXISTS employee_entry_recent ON employee_entry_index(
    space,origin_kind,origin_id,topic,ordinal DESC
  );
  CREATE INDEX IF NOT EXISTS employee_entry_result ON employee_entry_index(space,result_ref)
    WHERE result_ref IS NOT NULL;`)
}

export function entryQuery(specific = false) {
  return `SELECT id,ordinal,card,result_ref,seal FROM employee_entry_index
    WHERE space=? AND origin_kind=? AND origin_id=? AND topic=?
    ${specific ? 'AND id=?' : 'ORDER BY ordinal DESC LIMIT 9'}`
}

interface IndexCard {
  id: string
  ordinal: number
  card: string
  result_ref: string | null
  seal: string
}
interface IndexRow extends Omit<IndexCard, 'card'> {
  origin_kind: WorkOrigin['kind']
  origin_id: string
  topic: number
  card?: string
}

function isCard(item: unknown): item is EntryCard {
  return record(item) && typeof item.id === 'string' && validWorkOrigin(item.origin) &&
    (item.usageOverflow === true || typeof item.result === 'string')
}

// Detect misplaced rows or references before loading any referenced text.
// This consistency check does not authenticate an untrusted database.
const signature = (space: string, id: string, ordinal: number, card: string, ref: string | null) => hash([space, id, ordinal, card, ref])
const invalid = () => Error('工作来源索引与记录不一致，请核对后恢复。')

export function entryIndex(db: Database) {
  const existing = db.prepare<IndexRow>(`SELECT id,ordinal,seal,origin_kind,origin_id,topic,result_ref
    FROM employee_entry_index WHERE space=?`)
  // The common case changes a phase or counter, not the source or result.
  // Keep both secondary indexes out of that update's write set.
  const refresh = db.prepare('UPDATE employee_entry_index SET card=?,seal=? WHERE space=? AND id=?')
  const verify = db.prepare<IndexRow>(`SELECT id,ordinal,seal,origin_kind,origin_id,topic,card,result_ref
    FROM employee_entry_index WHERE space=?`)
  const put = db.prepare(`INSERT INTO employee_entry_index
    (space,id,origin_kind,origin_id,topic,ordinal,card,result_ref,seal) VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(space,id) DO UPDATE SET origin_kind=excluded.origin_kind,
      origin_id=excluded.origin_id,topic=excluded.topic,ordinal=excluded.ordinal,
      card=excluded.card,result_ref=excluded.result_ref,seal=excluded.seal`)
  const remove = db.prepare('DELETE FROM employee_entry_index WHERE space=? AND id=?')
  const page = db.prepare<IndexCard>(entryQuery())
  const single = db.prepare<IndexCard>(entryQuery(true))

  // The caller owns the snapshot transaction. Retain live ordinals on
  // deletion so dropping the oldest order never rewrites later cards.
  function save(space: string, cards: Iterable<EntryCard>, startup = false) {
    const old = new Map((startup ? verify : existing).all(space).map((row) => [row.id, row]))
    let ordinal = 0
    for (const item of cards) {
      const { id, origin } = item
      const result = 'result' in item ? item.result : undefined
      const previous = old.get(id)
      old.delete(id)
      ordinal = Math.max(ordinal + 1, previous?.ordinal ?? 0)
      const ref = payloadRef(space, result) ?? null
      const card = JSON.stringify(ref ? { ...item, result: '' } : item)
      const seal = signature(space, id, ordinal, card, ref)
      const topic = origin.topic ?? -1
      // A damaged derived value can coexist with its original checksum.
      // Verify actual columns on startup, keeping full cards off the hot path.
      if (!previous || previous.ordinal !== ordinal || previous.origin_kind !== origin.kind ||
          previous.origin_id !== origin.id || previous.topic !== topic || previous.result_ref !== ref)
        put.run(space, id, origin.kind, origin.id, topic, ordinal, card, ref, seal)
      else if (previous.seal !== seal || (startup && previous.card !== card))
        refresh.run(card, seal, space, id)
    }
    for (const id of old.keys()) remove.run(space, id)
  }

  function list(space: string, { kind, id, topic }: WorkOrigin, order?: string) {
    const args = [space, kind, id, topic ?? -1]
    const rows = order === undefined ? page.all(...args) : single.all(...args, order)
    const refs: string[] = []
    const items = rows.slice(0, 8).map((row) => {
      const { ordinal, card, result_ref: ref, seal } = row
      if (signature(space, row.id, ordinal, card, ref) !== seal) throw invalid()
      const item: unknown = JSON.parse(card)
      if (!isCard(item) || item.id !== row.id || item.origin.kind !== kind || item.origin.id !== id ||
          item.origin.topic !== topic) throw invalid()
      if (ref !== null) refs.push(ref)
      return item
    })
    const results = readPayloads(db, space, refs)
    for (const [i, item] of items.entries()) {
      const ref = rows[i]?.result_ref
      if (ref != null) {
        const result = results.get(ref)
        if (result === undefined || !('result' in item)) throw invalid()
        item.result = result
      }
    }
    return { items, more: rows.length > items.length }
  }
  return { save, list }
}
