import type { Database } from '../../../infrastructure/storage/database.ts'
import type { Inspection, InspectionRepository } from '../domain/inspection.ts'

export function inspectionStore(db: Database): InspectionRepository {
  if (db.dialect !== 'postgres')
    db.exec(`PRAGMA busy_timeout=3000;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS inspections(
      id TEXT PRIMARY KEY, version INTEGER NOT NULL, status TEXT NOT NULL, due INTEGER NOT NULL,
      payload TEXT, report TEXT, finished INTEGER
    );
    CREATE INDEX IF NOT EXISTS inspection_schedule ON inspections(due) WHERE status='queued';`)
  const read = db.prepare<Inspection>(
    'SELECT version,status,due,report,finished FROM inspections WHERE id=?',
  )
  const complete = db.prepare(
    "UPDATE inspections SET status='done',finished=?,report=?,payload=NULL WHERE id=? AND version=? AND status='queued'",
  )
  return {
    read: (id) => read.get(id),
    ready: (now) =>
      db
        .prepare<{ id: string; version: number; payload: string }>(
          "SELECT id,version,payload FROM inspections WHERE status='queued' AND due<=? ORDER BY due LIMIT 8",
        )
        .all(now),
    complete(id, version, now, text) {
      complete.run(now, text, id, version)
    },
    discardOlder(id, version) {
      db.prepare('DELETE FROM inspections WHERE id=? AND version<?').run(id, version)
    },
    queue(id, version, due, payload) {
      db.prepare(
        `INSERT INTO inspections(id,version,status,due,payload) VALUES(?,?,'queued',?,?)
        ON CONFLICT(id) DO UPDATE SET version=excluded.version,status='queued',due=excluded.due,
        payload=excluded.payload,report=NULL,finished=NULL
        WHERE inspections.version<excluded.version OR (inspections.version=excluded.version AND inspections.status='cancelled')`,
      ).run(id, version, due, payload)
    },
    cancel(id, version) {
      db.prepare(
        "UPDATE inspections SET status='cancelled',payload=NULL WHERE id=? AND version=? AND status='queued'",
      ).run(id, version)
    },
  }
}
