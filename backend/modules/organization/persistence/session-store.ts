import type { Database } from '../../../infrastructure/storage/database.ts'
import type { SessionRepository, Connection, SessionUser } from '../domain/cloud.ts'
import { required, transaction } from './transaction.ts'
export function sessionStore(db: Database): SessionRepository {
  return {
    write: (work) => transaction(db, work),
    attempts(hash, now) {
      db.prepare('DELETE FROM cloud_attempts WHERE at <= ?').run(now - 60000)
      const { total, own } = required(
        db
          .prepare<{ total: number; own: number }>(
            'SELECT count(*) AS total, count(*) FILTER (WHERE account=?) AS own FROM cloud_attempts',
          )
          .get(hash),
      )

      return { total, own }
    },
    remember(hash, now) {
      db.prepare('INSERT INTO cloud_attempts(account, at) VALUES (?, ?)').run(hash, now)
    },
    user: (key) => db.prepare<SessionUser>('SELECT * FROM cloud_users WHERE account=?').get(key),
    register(owner, key, display, salt, verifier) {
      return (
        db
          .prepare('INSERT INTO cloud_users VALUES (?, ?, ?, ?, ?) ON CONFLICT(account) DO NOTHING')
          .run(owner, key, display, salt, verifier).changes === 1
      )
    },
    issue(owner, hash, now, expires, handle, device) {
      db.prepare('DELETE FROM cloud_sessions WHERE expires<=?').run(now)
      db.prepare(
        `DELETE FROM cloud_sessions WHERE rowid IN (
        SELECT rowid FROM cloud_sessions WHERE owner=? ORDER BY rowid DESC ${
          db.dialect === 'postgres' ? '' : 'LIMIT -1'
        } OFFSET 11
      )`,
      ).run(owner)
      db.prepare('INSERT INTO cloud_sessions(hashed,owner,expires) VALUES (?, ?, ?)').run(
        hash,
        owner,
        expires,
      )

      db.prepare('INSERT INTO cloud_devices VALUES (?,?,?)').run(hash, handle, device)
    },
    owner: (hash, now) =>
      db
        .prepare<{ owner: string }>('SELECT owner FROM cloud_sessions WHERE hashed=? AND expires>?')
        .get(hash, now)?.owner,
    connections(owner, hash, now) {
      return db
        .prepare<Connection>(
          `SELECT d.handle AS id, d.device, s.expires, s.hashed=? AS "current"
      FROM cloud_sessions s JOIN cloud_devices d USING(hashed)
      WHERE s.owner=? AND s.expires>? ORDER BY "current" DESC,s.rowid DESC`,
        )
        .all(hash, owner, now)
    },
    disconnect(owner, hash, handle, now) {
      return (
        db
          .prepare(
            `DELETE FROM cloud_sessions WHERE owner=? AND expires>? AND hashed<>?
          AND hashed=(SELECT hashed FROM cloud_devices WHERE handle=?)`,
          )
          .run(owner, now, hash, handle).changes === 1
      )
    },
    logout(hash) {
      db.prepare('DELETE FROM cloud_sessions WHERE hashed=?').run(hash)
    },
    device(hash) {
      return required(
        db
          .prepare<{ device: string | null }>('SELECT device FROM cloud_devices WHERE hashed=?')
          .get(hash),
      ).device
    },
  }
}
