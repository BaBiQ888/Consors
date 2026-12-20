import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { getEventListeners } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { monitorSoak } from '../scripts/monitor-soak.mjs'

test('M93 隔离短测运行真实队列和 SQLite，拥塞告警随排空恢复，逐行输出后清理', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'consors-monitor-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const entry = fileURLToPath(new URL('../scripts/monitor-soak.mjs', import.meta.url))
  const run = spawnSync(process.execPath, [entry, '--seconds=1', '--interval-ms=1000', '--inject'], {
    cwd: root, env: { TMPDIR: root, TEMP: root, TMP: root }, timeout: 15000, encoding: 'utf8',
  })
  assert.equal(run.status, 0, run.error?.message ?? run.stderr)
  assert.deepEqual(readdirSync(root), [])
  assert.doesNotMatch(run.stdout, /sessions\.sqlite|consors-monitor|probe-|writer|editor|recent|work"|owner"/)
  const rows = run.stdout.trim().split('\n').map((line) => {
    assert.ok(Buffer.byteLength(line) < 16384)
    return JSON.parse(line)
  })
  assert.equal(rows.length, 4)
  const [peak, drained, end, summary] = rows
  assert.equal(peak.phase, 'backlog')
  assert.equal(peak.resources.active, 2)
  assert.equal(peak.resources.waiting, 6)
  assert.ok(peak.open.includes('waiting'))
  assert.equal(drained.phase, 'drained')
  assert.equal(drained.resources.active + drained.resources.waiting, 0)
  assert.deepEqual(drained.alerts.filter((e) => e.metric === 'waiting').map((e) => e.state),
    ['raised', 'recovered'])
  assert.equal(end.phase, 'end')
  assert.equal(end.total, 8)
  assert.equal(end.count, 8)
  assert.equal(end.errors, 0)
  assert.ok(end.resources.diskBytes > 0 && end.resources.heapBytes > 0 && end.resources.rssBytes > 0)
  assert.equal(end.resources.connections, 1)
  assert.ok(Number.isInteger(end.resources.timers))
  for (const { p50, p95, p99 } of [end.elapsedMs, end.waitMs])
    assert.ok(Number.isFinite(p50) && p50 >= 0 && p50 <= p95 && p95 <= p99)
  assert.equal(summary.type, 'summary')
  assert.equal(summary.employees, 4)
  assert.equal(summary.batches, 1)
  assert.ok(summary.elapsed >= 1000)
  assert.equal(summary.injectionRecovered, true)
  assert.equal(summary.complete, true)
  assert.equal(summary.sampleGap, false)
  assert.equal(summary.sevenDays, false)
})

test('M93 七天配置中途停止只收尾当前批次，不产生连续七天结论或泄漏取消监听', async () => {
  const controller = new AbortController()
  const rows = []
  const result = await monitorSoak(['--seconds=604800', '--interval-ms=60000'], {
    signal: controller.signal,
    emit(row) {
      rows.push(row.phase)
      if (row.phase === 'drained') controller.abort()
    },
  })
  assert.deepEqual(rows, ['drained', 'end'])
  assert.equal(result.periods, 10080)
  assert.equal(result.batches, 1)
  assert.equal(result.turns, 4)
  assert.equal(result.active + result.waiting, 0)
  assert.equal(result.stoppedBy, 'signal')
  assert.equal(result.complete, false)
  assert.equal(result.injectionRecovered, false)
  assert.equal(result.sevenDays, false)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})

test('M93 观测参数限制时长、采样行数与临时目录，输出失败时停止工作', async () => {
  await assert.rejects(monitorSoak(['--seconds=604801']), /seconds/)
  await assert.rejects(monitorSoak(['--interval-ms=0']), /interval-ms/)
  await assert.rejects(monitorSoak(['--seconds=604800', '--interval-ms=1000']), /10080/)
  await assert.rejects(monitorSoak(['--db=workspace.sqlite']), { code: 'ERR_PARSE_ARGS_UNKNOWN_OPTION' })
  const failure = Error('停止输出')
  await assert.rejects(monitorSoak([], { emit: () => { throw failure } }), (e) => e === failure)
})

test('M93 最后一次写报告阻塞超过截止时间一个周期，不能记为完整采集', async () => {
  const result = await monitorSoak(['--seconds=1', '--interval-ms=1000'], {
    async emit(row) {
      if (row.phase === 'drained') await new Promise((resolve) => setTimeout(resolve, 2100))
    },
  })
  assert.equal(result.batches, result.periods)
  assert.equal(result.complete, false)
  assert.equal(result.sampleGap, true)
  assert.equal(result.sevenDays, false)
})
