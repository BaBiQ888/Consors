import { createHash } from 'node:crypto'
import { apply, applyDirectory, parseArchive, quota } from '../../generated/workspace.mjs'

const capacity = 128 * 1024 * 1024
const archiveLimit = (quota.bytes * quota.versions + 1024) * quota.spaces
const digest = (text) => createHash('sha256').update(text).digest('hex')
const size = (value) => Buffer.byteLength(JSON.stringify(value))
export class WorkspaceError extends Error {}

// A saved script may have exactly the same bytes as a virtual file. Check
// both kinds of reference before releasing the last copy in this scope.
function collect(table, column) {
  return `CREATE TRIGGER collect_${table} AFTER DELETE ON ${table} WHEN OLD.${column} IS NOT NULL BEGIN
    DELETE FROM workspace_blobs WHERE scope=OLD.scope AND digest=OLD.${column}
      AND NOT EXISTS(SELECT 1 FROM workspace_files WHERE scope=OLD.scope AND digest=OLD.${column})
      AND NOT EXISTS(SELECT 1 FROM workspace_pages WHERE scope=OLD.scope AND program=OLD.${column});
  END;`
}

function initialize(db) {
  db.exec(
    'PRAGMA busy_timeout=1500; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; PRAGMA foreign_keys=ON;',
  )
  const version = () => db.prepare('PRAGMA user_version').get().user_version
  if (version() === 2) return
  db.exec('BEGIN IMMEDIATE')
  if ([0, 1].includes(version())) {
    // Rename rather than copy large archives. The read-only view prevents an
    // older server from silently overwriting a scope that has already migrated.
    db.exec(`
      CREATE TABLE IF NOT EXISTS storage(scope TEXT PRIMARY KEY, body TEXT NOT NULL);
      ALTER TABLE storage RENAME TO workspace_legacy;
      CREATE TABLE workspace_scopes(scope TEXT PRIMARY KEY, bytes INTEGER NOT NULL CHECK(bytes>=0)) STRICT, WITHOUT ROWID;
      CREATE VIEW storage AS SELECT scope,body FROM workspace_legacy
        UNION ALL SELECT scope,'{"schema":2}' FROM workspace_scopes;
      CREATE TABLE workspace_meter(id INTEGER PRIMARY KEY CHECK(id=1), bytes INTEGER NOT NULL CHECK(bytes>=0)) STRICT;
      INSERT INTO workspace_meter SELECT 1,coalesce(sum(octet_length(body)),0) FROM workspace_legacy;
      CREATE TABLE workspace_books(
        scope TEXT NOT NULL REFERENCES workspace_scopes ON DELETE CASCADE,
        book TEXT NOT NULL, name TEXT NOT NULL, position INTEGER NOT NULL,
        PRIMARY KEY(scope,book), UNIQUE(scope,position)
      ) STRICT, WITHOUT ROWID;
      CREATE TABLE workspace_blobs(
        scope TEXT NOT NULL REFERENCES workspace_scopes ON DELETE CASCADE,
        digest TEXT NOT NULL, content TEXT NOT NULL CHECK(octet_length(content)<=64000),
        PRIMARY KEY(scope,digest)
      ) STRICT, WITHOUT ROWID;
      CREATE TABLE workspace_pages(
        scope TEXT NOT NULL, book TEXT NOT NULL, version INTEGER NOT NULL,
        time INTEGER NOT NULL, action TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND ${quota.bytes}),
        program TEXT,
        FOREIGN KEY(scope,program) REFERENCES workspace_blobs(scope,digest),
        PRIMARY KEY(scope,book,version),
        FOREIGN KEY(scope,book) REFERENCES workspace_books ON DELETE CASCADE
      ) STRICT, WITHOUT ROWID;
      CREATE INDEX workspace_program_refs ON workspace_pages(scope,program) WHERE program IS NOT NULL;
      CREATE TABLE workspace_files(
        scope TEXT NOT NULL, book TEXT NOT NULL, version INTEGER NOT NULL,
        position INTEGER NOT NULL CHECK(position BETWEEN 0 AND ${quota.files - 1}),
        name TEXT NOT NULL COLLATE NOCASE, kind TEXT NOT NULL, run TEXT NOT NULL, digest TEXT NOT NULL,
        PRIMARY KEY(scope,book,version,position), UNIQUE(scope,book,version,name),
        FOREIGN KEY(scope,book,version) REFERENCES workspace_pages ON DELETE CASCADE,
        FOREIGN KEY(scope,digest) REFERENCES workspace_blobs
      ) STRICT, WITHOUT ROWID;
      CREATE INDEX workspace_refs ON workspace_files(scope,digest);
      ${collect('workspace_files', 'digest')}
      ${collect('workspace_pages', 'program')}
      PRAGMA user_version=2;
    `)
  }
  if (version() !== 2) throw Error()
  db.exec('COMMIT')
}

