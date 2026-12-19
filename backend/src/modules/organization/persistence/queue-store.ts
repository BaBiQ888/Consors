import type { Database } from '../../../infrastructure/storage/database.ts'
import type {
  QueueRepository,
  ClaimedJob,
  JobInfo,
  StoredJob,
  UnfinishedJob,
  NodeInfo,
  ActiveNode,
} from '../domain/dispatch.ts'
import { required, transaction } from './transaction.ts'
export function queueStore(db: Database): QueueRepository {
  if (db.dialect !== 'postgres')
    db.exec(`CREATE TABLE IF NOT EXISTS m60_nodes(
    id TEXT PRIMARY KEY, tenant TEXT NOT NULL, issuer TEXT NOT NULL, name TEXT NOT NULL,
    token TEXT UNIQUE, seen INTEGER, revoked INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS m60_machine ON m60_nodes(tenant,revoked);
  CREATE UNIQUE INDEX IF NOT EXISTS m60_name ON m60_nodes(tenant,name) WHERE revoked=0;
  CREATE TABLE IF NOT EXISTS m60_jobs(
    id TEXT PRIMARY KEY, tenant TEXT NOT NULL, sender TEXT NOT NULL, request TEXT NOT NULL,
    signature TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, goal TEXT, input TEXT,
    output TEXT, status TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, node TEXT, lease TEXT, until INTEGER, deadline INTEGER, reason TEXT,
    UNIQUE(tenant,sender,request)
  );
  CREATE INDEX IF NOT EXISTS m60_queue ON m60_jobs(tenant,status,created);
  CREATE INDEX IF NOT EXISTS m60_recents ON m60_jobs(tenant,updated);
  CREATE UNIQUE INDEX IF NOT EXISTS m60_active ON m60_jobs(node) WHERE status='running';`)
  const terminate = db.prepare(`UPDATE m60_jobs SET status=?,updated=?,reason=?,input=NULL,goal=NULL,
    lease=NULL,until=NULL,deadline=NULL WHERE tenant=? AND id=? AND status IN ('running','queued')`)
  const release = db.prepare(`UPDATE m60_jobs SET status='queued',updated=?,reason=?,lease=NULL,
    until=NULL,deadline=NULL,node=NULL WHERE tenant=? AND id=? AND status='running'`)
  const invalidate = db.prepare(
    'UPDATE m60_nodes SET token=NULL,revoked=1 WHERE tenant=? AND id=? AND revoked=0',
  )
  const lookup = db.prepare<StoredJob>('SELECT * FROM m60_jobs WHERE tenant=? AND id=?')
  const first = db.prepare<{ id: string }>(
    "SELECT id FROM m60_jobs WHERE tenant=? AND status='queued' ORDER BY created,rowid LIMIT 1",
  )

  return {
    write(fn) {
      // The queue can be entered recursively during local execution, or from
      // an outer audit or membership transaction. Acquire a lock before reads.
      return transaction(
        db,
        () => {
          if (db.dialect !== 'postgres') db.exec('UPDATE m60_nodes SET seen=seen WHERE 0')
          return fn()
        },
        { savepoint: true },
      )
    },
    terminate: (status, now, reason, tenant, job) =>
      terminate.run(status, now, reason, tenant, job).changes,
    release: (now, reason, tenant, job) => release.run(now, reason, tenant, job).changes,
    invalidate: (tenant, node) => invalidate.run(tenant, node).changes,
    next: (tenant) => first.get(tenant)?.id ?? null,
    lookup: (tenant, id) => lookup.get(tenant, id),
    activeNodes: (tenant) =>
      db
        .prepare<ActiveNode>('SELECT id,issuer,name FROM m60_nodes WHERE tenant=? AND revoked=0')
        .all(tenant),
    unfinished(tenant) {
      return db
        .prepare<UnfinishedJob>(
          `SELECT j.id,j.sender,j.status,j.until,j.attempts,n.revoked FROM m60_jobs j
      LEFT JOIN m60_nodes n ON j.node=n.id AND j.tenant=n.tenant
      WHERE j.tenant=? AND j.status IN ('running','queued')`,
        )
        .all(tenant)
    },
    nodes(tenant) {
      return db
        .prepare<NodeInfo>(
          'SELECT id,name,seen,revoked FROM m60_nodes WHERE tenant=? ORDER BY revoked,rowid DESC LIMIT 64',
        )
        .all(tenant)
    },
    jobs(tenant) {
      return db
        .prepare<JobInfo>(
          `SELECT id,name,status,kind,created,updated,attempts,node,until,reason,output
            FROM m60_jobs WHERE tenant=? ORDER BY (status IN ('queued','running')) DESC,updated DESC,rowid DESC LIMIT 50`,
        )
        .all(tenant)
    },
    addNode(id, tenant, user, name, hash) {
      return required(
        db
          .prepare<NodeInfo>(
            'INSERT INTO m60_nodes(id,tenant,issuer,name,token) VALUES(?,?,?,?,?) RETURNING *',
          )
          .get(id, tenant, user, name, hash),
      )
    },
    retireLocal(tenant, job, machine) {
      db.prepare("UPDATE m60_jobs SET node='station',lease=NULL WHERE tenant=? AND id=?").run(
        tenant,
        job,
      )
      db.prepare('DELETE FROM m60_nodes WHERE tenant=? AND id=?').run(tenant, machine)
    },
    prior(tenant, user, requestId) {
      return db
        .prepare<StoredJob>('SELECT * FROM m60_jobs WHERE tenant=? AND sender=? AND request=?')
        .get(tenant, user, requestId)
    },
    usage(tenant, now) {
      return required(
        db
          .prepare<{ pending: number; daily: number }>(
            `SELECT count(*) FILTER (WHERE status IN ('running','queued')) AS pending,
          count(*) FILTER (WHERE created>?) AS daily FROM m60_jobs WHERE tenant=?`,
          )
          .get(now - 86400000, tenant),
      )
    },
    submit({ id, tenant, user, requestId, signature, name, kind, goal, input, now }) {
      return required(
        db
          .prepare<JobInfo>(
            `INSERT INTO m60_jobs(id,tenant,sender,request,signature,name,kind,goal,input,status,created,updated)
            VALUES(?,?,?,?,?,?,?,?,?,'queued',?,?) RETURNING *`,
          )
          .get(id, tenant, user, requestId, signature, name, kind, goal, input, now, now),
      )
    },
    node: (hash) =>
      db
        .prepare<{ id: string; tenant: string }>(
          'SELECT id,tenant FROM m60_nodes WHERE token=? AND revoked=0',
        )
        .get(hash),
    touch: (now, tenant, id) =>
      db
        .prepare('UPDATE m60_nodes SET seen=? WHERE tenant=? AND id=? AND revoked=0')
        .run(now, tenant, id).changes,
    busy: (tenant, node) =>
      !!db
        .prepare("SELECT 1 FROM m60_jobs WHERE tenant=? AND node=? AND status='running'")
        .get(tenant, node),
    claim(tenant, node, hash, until, deadline, now) {
      return db
        .prepare<ClaimedJob>(
          `UPDATE m60_jobs SET status='running',node=?,lease=?,until=?,deadline=?,updated=?,
          attempts=attempts+1,reason=NULL WHERE rowid=(SELECT rowid FROM m60_jobs WHERE tenant=? AND status='queued'
          ORDER BY created,rowid LIMIT 1${
            db.dialect === 'postgres' ? ' FOR UPDATE' : ''
          }) RETURNING id,name,kind,goal,input,until,attempts`,
        )
        .get(node, hash, until, deadline, now, tenant)
    },
    renew(tenant, id, now, until) {
      db.prepare('UPDATE m60_jobs SET updated=?,until=? WHERE tenant=? AND id=?').run(
        now,
        until,
        tenant,
        id,
      )
    },
    complete(tenant, id, text, now) {
      db.prepare(
        `UPDATE m60_jobs SET updated=?,status='done',output=?,input=NULL,goal=NULL,until=NULL,deadline=NULL WHERE tenant=? AND id=?`,
      ).run(now, text, tenant, id)
    },
  }
}
