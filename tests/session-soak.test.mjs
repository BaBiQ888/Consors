import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { getEventListeners } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { sessionSoak } from '../scripts/session-soak.mjs'

test('员工会话持续检查 · 真实临时数据库、重复事件、排队取消和退出清理', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'consors-soak-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const script = fileURLToPath(new URL('../scripts/session-soak.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [script, '--batches=2', '--pause-ms=0'], {
    cwd: root,
    env: { TMPDIR: root, TMP: root, TEMP: root },
    encoding: 'utf8',
    timeout: 15000,
  })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr)
  assert.deepEqual(readdirSync(root), [])
  const report = JSON.parse(result.stdout)
  assert.equal(report.stoppedBy, 'batches')
  assert.equal(report.employees, 8)
  assert.equal(report.turns, 48)
  assert.equal(report.cancelled, 16)
  assert.equal(report.duplicates, 16)
  assert.equal(report.peakActive, 8)
  assert.equal(report.peakWaiting, 32)
  assert.equal(report.active + report.waiting + report.listeners, 0)
  assert.deepEqual(report.samples.map((sample) => sample.batches), [0, 1, 2])
  for (const sample of report.samples) {
    assert.ok(sample.rss > 0 && sample.heapUsed > 0 && sample.external >= 0)
    assert.ok(sample.bytes.db > 0 && sample.bytes.wal >= 0)
  }
  assert.equal(report.sqlite.retainedEvents, 16)
  assert.equal(report.sqlite.afterClose.db, report.sqlite.pageSize * report.sqlite.pages)
})

test('员工会话持续检查 · 中止后仅收尾当前批次，取消监听不残留', async () => {
  const controller = new AbortController()
  const run = sessionSoak(['--batches=8', '--pause-ms=5000'], controller.signal)
  controller.abort()
  const report = await run
  assert.equal(report.stoppedBy, 'signal')
  assert.equal(report.batches, 1)
  assert.equal(report.turns, 24)
  assert.equal(report.active + report.waiting + report.listeners, 0)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('员工会话持续检查 · 拒绝无界参数与指定数据库路径', async () => {
  await assert.rejects(sessionSoak(['--batches=8193']), /batches/)
  await assert.rejects(sessionSoak(['--pause-ms=0.2']), /pause-ms/)
  await assert.rejects(sessionSoak(['--seconds=0']), /seconds/)
  await assert.rejects(sessionSoak(['--db=employees.sqlite']), { code: 'ERR_PARSE_ARGS_UNKNOWN_OPTION' })
})