function readDirectory(db, scope) {
  const books = db
    .prepare('SELECT book AS id,name FROM workspace_books WHERE scope=? ORDER BY position LIMIT ?')
    .all(scope, quota.spaces + 1)
  const byId = new Map()
  for (const book of books) {
    book.pages = []
    byId.set(book.id, book.pages)
  }
  // Both this query and the body lookup are bounded. Avoid a live SQLite
  // iterator retaining a statement across JS allocation or validation.
  for (const { book, ...page } of db
    .prepare(
      'SELECT book,version,time,action FROM workspace_pages WHERE scope=? ORDER BY book DESC,version DESC LIMIT ?',
    )
    .all(scope, quota.spaces * quota.versions + 1)) {
    byId.get(book).push(page)
  }
  return { schema: 1, books }
}

function readPage(db, scope, book, version, verified) {
  const args = [scope, book, version.version]
  const row = db
    .prepare('SELECT program,bytes FROM workspace_pages WHERE scope=? AND book=? AND version=?')
    .get(...args)
  const refs = db
    .prepare(
      `SELECT name,kind,run,digest FROM workspace_files
       WHERE scope=? AND book=? AND version=? ORDER BY position LIMIT ?`,
    )
    .all(...args, quota.files + 1)
  if (!row || refs.length > quota.files) throw Error()

  // Bind only the selected page's references. Even when a script and several
  // files share a body, each named file still goes through page validation.
  const hashes = new Set(refs.map((ref) => ref.digest))
  if (row.program !== null) hashes.add(row.program)
  const bodies = new Map()
  if (hashes.size) {
    const slots = Array(hashes.size).fill('?').join(',')
    for (const { digest: hash, content } of db
      .prepare(`SELECT digest,content FROM workspace_blobs WHERE scope=? AND digest IN (${slots})`)
      .all(scope, ...hashes)) {
      if (digest(content) !== hash) throw Error()
      bodies.set(hash, content)
      verified.set(content, hash)
    }
    if (bodies.size !== hashes.size) throw Error()
  }
  const files = refs.map(({ name, kind, run, digest }) => ({ name, text: bodies.get(digest), kind, run }))
  const program = row.program === null ? null : JSON.parse(bodies.get(row.program))
  const page = { ...version, program, files }
  if (size(page) !== row.bytes) throw Error()
  return page
}

function pageWriter(db, scope, verified) {
  const blob = db.prepare(
    'INSERT INTO workspace_blobs VALUES(?,?,?) ON CONFLICT(scope,digest) DO NOTHING',
  )
  const matches = db.prepare(
    'SELECT 1 FROM workspace_blobs WHERE scope=? AND digest=? AND content=?',
  )
  const insert = db.prepare('INSERT INTO workspace_pages VALUES(?,?,?,?,?,?,?)')
  const file = db.prepare('INSERT INTO workspace_files VALUES(?,?,?,?,?,?,?,?)')
  function store(text) {
    // Matching the full string avoids hashing and rebinding unchanged bytes.
    // This transaction appends every new reference before pruning old pages.
    const existing = verified.get(text)
    if (existing !== undefined) return existing
    const hash = digest(text)
    if (!blob.run(scope, hash, text).changes && !matches.get(scope, hash, text))
      throw new WorkspaceError('工作区存档无法验证，已保留原数据。')
    verified.set(text, hash)
    return hash
  }
  return function append(book, page) {
    const { version, time, action, program, files } = page
    insert.run(
      scope,
      book,
      version,
      time,
      action,
      size(page),
      program === null ? null : store(JSON.stringify(program)),
    )
    files.forEach(({ name, kind, run, text }, position) => {
      file.run(scope, book, version, position, name, kind, run, store(text))
    })
  }
}

