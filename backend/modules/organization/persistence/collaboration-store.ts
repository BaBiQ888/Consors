import type { Database } from '../../../infrastructure/storage/database.ts'
import type {
  CollaborationRepository,
  Order,
  WorkInvitation,
  WorkRole,
  WorkSummary,
  OrderDetails,
  NoticeEvent,
} from '../domain/collaboration.ts'
import { required, transaction } from './transaction.ts'

// M40 validates the current editor and revision inside its existing write transaction.
export function currentOrder(db: Database, actor: string, id: string) {
  return db
    .prepare<Order>(
      `SELECT w.*, m.role FROM co_work w JOIN co_members m
    ON m.work=w.id AND m.account=? WHERE w.id=?`,
    )
    .get(actor, id)
}

export function collaborationStore(db: Database): CollaborationRepository {
  if (db.dialect !== 'postgres')
    db.exec(`
    CREATE TABLE IF NOT EXISTS co_work(
      id TEXT PRIMARY KEY, creator TEXT NOT NULL REFERENCES cloud_users(id), title TEXT NOT NULL,
      goal TEXT NOT NULL, material TEXT NOT NULL, assignee TEXT REFERENCES cloud_users(id),
      state TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS co_created ON co_work(creator);
    CREATE TABLE IF NOT EXISTS co_members(
      work TEXT NOT NULL REFERENCES co_work(id) ON DELETE CASCADE, account TEXT NOT NULL REFERENCES cloud_users(id),
      role TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY(work,account)
    );
    CREATE INDEX IF NOT EXISTS co_access ON co_members(account);
    CREATE TABLE IF NOT EXISTS co_invites(
      id TEXT PRIMARY KEY, work TEXT NOT NULL REFERENCES co_work(id) ON DELETE CASCADE,
      target TEXT NOT NULL REFERENCES cloud_users(id), role TEXT NOT NULL, expires INTEGER NOT NULL,
      UNIQUE(work,target)
    );
    CREATE INDEX IF NOT EXISTS co_inbox ON co_invites(target);
    CREATE TABLE IF NOT EXISTS co_events(
      work TEXT NOT NULL REFERENCES co_work(id) ON DELETE CASCADE, version INTEGER NOT NULL,
      at INTEGER NOT NULL, op TEXT NOT NULL, author TEXT NOT NULL REFERENCES cloud_users(id), note TEXT NOT NULL,
      PRIMARY KEY(work,version)
    );
    CREATE TABLE IF NOT EXISTS co_drafts(
      work TEXT NOT NULL REFERENCES co_work(id) ON DELETE CASCADE, revision INTEGER NOT NULL,
      at INTEGER NOT NULL, author TEXT NOT NULL REFERENCES cloud_users(id), body TEXT NOT NULL,
      PRIMARY KEY(work,revision)
    );
  `)
  const summary = `SELECT w.id,w.title,w.state,w.version,w.updated,w.revision,m.role,
    u.display AS creator,a.display AS assignee FROM co_members m JOIN co_work w ON w.id=m.work
    JOIN cloud_users u ON u.id=w.creator LEFT JOIN cloud_users a ON a.id=w.assignee WHERE m.account=?`
  return {
    run: (work, readOnly) => transaction(db, work, { readOnly }),
    current: (actor, id) => currentOrder(db, actor, id),
    inbox: (actor, now) =>
      db
        .prepare<WorkInvitation>(
          `SELECT i.id,i.role,i.expires,u.display AS creator
    FROM co_invites i JOIN co_work w ON i.work=w.id JOIN cloud_users u ON w.creator=u.id
    WHERE i.target=? AND i.expires>? ORDER BY i.expires DESC`,
        )
        .all(actor, now),
    items: (actor) =>
      db.prepare<WorkSummary>(summary + ' ORDER BY w.updated DESC,w.rowid DESC').all(actor),
    summary: (actor, id) =>
      required(db.prepare<WorkSummary>(summary + ' AND w.id=?').get(actor, id)),
    members: (id) =>
      db
        .prepare<OrderDetails['members'][number]>(
          `SELECT u.display AS username, m.role FROM co_members m
      JOIN cloud_users u ON m.account=u.id WHERE work=? ORDER BY m.since`,
        )
        .all(id),
    pending: (id, now) =>
      db
        .prepare<OrderDetails['pending'][number]>(
          `SELECT i.id,u.display AS username,i.expires,i.role
      FROM co_invites i JOIN cloud_users u ON u.id=i.target WHERE i.work=? AND expires>? ORDER BY i.expires`,
        )
        .all(id, now),
    history: (id) =>
      db
        .prepare<OrderDetails['history'][number]>(
          `SELECT u.display AS username, e.version,e.at,e.op,e.note FROM co_events e
      JOIN cloud_users u ON u.id=e.author WHERE e.work=? ORDER BY version DESC`,
        )
        .all(id),
    drafts: (id) =>
      db
        .prepare<OrderDetails['drafts'][number]>(
          `SELECT u.display AS username,d.at,d.revision,d.body FROM co_drafts d
      JOIN cloud_users u ON u.id=d.author WHERE d.work=? ORDER BY revision DESC`,
        )
        .all(id),
    events: (actor) =>
      db
        .prepare<NoticeEvent>(
          `SELECT e.work,e.version,e.at,e.op,m.role,w.assignee,w.state,
      NOT EXISTS (SELECT 1 FROM co_events n WHERE n.work=e.work AND n.version>e.version
        AND n.op IN ('assign','submit','return','approve')) AS latest
      FROM co_events e
      JOIN co_members m ON m.work=e.work AND m.account=? AND e.version>=m.since
      JOIN co_work w ON w.id=e.work WHERE e.author<>? AND e.op NOT IN ('invite','cancelInvite','create')
      ORDER BY e.at DESC,e.rowid DESC LIMIT 64`,
        )
        .all(actor, actor),
    record(id, version, actor, op, note, at) {
      db.prepare('INSERT INTO co_events(work,version,at,op,author,note) VALUES(?,?,?,?,?,?)').run(
        id,
        version,
        at,
        op,
        actor,
        note,
      )
      db.prepare('DELETE FROM co_events WHERE work=? AND version<=?').run(id, version - 80)
    },
    participations: (actor) =>
      required(
        db
          .prepare<{ n: number }>('SELECT COUNT(*) AS n FROM co_members WHERE account=?')
          .get(actor),
      ).n,
    user: (key) =>
      db
        .prepare<{ id: string; display: string }>(
          'SELECT id,display FROM cloud_users WHERE account=?',
        )
        .get(key),
    expire(now) {
      db.prepare('DELETE FROM co_invites WHERE expires<=?').run(now)
    },
    created: (actor) =>
      required(
        db.prepare<{ n: number }>('SELECT COUNT(*) AS n FROM co_work WHERE creator=?').get(actor),
      ).n,
    create(code, actor, title, goal, material, now) {
      db.prepare(
        `INSERT INTO co_work(id,creator,title,goal,material,state,version,updated)
        VALUES(?,?,?,?,?,'open',1,?)`,
      ).run(code, actor, title, goal, material, now)
      db.prepare("INSERT INTO co_members VALUES(?,?,'owner',1)").run(code, actor)
    },
    invitation: (id, actor, now) =>
      db
        .prepare<{ work: string; role: 'editor' | 'viewer' }>(
          'SELECT * FROM co_invites WHERE id=? AND target=? AND expires>?',
        )
        .get(id, actor, now),
    decide(id) {
      db.prepare('DELETE FROM co_invites WHERE id=?').run(id)
    },
    status: (id) =>
      db
        .prepare<Pick<WorkSummary, 'version' | 'state'>>(
          'SELECT version,state FROM co_work WHERE id=?',
        )
        .get(id),
    join(id, actor, role, version, now) {
      db.prepare('INSERT INTO co_members VALUES(?,?,?,?)').run(id, actor, role, version)
      db.prepare('UPDATE co_work SET version=?,updated=? WHERE id=?').run(version, now, id)
    },
    remove(id) {
      db.prepare('DELETE FROM co_work WHERE id=?').run(id)
    },
    member: (id, target) =>
      db
        .prepare<{ role: WorkRole }>('SELECT role FROM co_members WHERE work=? AND account=?')
        .get(id, target),
    invited: (id, target) =>
      !!db.prepare('SELECT 1 FROM co_invites WHERE work=? AND target=?').get(id, target),
    size: (id) =>
      required(
        db
          .prepare<{ n: number }>(
            `SELECT (SELECT COUNT(*) FROM co_members WHERE work=?) +
        (SELECT COUNT(*) FROM co_invites WHERE work=?) AS n`,
          )
          .get(id, id),
      ).n,
    invitationCount: (target) =>
      required(
        db
          .prepare<{ n: number }>('SELECT COUNT(*) AS n FROM co_invites WHERE target=?')
          .get(target),
      ).n,
    invite(invitation, id, target, role, expires) {
      db.prepare('INSERT INTO co_invites VALUES(?,?,?,?,?)').run(
        invitation,
        id,
        target,
        role,
        expires,
      )
    },
    cancel: (id, invitation) =>
      !!db.prepare('DELETE FROM co_invites WHERE work=? AND id=?').run(id, invitation).changes,
    revoke(id, member) {
      db.prepare('DELETE FROM co_members WHERE work=? AND account=?').run(id, member)
    },
    submit(id, revision, now, actor, body) {
      db.prepare('INSERT INTO co_drafts VALUES(?,?,?,?,?)').run(id, revision, now, actor, body)
      db.prepare('DELETE FROM co_drafts WHERE work=? AND revision<=?').run(id, revision - 8)
    },
    clearInvites(id) {
      db.prepare('DELETE FROM co_invites WHERE work=?').run(id)
    },
    save: (row, now) =>
      db
        .prepare(
          `UPDATE co_work SET version=?,updated=?,state=?,assignee=?,revision=?
      WHERE id=? AND version=?`,
        )
        .run(row.version + 1, now, row.state, row.assignee, row.revision, row.id, row.version)
        .changes === 1,
  }
}
