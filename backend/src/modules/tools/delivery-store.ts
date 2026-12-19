import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { DeliveryRepository, DeliveryState, Reservation } from './application/delivery.ts'

export class SqliteDeliveries implements DeliveryRepository {
  readonly #directory: string

  constructor(directory: string) {
    this.#directory = directory
  }

  #open() {
    const directory = this.#directory
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (!lstatSync(directory).isDirectory()) throw Error()
    const path = join(directory, 'apps.sqlite')
    const file = lstatSync(path, { throwIfNoEntry: false })
    if (file && !file.isFile()) throw Error()
    return new DatabaseSync(path)
  }

  // Close SQLite before crossing the network. A crash at any point after
  // INSERT leaves the operation uncertain and prevents another submission.
  reserve(id: string): Reservation {
    let db: DatabaseSync | undefined
    try {
      db = this.#open()
      db.exec(`CREATE TABLE IF NOT EXISTS deliveries (
        digest TEXT PRIMARY KEY, state TEXT NOT NULL, created INTEGER NOT NULL
      )`)
      const first = db
        .prepare("INSERT OR IGNORE INTO deliveries VALUES (?, 'unknown', ?)")
        .run(id, Date.now())
      if (!first.changes) {
        const old = db.prepare('SELECT state FROM deliveries WHERE digest=?').get(id)
        return { duplicate: old?.state === 'sent' ? 'sent' : 'unknown' }
      }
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
