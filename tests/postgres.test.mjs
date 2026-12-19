import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import { database } from '../backend/dist/infrastructure/storage/database.js'
import { leaseDatabases } from '../backend/dist/infrastructure/storage/postgres.js'
import { connectionOptions, schemas } from '../backend/dist/infrastructure/storage/config.js'

const url = process.env.CONSORS_TEST_DATABASE_URL
if (isMainThread) {
  for (const domain of ['employees', 'duty', 'hosted', 'cloud']) {
    test(
      'PG · ' + domain,
      { skip: !url && '需要独立临时 CONSORS_TEST_DATABASE_URL', timeout: 60000 },
      async () => {
        const prefix = 'test_' + randomBytes(10).toString('hex') + '_'
        const env = { CONSORS_DATABASE_URL: url }
        let failed = false
        const bundle = await leaseDatabases(
          env,
          [domain],
          () => {
            failed = true
          },
          prefix,
        )
        const handle = bundle.handles[domain]
        const worker = new Worker(new URL(import.meta.url), {
          workerData: { domain, handle, prefix },
          env: {},
          transferList: [handle.port],
        })
        try {
          const [code] = await once(worker, 'exit')
          assert.equal(code, 0)
          assert.equal(failed, false)
        } finally {
          await worker.terminate()
          await bundle.close()
          const { Client } = (await import('pg')).default
          const client = new Client(connectionOptions(env))
          await client.connect()
          try {
            for (const key of domain === 'cloud' ? ['cloud', 'employees', 'duty'] : [domain])
              await client.query('DROP SCHEMA IF EXISTS ' + prefix + schemas[key] + ' CASCADE')
          } finally {
            await client.end()
          }
        }
      },
    )
  }
} else {
  const { handle, domain } = workerData
  if (domain === 'cloud') {
    const db = database(handle, true)
    try {
      const { verifyTransfer } = await import('./transfer-storage.mjs')
      await verifyTransfer(db, workerData.prefix, () => database(handle))
    } finally {
      db.close()
    }
  } else {
    const db = database(handle)
    try {
      db.migrate('probe', 1, () => db.exec('CREATE TABLE probe(id bigint PRIMARY KEY)'))
      db.migrate('probe', 1, () => assert.fail('迁移重复执行'))
      assert.throws(
        () =>
          db.migrate('probe', 2, () => {
            db.prepare('INSERT INTO probe VALUES(?)').run(1900000000000)
            throw Error('中断')
          }),
        /中断/,
      )
      assert.equal(db.prepare('SELECT count(*) AS n FROM probe').get().n, 0)
      db.migrate('probe', 2, () => db.exec('DROP TABLE probe'))
      assert.throws(() => db.migrate('probe', 1, () => {}), /版本/)
      if (domain === 'employees')
        await (await import('./employee-postgres.test.mjs')).verifyEmployee(db)
      if (domain === 'duty') await (await import('./duty-postgres.test.mjs')).verifyDuty(db)
      if (domain === 'hosted')
        await (await import('./organization-postgres.test.mjs')).verifyOrganization(db)
    } finally {
      db.close()
    }
  }
}
