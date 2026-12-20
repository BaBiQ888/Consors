import { randomBytes } from 'node:crypto'
import { closeSync, lstatSync, openSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { KnowledgeAdmin, KnowledgeReader, Scope } from '../application/catalog.ts'
import { passages, rank, validBody, type Source } from '../domain/retrieval.ts'

const schema = 9801
const maxSources = 32

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('知识库不可用、已超限或版本已变化。')
}

function use<T>(path: string, write: boolean, run: (db: DatabaseSync) => T) {
  check(isAbsolute(path))
  if (write && !lstatSync(path, { throwIfNoEntry: false })) closeSync(openSync(path, 'wx', 0o600))
  const file = lstatSync(path)
  check(file.isFile() && file.nlink === 1 && (process.platform === 'win32' || (file.mode & 0o077) === 0))
  const db = new DatabaseSync(path, { readOnly: !write })
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=0')
    if (write) db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE')
    const version = db.prepare('PRAGMA user_version').get()?.user_version
    if (write && version === 0 && file.size === 0) {
      db.exec('PRAGMA user_version=' + schema)
      db.exec(
        'CREATE TABLE sources(' +
        'space TEXT, company TEXT, id TEXT, revision TEXT NOT NULL, project TEXT NOT NULL, version TEXT NOT NULL,' +
        'title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 80),' +
        'body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 4096),' +
        'PRIMARY KEY(space,company,id)) STRICT, WITHOUT ROWID;' +
        'CREATE TABLE readers(space TEXT, company TEXT, id TEXT, owner TEXT, session TEXT NOT NULL,' +
        'PRIMARY KEY(space,company,id,owner),' +
        'FOREIGN KEY(space,company,id) REFERENCES sources(space,company,id) ON DELETE CASCADE) STRICT, WITHOUT ROWID;' +
        'CREATE INDEX by_reader ON readers(space,company,owner,session,id)',
      )
    } else check(version === schema)
    const result = run(db)
    if (write) db.exec('COMMIT')
    return result
  } finally {
    // An exception closes and rolls back this operation's private connection.
    db.close()
  }
}

const nextRevision = () => randomBytes(16).toString('hex')
export function knowledgeAdmin(path: string): KnowledgeAdmin {
  return {
    list: ({ space, company }) => isAbsolute(path) && !lstatSync(path, { throwIfNoEntry: false }) ? [] : use(path, false, (db) => db.prepare(
      'SELECT s.id,s.title,s.revision,s.project,s.version,count(r.owner) AS readers FROM sources s ' +
      'LEFT JOIN readers r USING(space,company,id) WHERE s.space=? AND s.company=? GROUP BY s.id ORDER BY s.id LIMIT 32',
    ).all(space, company)),
    put: ({ space, company, id, expected, title, body, project, readers }) => use(path, true, (db) => {
      const key = [space, company, id]
      if (expected !== null) {
        check(db.prepare('DELETE FROM sources WHERE space=? AND company=? AND id=? AND revision=?')
          .run(...key, expected).changes === 1)
      } else {
        const count = db.prepare('SELECT count(*) n FROM sources WHERE space=? AND company=?').get(space, company)?.n
        check(typeof count === 'number' && count < maxSources)
        check(db.prepare('SELECT 1 FROM sources LIMIT 1 OFFSET 1023').get() === undefined)
      }
      const revision = nextRevision()
      db.prepare('INSERT INTO sources(space,company,id,revision,project,version,title,body) VALUES(?,?,?,?,?,?,?,?)')
        .run(...key, revision, project?.id ?? '', project?.version ?? '', title, body)
      const grant = db.prepare('INSERT INTO readers(space,company,id,owner,session) VALUES(?,?,?,?,?)')
      for (const { owner, session } of readers) grant.run(...key, owner, session)
      return { revision }
    }),
    remove: ({ space, company, id, expected }, erase) => use(path, true, (db) => {
      const predicate = ' WHERE space=? AND company=? AND id=?'
      const key = [space, company, id]
      const result = erase
        ? db.prepare('DELETE FROM sources' + predicate + ' AND revision=?').run(...key, expected)
        : db.prepare('UPDATE sources SET revision=?' + predicate + ' AND revision=?').run(nextRevision(), ...key, expected)
      check(result.changes === 1)
      if (!erase) db.prepare('DELETE FROM readers' + predicate).run(...key)
    }),
  }
}

const authorized =
  ' FROM readers r JOIN sources s USING(space,company,id)' +
  ' WHERE r.space=? AND r.company=? AND r.owner=? AND r.session=?' +
  " AND ((s.project='' AND s.version='') OR (s.project=? AND s.version=?))"
const args = (s: Scope) => [s.space, s.company, s.owner, s.session, s.project?.id ?? '', s.project?.version ?? '']

function* sources(db: DatabaseSync, scope: Scope, filter?: { id: string; revision: string }): Generator<Source> {
  const rows = db.prepare('SELECT s.id,s.revision,s.title,s.body' + authorized +
    (filter ? ' AND s.id=? AND s.revision=?' : '') + ' ORDER BY r.id LIMIT 32')
  for (const { id, revision, title, body } of rows.iterate(...args(scope), ...(filter ? [filter.id, filter.revision] : []))) {
    check(typeof id === 'string' && typeof revision === 'string' && typeof title === 'string' && validBody(body))
    yield { id, revision, title, body }
  }
}

export function knowledgeReader(path: string): KnowledgeReader {
  return {
    available: (scope) => use(path, false, (db) =>
      !!db.prepare('SELECT 1' + authorized + ' LIMIT 1').get(...args(scope))),
    search: (scope, query) => use(path, false, (db) => rank(sources(db, scope), query).reranked[0]),
    locate: (scope, reference) => {
      const [, id, revision] = /^([a-zA-Z0-9_-]{1,128})@([a-f0-9]{32})#L\d{1,2}C\d{1,4}$/.exec(reference) ?? []
      if (!id || !revision) return
      return use(path, false, (db) => {
        for (const source of sources(db, scope, { id, revision }))
          for (const hit of passages(source)) if (hit.reference === reference) return hit
      })
    },
  }
}