function insertBook(db, scope, book, append) {
  db.prepare(
    `INSERT INTO workspace_books
      SELECT ?,?,?,coalesce(max(position)+1,0) FROM workspace_books WHERE scope=?`,
  ).run(scope, book.id, book.name, scope)
  for (const page of book.pages) append(book.id, page)
}

function persist(db, scope, all, command, previous, verified) {
  const append = pageWriter(db, scope, verified)
  if (!previous) {
    db.prepare('INSERT INTO workspace_scopes VALUES(?,0)').run(scope)
    for (const book of all.books) insertBook(db, scope, book, append)
  } else {
    const book = all.books.find((b) => b.id === command.id)
    if (!book) {
      db.prepare('DELETE FROM workspace_books WHERE scope=? AND book=?').run(scope, command.id)
    } else if (command.action === 'create') {
      insertBook(db, scope, book, append)
    } else {
      append(book.id, book.pages[0])
      db.prepare('DELETE FROM workspace_pages WHERE scope=? AND book=? AND version<?').run(
        scope,
        book.id,
        book.pages.at(-1).version,
      )
    }
  }
  // Count serialized page bytes plus each separator inside the page arrays.
  const skeleton = { schema: 1, books: all.books.map(({ id, name }) => ({ id, name, pages: [] })) }
  const { payload } = db
    .prepare('SELECT sum(bytes+1) AS payload FROM workspace_pages WHERE scope=?')
    .get(scope)
  const bytes = size(skeleton) + payload - all.books.length
  db.prepare('UPDATE workspace_scopes SET bytes=? WHERE scope=?').run(bytes, scope)
  return bytes
}

export function accessWorkspace(db, scope, command, signal) {
  initialize(db)
  const legacy = db.prepare(
    'SELECT octet_length(body) AS bytes FROM workspace_legacy WHERE scope=?',
  )
  const write = command.action !== 'open'
  db.exec(write || legacy.get(scope) ? 'BEGIN IMMEDIATE' : 'BEGIN')
  const previous = db.prepare('SELECT bytes FROM workspace_scopes WHERE scope=?').get(scope)
  const old = previous ? null : legacy.get(scope)
  if (old && old.bytes > archiveLimit)
    throw new WorkspaceError('工作区存档超过容量，已保留原数据。请检查本机备份。')
  const raw = old
    ? db.prepare('SELECT body FROM workspace_legacy WHERE scope=?').get(scope).body
    : null
  // Transaction-local only. Bounded by one selected page or one legacy archive.
  const verified = new Map()
  let all, view
  try {
    all = previous ? readDirectory(db, scope) : parseArchive(raw)
    view = previous
      ? applyDirectory(all, command, (book, version) => readPage(db, scope, book, version, verified))
      : apply(all, command)
  } catch (error) {
    if (error.code === 'ERR_SQLITE_ERROR') throw error
    if (error instanceof SyntaxError || error instanceof TypeError)
      throw new WorkspaceError('工作区存档无法验证，已保留原数据。')
    throw new WorkspaceError(error.message || '工作区存档无法验证，已保留原数据。')
  }
  if (write || old) {
    const bytes = persist(db, scope, all, command, previous, verified)
    const delta = bytes - (previous?.bytes ?? old?.bytes ?? 0)
    const { bytes: total } = db
      .prepare('UPDATE workspace_meter SET bytes=bytes+? WHERE id=1 RETURNING bytes')
      .get(delta)
    if (total > capacity && delta > 0)
      throw new WorkspaceError('本机工作区总容量已达 128 MB，请先清理旧工作区。')
    if (old) db.prepare('DELETE FROM workspace_legacy WHERE scope=?').run(scope)
  }
  signal?.throwIfAborted()
  db.exec('COMMIT')
  return view
}
