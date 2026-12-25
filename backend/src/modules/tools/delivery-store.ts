import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { DeliveryRepository, DeliveryState, Reservation } from './application/delivery.ts'

export class SqliteDeliveries implements DeliveryRepository {
  readonly #directory: string
  readonly #space: string
  readonly #app: string

  constructor(directory: string, space: string, app = '') {
    this.#directory = directory
    this.#space = space
    this.#app = app
  }

  #open() {
    const directory = this.#directory
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (!lstatSync(directory).isDirectory()) throw Error()
    const path = join(directory, 'apps.sqlite')
    const file = lstatSync(path, { throwIfNoEntry: false })
    if (file && !file.isFile()) throw Error()
    const db = new DatabaseSync(path)
    try {
      // Legacy digests still block duplicates. They have no trustworthy space
      // metadata, so older rows never appear in a new client's history.
      db.exec(`CREATE TABLE IF NOT EXISTS deliveries (
        digest TEXT PRIMARY KEY, state TEXT NOT NULL, created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS delivery_scope (
        digest TEXT PRIMARY KEY REFERENCES deliveries(digest) ON DELETE CASCADE,
        space TEXT NOT NULL, app TEXT NOT NULL, created INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS delivery_scope_recent ON delivery_scope(space, created DESC)`)
      return db
    } catch (error) {
      db.close()
      throw error
    }
  }

  recent() {
    let db: DatabaseSync | undefined
    try {
      const folder = lstatSync(this.#directory, { throwIfNoEntry: false })
      if (!folder) return []
      if (!folder.isDirectory()) throw Error()
      const path = join(this.#directory, 'apps.sqlite')
      const file = lstatSync(path, { throwIfNoEntry: false })
      if (!file) return []
      if (!file.isFile()) throw Error()
      db = new DatabaseSync(path, { readOnly: true })
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='delivery_scope'").get())
        return []
      const rows = db.prepare(`SELECT substr(s.digest,1,12) AS receipt, s.app, s.created, d.state
        FROM delivery_scope s JOIN deliveries d ON s.digest=d.digest
        WHERE s.space=? ORDER BY s.created DESC LIMIT 20`).all(this.#space)
      return rows.map(({ receipt, app, created, state }) => {
        if (typeof receipt !== 'string' || !/^[a-f0-9]{12}$/.test(receipt) ||
            typeof app !== 'string' || !['feishu', 'wecom', 'outlook-mail', 'outlook-event'].includes(app) ||
            typeof created !== 'number' || !Number.isSafeInteger(created) ||
            (state !== 'sent' && state !== 'unknown')) throw Error('应用回执异常。')
        return { receipt, app, created, state }
      })
    } catch {
      throw Error('无法核对本机发送记录，请检查本机服务。')
    } finally {
      db?.close()
    }
  }

  // Close SQLite before crossing the network. A crash at any point after
  // INSERT leaves the operation uncertain and prevents another submission.
  reserve(id: string): Reservation {
    let db: DatabaseSync | undefined
    try {
      db = this.#open()
      db.exec('BEGIN IMMEDIATE')
      const created = Date.now()
      const first = db
        .prepare("INSERT OR IGNORE INTO deliveries VALUES (?, 'unknown', ?)")
        .run(id, created)
      if (!first.changes) {
        const old = db.prepare('SELECT state FROM deliveries WHERE digest=?').get(id)
        db.exec('COMMIT')
        return { duplicate: old?.state === 'sent' ? 'sent' : 'unknown' }
      }
      db.prepare('INSERT OR REPLACE INTO delivery_scope(digest,space,app,created) VALUES (?,?,?,?)')
        .run(id, this.#space, this.#app, created)
      db.exec('COMMIT')
      let finished = false
      return {
        finish: (result: DeliveryState) => {
          if (finished) return
          finished = true
          if (result === 'unknown') return
          const connection = this.#open()
          try {
            const sql = result === 'sent'
              ? "UPDATE deliveries SET state='sent' WHERE digest=? AND state='unknown'"
              : "DELETE FROM deliveries WHERE digest=? AND state='unknown'"
            if (!connection.prepare(sql).run(id).changes) throw Error()
          } finally {
            connection.close()
          }
        },
      }
    } catch {
      throw Error('无法写入本机发送记录，未发送。请检查磁盘和目录权限。')
    } finally {
      db?.close()
    }
  }
}
