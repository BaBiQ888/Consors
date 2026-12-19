import { transaction } from './transaction.mjs'
import { MiB } from '../domain/cloud.mjs'
const historyDepth = 8
const historyCapacity = 64 * MiB

export function snapshotStore(db) {
  // Keep a bounded, account-scoped undo history only on confirmed updates.
  // Its quota is independent of the active snapshots. Eviction and the new
  // snapshot share the same transaction, including the version check.
  function archive(owner, id, version) {
    db.prepare(
      `INSERT INTO cloud_history(owner,id,version,device,name,updated,bytes,raw)
      SELECT owner,id,version,device,name,updated,bytes,raw
      FROM cloud_snapshots LEFT JOIN cloud_writers USING(id)
      WHERE owner=? AND id=?`,
    ).run(owner, id)
    db.prepare('DELETE FROM cloud_history WHERE owner=? AND id=? AND version<=?').run(
      owner,
      id,
      version - historyDepth,
    )
    db.prepare(
      `DELETE FROM cloud_history WHERE rowid IN (
      SELECT pos FROM (
        SELECT rowid AS pos, sum(bytes) OVER (ORDER BY rowid DESC) AS total
        FROM cloud_history WHERE owner=?
      ) AS ranked WHERE total>?
    )`,
    ).run(owner, historyCapacity)
  }

  return {
    write: (work) => transaction(db, work),
    current: (owner, id) =>
      db.prepare('SELECT version,bytes FROM cloud_snapshots WHERE owner=? AND id=?').get(owner, id),
    totals(owner) {
      return db
        .prepare(
          'SELECT count(*) AS count, coalesce(sum(bytes),0) AS bytes FROM cloud_snapshots WHERE owner=?',
        )
        .get(owner)
    },
    save({ owner, id, base, name, version, updated, bytes, raw, retain, device }) {
      if (base === 0) {
        db.prepare('INSERT INTO cloud_snapshots(owner,id,name,version,updated,bytes,raw) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          owner,
          id,
          name,
          version,
          updated,
          bytes,
          raw,
        )
      } else {
        if (retain) archive(owner, id, base)
        const changed = db
          .prepare(
            `UPDATE cloud_snapshots SET name=?, version=?, updated=?, bytes=?, raw=?
          WHERE owner=? AND id=? AND version=?`,
          )
          .run(name, version, updated, bytes, raw, owner, id, base)

        if (!changed.changes) return false
      }
      db.prepare(
        `INSERT INTO cloud_writers(id,device) VALUES(?,?)
        ON CONFLICT(id) DO UPDATE SET device=excluded.device`,
      ).run(id, device)

      return true
    },
    list(owner) {
      return db
        .prepare(
          `SELECT id,name,version,updated,bytes,device FROM cloud_snapshots LEFT JOIN cloud_writers USING(id)
          WHERE owner=? ORDER BY updated DESC,cloud_snapshots.rowid DESC`,
        )
        .all(owner)
    },
    history(owner, id) {
      return db
        .prepare(
          `SELECT id,name,version,updated,bytes,device FROM cloud_history
          WHERE owner=? AND id=? ORDER BY version DESC`,
        )
        .all(owner, id)
    },
    revision(owner, id, version) {
      return db
        .prepare(
          `SELECT id,name,version,updated,bytes,device,raw FROM cloud_history
          WHERE owner=? AND id=? AND version=?`,
        )
        .get(owner, id, version)
    },
    pull(owner, id) {
      return db
        .prepare(
          `SELECT id,name,version,updated,bytes,raw,device FROM cloud_snapshots LEFT JOIN cloud_writers USING(id)
          WHERE owner=? AND id=?`,
        )
        .get(owner, id)
    },
  }
}
