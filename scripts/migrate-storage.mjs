import { Worker, workerData, parentPort, isMainThread } from 'node:worker_threads'
import { once } from 'node:events'
import { leaseDatabases } from '../backend/dist/infrastructure/storage/postgres.js'
import { database } from '../backend/dist/infrastructure/storage/database.js'
import { storageMode } from '../backend/dist/infrastructure/storage/config.js'
import { importStorage } from './storage-import.mjs'

if (isMainThread) {
  let group, worker
  try {
    const [mode, directory, ...extra] = process.argv.slice(2)
    if (!['office', 'hosted'].includes(mode) || !directory || extra.length) throw Error()
    try {
      process.loadEnvFile('.env.local')
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    if (storageMode(process.env) !== 'postgres') throw Error()
    const domain = mode === 'office' ? 'cloud' : 'hosted'
    group = await leaseDatabases(process.env, [domain], () => worker?.terminate())
    const handle = group.handles[domain]
    worker = new Worker(new URL(import.meta.url), {
      env: {},
      workerData: { directory, only: mode === 'hosted', handle },
      transferList: [handle.port],
    })
    let report
    worker.on('message', (value) => {
      report = value
    })
    const [result] = await once(worker, 'exit')
    if (result || !report) throw Error()
    console.log('迁移已提交，按域列出表数和记录数。')
    console.table(report)
  } catch {
    console.error(
      '无法确认迁移成功，请核对备份、源表、目标空库和提交状态。用法见 docs/guides/postgres.md。',
    )
    process.exitCode = 1
  } finally {
    await worker?.terminate()
    await group?.close()
  }
} else {
  const { directory, only, handle } = workerData
  const db = database(handle, true)
  try {
    parentPort.postMessage(importStorage(db, directory, only))
  } finally {
    db.close()
  }
}
