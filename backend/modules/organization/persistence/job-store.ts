import type { Database } from '../../../infrastructure/storage/database.ts'
import type { Job, JobInput, JobRepository } from '../domain/jobs.ts'
import { required, transaction } from './transaction.ts'

const columns = 'id,title,goal,size,created,due,updated,status,work,revision'
const visible = "status <> 'deleted'"

export function jobStore(db: Database): JobRepository {
  if (db.dialect !== 'postgres')
    db.exec(`CREATE TABLE IF NOT EXISTS m40_jobs(
    owner TEXT NOT NULL REFERENCES cloud_users(id),
    id TEXT NOT NULL, signature TEXT, status TEXT NOT NULL,
    title TEXT, goal TEXT, input TEXT, size INTEGER, body TEXT,
    work TEXT, revision INTEGER,
    created INTEGER NOT NULL, due INTEGER NOT NULL, updated INTEGER NOT NULL,
    lease TEXT, until INTEGER, PRIMARY KEY(owner,id)
  );
  CREATE INDEX IF NOT EXISTS m40_due ON m40_jobs(status,due);
  CREATE INDEX IF NOT EXISTS m40_owner ON m40_jobs(owner,created);
  CREATE INDEX IF NOT EXISTS m40_deleted ON m40_jobs(updated) WHERE status='deleted';`)
  const detail = db.prepare<Job>(
    `SELECT ${columns},body FROM m40_jobs WHERE owner=? AND id=? AND ${visible}`,
  )
  const list = db.prepare<Job>(
    `SELECT ${columns} FROM m40_jobs WHERE owner=? AND ${visible} ORDER BY created DESC,rowid DESC`,
  )
  const ready = db.prepare<JobInput>(`
    UPDATE m40_jobs SET status='running',lease=?,until=?,updated=?
    WHERE rowid=(SELECT rowid FROM m40_jobs
      WHERE (status='queued' AND due<=?) OR (status='running' AND until<=?)
      ORDER BY due,rowid LIMIT 1${db.dialect === 'postgres' ? ' FOR UPDATE SKIP LOCKED' : ''})
    RETURNING owner,id,title,goal,input`)
  const finish = db.prepare(`UPDATE m40_jobs SET status=?,body=?,updated=?,lease=NULL,until=NULL,input=NULL
    WHERE owner=? AND id=? AND status='running' AND lease=?`)
  const unclaim = db.prepare(`UPDATE m40_jobs SET status='queued',lease=NULL,until=NULL
    WHERE owner=? AND id=? AND status='running' AND lease=?`)

  return {
    write: (work) => transaction(db, work),
    detail: (owner, id) => detail.get(owner, id),
    list: (owner) => list.all(owner),
    prior: (owner, id) =>
      db
        .prepare<{ signature: string | null }>(
          'SELECT signature FROM m40_jobs WHERE owner=? AND id=?',
        )
        .get(owner, id),
    quota: (owner, since) =>
      required(
        db
          .prepare<{ pending: number; kept: number; daily: number }>(
            `SELECT
          count(*) FILTER (WHERE status IN ('queued','running')) AS pending,
          count(*) FILTER (WHERE ${visible}) AS kept,
          count(*) FILTER (WHERE created>?) AS daily
          FROM m40_jobs WHERE owner=?`,
          )
          .get(since, owner),
      ),
    add({ owner, id, signature, title, goal, input: text, ref, created, due }) {
      db.prepare(
        `INSERT INTO m40_jobs(owner,id,signature,status,title,goal,input,size,work,revision,created,due,updated)
          VALUES(?,?,?,'queued',?,?,?,?,?,?,?,?,?)`,
      ).run(
        owner,
        id,
        signature,
        title,
        goal,
        text,
        text.length,
        ref?.id ?? null,
        ref?.version ?? null,
        created,
        due,
        created,
      )
    },
    stop: (owner, id, now) =>
      db
        .prepare(
          `UPDATE m40_jobs SET status='stopped', input=NULL,lease=NULL,until=NULL,updated=?
           WHERE owner=? AND id=? AND status IN ('queued','running')`,
        )
        .run(now, owner, id).changes === 1,
    remove: (owner, id, now) =>
      db
        .prepare(
          `UPDATE m40_jobs SET status='deleted',title=NULL,goal=NULL,work=NULL,revision=NULL,
         input=NULL,size=NULL,body=NULL,signature=NULL,updated=?
         WHERE owner=? AND id=? AND status IN ('done','failed','stopped')`,
        )
        .run(now, owner, id).changes === 1,
    purge(through) {
      db.prepare("DELETE FROM m40_jobs WHERE status='deleted' AND updated<=?").run(through)
    },
    claim: (lease, until, now) => ready.get(lease, until, now, now, now),
    finish(owner, id, lease, body, now) {
      finish.run(body ? 'done' : 'failed', body, now, owner, id, lease)
    },
    unclaim(owner, id, lease) {
      unclaim.run(owner, id, lease)
    },
    notifications: (owner) =>
      db
        .prepare<Pick<Job, 'id' | 'status' | 'updated'>>(
          `SELECT id,status,updated FROM m40_jobs
      WHERE owner=? AND status IN ('done','failed','stopped') ORDER BY updated DESC,rowid DESC LIMIT 80`,
        )
        .all(owner),
  }
}
