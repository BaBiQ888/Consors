import type { ExperienceSave } from '../application/employee-store.ts'
import type { Database } from '../../../infrastructure/storage/database.ts'
import type { Atomic } from './employee-rows.ts'
import { randomUUID } from 'node:crypto'
import { validateExperienceText } from '../domain/experience.ts'
import { check, id } from '../domain/schema.ts'

interface ExperienceRow extends ExperienceSave {
  id: string
  root: string
  created: number
}
type Forgotten = { source: string; root: string; id: null; kind: null; text: null; created: null }

const capacity = 12
// At most 32 retained orders, each with at most 24 tasks including the root.
const retainedTasks = 32 * 24

// The application verifies the delivered task, its root and user consent.
// Only the confirmed method crosses orders. A forgotten source blocks retries
// until the root itself enters the durable removed-order ledger.
export function initializeExperienceSqlite(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS employee_experience(
      space TEXT NOT NULL, owner TEXT NOT NULL,
      source TEXT NOT NULL CHECK(length(source) BETWEEN 1 AND 64),
      root TEXT NOT NULL CHECK(length(root) BETWEEN 1 AND 64),
      id TEXT, kind TEXT, text TEXT, created INTEGER,
      PRIMARY KEY(space,owner,source),
      FOREIGN KEY(space,owner) REFERENCES employee_sessions(space,owner) ON DELETE CASCADE,
      CHECK(
        (id IS NULL AND kind IS NULL AND text IS NULL AND created IS NULL) OR
        (id IS NOT NULL AND kind IS NOT NULL AND text IS NOT NULL AND created IS NOT NULL
          AND kind IN ('manual','proposal') AND length(text) BETWEEN 1 AND 240 AND created>=0)
      )
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS employee_experience_id
      ON employee_experience(space,owner,id) WHERE text IS NOT NULL;
    CREATE INDEX IF NOT EXISTS employee_experience_recent
      ON employee_experience(space,owner,created) WHERE text IS NOT NULL;
    CREATE INDEX IF NOT EXISTS employee_experience_forgotten
      ON employee_experience(space,root) WHERE text IS NULL;
    CREATE TRIGGER IF NOT EXISTS employee_experience_clean AFTER INSERT ON employee_removed
    BEGIN
      DELETE FROM employee_experience WHERE space=NEW.space AND root=NEW.id AND text IS NULL;
    END;
  `)
}

export function experienceRows(db: Database, atomic: Atomic, wasRemoved: (space: string, id: string) => boolean) {
  const identity = db.prepare<{id: string}>('SELECT id FROM employee_sessions WHERE space=? AND owner=?')
  const select =
    'SELECT source,root,id,kind,text,created FROM employee_experience WHERE space=? AND owner=?'
  const bySource = db.prepare<ExperienceRow | Forgotten>(select + ' AND source=?')
  const byId = db.prepare<ExperienceRow>(select + ' AND id=? AND text IS NOT NULL')
  const recent = db.prepare<ExperienceRow>(
    select + ' AND text IS NOT NULL ORDER BY created DESC,rowid DESC LIMIT ?',
  )
  const count = db.prepare<{n: number}>(
    'SELECT COUNT(*) AS n FROM employee_experience WHERE space=? AND owner=? AND text IS NOT NULL',
  )
  const forgottenSources = db.prepare<{source: string}>(`SELECT source FROM employee_experience
    WHERE space=? AND owner=? AND text IS NULL ORDER BY source LIMIT ?`)
  const insert =
    db.prepare(`INSERT INTO employee_experience(space,owner,source,root,id,kind,text,created)
    VALUES(?,?,?,?,?,?,?,?)`)
  const clear = db.prepare(`UPDATE employee_experience SET id=NULL,kind=NULL,text=NULL,created=NULL
    WHERE space=? AND owner=? AND source=?`)
  const remove = db.prepare(
    'DELETE FROM employee_experience WHERE space=? AND owner=? AND source=?',
  )

  function verify(space: string, owner: string, session: string) {
    check(
      id(space) && id(owner) && id(session) && identity.get(space, owner)?.id === session,
      '员工长期会话已变化，请刷新后重试。',
    )
  }
  function project(owner: string, session: string, { source, id, kind, text, created }: ExperienceRow) {
    return { id, owner, session, source, kind, text: validateExperienceText(text), created }
  }
  function list(space: string, owner: string, session: string) {
    verify(space, owner, session)
    return recent.all(space, owner, capacity).map((row) => project(owner, session, row))
  }
  function forgotten(space: string, owner: string, session: string) {
    verify(space, owner, session)
    return forgottenSources.all(space, owner, retainedTasks).map((row) => row.source)
  }
  function get(space: string, owner: string, session: string, key: string) {
    verify(space, owner, session)
    const row = id(key) && byId.get(space, owner, key)
    if (row) return project(owner, session, row)
  }
  function remember(space: string, owner: string, session: string, { source, root = source, text, kind }: ExperienceSave) {
    check(id(source) && id(root), '工作经验来源无效。')
    check(kind === 'manual' || kind === 'proposal', '工作经验类型无效。')
    validateExperienceText(text)
    return atomic(() => {
      verify(space, owner, session)
      check(!wasRemoved(space, root), '来源工作单已清除。')
      const previous = bySource.get(space, owner, source)
      if (previous) {
        check(previous.text !== null, '这条工作经验已遗忘。')
        check(
          previous.root === root && previous.text === text && previous.kind === kind,
          '同一任务只能确认一条工作经验。',
        )
        return project(owner, session, previous)
      }
      check((count.get(space, owner)?.n ?? capacity) < capacity, '已保留 12 条工作经验，请先遗忘不再使用的经验。')
      const key = randomUUID()
      const created = Date.now()
      insert.run(space, owner, source, root, key, kind, text, created)
      return { id: key, owner, session, source, kind, text, created }
    })
  }
  function forget(space: string, owner: string, session: string, key: string) {
    return atomic(() => {
      verify(space, owner, session)
      const row = id(key) && byId.get(space, owner, key)
      if (!row) return false
      const statement = wasRemoved(space, row.root) ? remove : clear
      statement.run(space, owner, row.source)
      return true
    })
  }
  return { list, get, remember, forget, forgotten }
}
