import type { MemorySave, MemoryForget } from '../application/employee-store.ts'
import type { Database } from '../../../infrastructure/storage/database.ts'
import type { Atomic } from './employee-rows.ts'
import { randomUUID } from 'node:crypto'
import {
  isMemoryLayer,
  type MemoryLayer,
  isMemoryText,
  isMemoryTitle,
  isMemoryToken,
  memoryLimit,
  memoryTitleKey,
} from '../../../../../shared/contracts/memory.ts'
import { check, id } from '../domain/schema.ts'

interface MemoryRow {
  id: string
  title: string
  text: string
  source: string | null
  layer: MemoryLayer
  updated: number
}

const empty = '0'.repeat(32)
const token = () => randomUUID().replaceAll('-', '')
const stale = '长期记忆已变化，请刷新后重新核对。'

// Existing entries keep their ids, title ordering and approval revisions.
// Classifying a note never changes its ownership or grants.
export function addMemoryLayer(db: Database) {
  db.exec(`ALTER TABLE employee_memory ADD COLUMN layer TEXT NOT NULL DEFAULT 'personal'
    CHECK(layer IN ('personal','preference','organization'))`)
}

// Only the employee's current session may use this directory. Read-only
// callers do not create sessions or touch work and session revisions.
export function initializeMemorySqlite(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS employee_memory_versions(
      space TEXT NOT NULL, owner TEXT NOT NULL,
      revision TEXT NOT NULL CHECK(length(revision)=32 AND revision NOT GLOB '*[^0-9a-f]*'),
      PRIMARY KEY(space,owner),
      FOREIGN KEY(space,owner) REFERENCES employee_sessions(space,owner) ON DELETE CASCADE
    ) STRICT, WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS employee_memory(
      space TEXT NOT NULL, owner TEXT NOT NULL,
      id TEXT NOT NULL CHECK(length(id)=32 AND id NOT GLOB '*[^0-9a-f]*'),
      title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 32),
      title_key TEXT NOT NULL CHECK(length(title_key)>0),
      text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 480),
      source TEXT CHECK(length(source) BETWEEN 1 AND 64),
      updated INTEGER NOT NULL CHECK(updated BETWEEN 0 AND 9007199254740991),
      PRIMARY KEY(space,owner,id),
      FOREIGN KEY(space,owner) REFERENCES employee_memory_versions(space,owner) ON DELETE CASCADE
    ) STRICT, WITHOUT ROWID;
    CREATE UNIQUE INDEX IF NOT EXISTS employee_memory_title
      ON employee_memory(space,owner,title_key);
  `)
  if (!db.prepare("SELECT 1 FROM pragma_table_info('employee_memory') WHERE name='layer'").get()) {
    const version = db.prepare<{user_version: number}>('PRAGMA user_version').get()
    check(version && version.user_version < 3, '员工记忆表缺少分类，请核对备份。')
    addMemoryLayer(db)
  }
}

export function memoryRows(db: Database, atomic: Atomic) {
  const identity = db.prepare<{id: string; revision: string | null}>(`SELECT s.id,v.revision FROM employee_sessions s
    LEFT JOIN employee_memory_versions v ON v.space=s.space AND v.owner=s.owner
    WHERE s.space=? AND s.owner=?`)
  const rotate = db.prepare(`INSERT INTO employee_memory_versions(space,owner,revision)
    VALUES(?,?,?) ON CONFLICT(space,owner) DO UPDATE SET revision=excluded.revision
    WHERE employee_memory_versions.revision=?`)
  const from = ' FROM employee_memory WHERE space=? AND owner=?'
  const ordered = from + ' ORDER BY id LIMIT ?'
  const select = 'SELECT id,title,text,source,updated,layer'
  const titles = db.prepare<{title: string; layer: MemoryLayer}>('SELECT title,layer' + ordered)
  const all = db.prepare<MemoryRow>(select + ordered)
  const at = db.prepare<MemoryRow>(select + ordered + ' OFFSET ?')
  const byId = db.prepare<MemoryRow>(select + from + ' AND id=?')
  const byTitle = db.prepare<{id: string}>('SELECT id' + from + ' AND title_key=?')
  const count = db.prepare<{n: number}>('SELECT count(*) AS n' + from)
  const insert = db.prepare(`INSERT INTO employee_memory
    (space,owner,id,title,title_key,text,source,updated,layer) VALUES(?,?,?,?,?,?,?,?,?)`)
  const edit = db.prepare(`UPDATE employee_memory SET title=?,title_key=?,text=?,updated=?,
    source=COALESCE(?,source),layer=COALESCE(?,layer)
    WHERE space=? AND owner=? AND id=?`)
  const remove = db.prepare('DELETE' + from + ' AND id=?')

  function current(space: string, owner: string, session: string) {
    const row = id(space) && id(owner) && id(session) && identity.get(space, owner)
    check(row && row.id === session, '员工长期会话已变化，请刷新后重试。')
    const revision = row.revision ?? empty
    check(isMemoryToken(revision), stale)
    return revision
  }
  function verify(space: string, owner: string, session: string, revision: string) {
    check(isMemoryToken(revision) && current(space, owner, session) === revision, stale)
  }
  function entry(row: MemoryRow | undefined) {
    check(
      row &&
        isMemoryToken(row.id) &&
        isMemoryTitle(row.title) &&
        isMemoryText(row.text) &&
        isMemoryLayer(row.layer) &&
        (row.source === null || id(row.source)) &&
        Number.isSafeInteger(row.updated) &&
        row.updated >= 0,
      stale,
    )
    const { source, layer, ...data } = row
    return { ...data, ...(source === null ? {} : { source }), ...(layer === 'personal' ? {} : { layer }) }
  }
  function index(space: string, owner: string, session: string) {
    const revision = current(space, owner, session)
    const rows = titles.all(space, owner, memoryLimit)
    check(rows.every((row) => isMemoryTitle(row.title) && isMemoryLayer(row.layer)), stale)
    const layers = rows.map((row) => row.layer)
    return {
      owner, session, revision, titles: rows.map((row) => row.title),
      ...(layers.some((layer) => layer !== 'personal') ? { layers } : {}),
    }
  }
  function list(space: string, owner: string, session: string) {
    const revision = current(space, owner, session)
    return { owner, session, revision, entries: all.all(space, owner, memoryLimit).map(entry) }
  }
  function get(space: string, owner: string, session: string, revision: string, slot: number) {
    verify(space, owner, session, revision)
    check(Number.isSafeInteger(slot) && slot >= 1 && slot <= memoryLimit, '长期记忆序号无效。')
    return entry(at.get(space, owner, 1, slot - 1))
  }

  // The command layer can preflight a change before stopping affected work.
  // Recheck the same conditions in the savepoint that performs the write.
  function checkSave(space: string, owner: string, session: string, input: MemorySave) {
    const { revision, id: key, title, text, source, replacementSource, layer, compress } = input
    check(layer === undefined || isMemoryLayer(layer), '记忆分类无效。')
    check(compress === undefined || compress === true, '请核对压缩选项。')
    verify(space, owner, session, revision)
    check(isMemoryTitle(title) && isMemoryText(text), '请核对记忆标题与摘要。')
    const conflict = byTitle.get(space, owner, memoryTitleKey(title))
    check(!conflict || conflict.id === key, '记忆标题重复，请更正原有记忆或换一个标题。')
    if (key === undefined) {
      check(compress === undefined && replacementSource === undefined, '请选择已有记忆。')
      check(source === undefined || id(source), '记忆来源无效。')
      check((count.get(space, owner)?.n ?? memoryLimit) < memoryLimit, '已达记忆上限，请先遗忘不再需要的记忆。')
    } else {
      check(isMemoryToken(key) && source === undefined &&
        (replacementSource === undefined || id(replacementSource)), '更正记忆的来源无效。')
      const previous = entry(byId.get(space, owner, key))
      const reclassified = layer !== undefined && layer !== (previous.layer ?? 'personal')
      const replaced = replacementSource !== undefined && replacementSource !== previous.source
      if (compress)
        check(previous.title === title && !reclassified && replacementSource === undefined &&
          text.length < previous.text.length, '压缩只允许缩短摘要，须保留标题、分类和来源。')
      check(previous.title !== title || previous.text !== text || reclassified || replaced, '长期记忆没有变化。')
    }
  }
  function checkForget(space: string, owner: string, session: string, { revision, id: key }: MemoryForget) {
    verify(space, owner, session, revision)
    check(isMemoryToken(key) && byId.get(space, owner, key), stale)
  }
  function save(space: string, owner: string, session: string, input: MemorySave) {
    return atomic(() => {
      checkSave(space, owner, session, input)
      const { revision, id: key, title, text, source } = input
      check(rotate.run(space, owner, token(), revision).changes === 1, stale)
      const fields = [title, memoryTitleKey(title), text]
      if (key === undefined) {
        insert.run(space, owner, token(), ...fields, source ?? null, Date.now(), input.layer ?? 'personal')
      } else {
        check(edit.run(...fields, Date.now(), input.replacementSource ?? null, input.layer ?? null, space, owner, key).changes === 1, stale)
      }
      return list(space, owner, session)
    })
  }
  function forget(space: string, owner: string, session: string, input: MemoryForget) {
    return atomic(() => {
      checkForget(space, owner, session, input)
      check(remove.run(space, owner, input.id).changes === 1, stale)
      // Keep the rotated revision even when the last entry disappears.
      // A stale create request must never repopulate a cleared directory.
      check(rotate.run(space, owner, token(), input.revision).changes === 1, stale)
      return list(space, owner, session)
    })
  }
  return { index, list, get, checkSave, save, checkForget, forget }
}
