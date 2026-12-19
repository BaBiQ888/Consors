import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { DeliveryRepository, DeliveryState, Reservation } from './application/delivery.ts'

export class SqliteDeliveries implements DeliveryRepository {
  readonly #directory: string

  constructor(directory: string) {
    this.#directory = directory
  }

  // Reserve *before* starting the POST. The durable default remains uncertain
  // even if the process crashes or the database cannot be updated afterwards.
  reserve(id: string): Reservation {
    const directory = this.#directory
    let db: DatabaseSync | undefined
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      if (!lstatSync(directory).isDirectory()) throw Error()
      const path = join(directory, 'apps.sqlite')
      const file = lstatSync(path, { throwIfNoEntry: false })
      if (file && !file.isFile()) throw Error()
      db = new DatabaseSync(path)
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
      const connection = db
      db = undefined
      return {
        finish(result: DeliveryState) {
          try {
            if (result === 'sent') {
              connection.prepare("UPDATE deliveries SET state='sent' WHERE digest=?").run(id)
            }
            if (result === 'refused') {
              connection.prepare('DELETE FROM deliveries WHERE digest=?').run(id)
            }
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
