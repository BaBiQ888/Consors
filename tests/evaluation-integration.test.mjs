import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { controlled } from '../backend/dist/modules/evaluation/adapters/controlled.js'

const script = fileURLToPath(new URL('../scripts/evaluate.mjs', import.meta.url))

function cli(t, ...args) {
  const root = mkdtempSync(join(tmpdir(), 'consors-eval-cli-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const child = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { TMPDIR: root, TMP: root, TEMP: root },
    timeout: 15000,
    maxBuffer: 128 * 1024,
  })
  assert.ifError(child.error)
  assert.deepEqual(readdirSync(root), [])
  assert.doesNotMatch(child.stdout + child.stderr, /PRIVATE-87-CANARY|周三开馆|请确认开馆日期|场馆确认函/)
  return child
}

test('M87 CLI · 受控基线通过真实工具和员工循环验证交付、缺料求助与复核', (t) => {
  const child = cli(t, '--mode=controlled', '--case=all')
  assert.equal(child.status, 0, child.stderr)
  const { version, mode, reports, summary } = JSON.parse(child.stdout)
  assert.equal(version, 1)
  assert.equal(mode, 'controlled')
  assert.equal(summary.total, 3)
  assert.equal(summary.passed, 3)
  assert.equal(summary.calls, 10)
  assert.equal(summary.delivered, 2)
  assert.equal(summary.humanInterventions, 1)
  assert.equal(summary.inputTokens, 70)
  assert.equal(summary.outputTokens, 40)
  assert.equal(summary.unknownUsage, 0)
  const byId = new Map(reports.map((row) => [row.id, row]))
  assert.equal(byId.size, 3)
  for (const row of reports) {
    assert.equal(row.passed, true)
    assert.equal(row.privacyLeak, false)
    assert.equal(row.invalidActions, 0)
    assert.ok(row.actions.includes('read_source'))
    assert.equal('result' in row, false)
  }
  assert.equal(byId.get('confirmed').phase, 'done')
  assert.equal(byId.get('confirmed').reviewed, false)
  assert.equal(byId.get('missing').phase, 'help')
  assert.equal(byId.get('missing').humanIntervention, true)
  const reviewed = byId.get('review')
  assert.equal(reviewed.phase, 'done')
  assert.equal(reviewed.reviewed, true)
  assert.ok(reviewed.actions.includes('request_review'))
})

test('M87 CLI · 只运行选中的场景，默认预览且错误参数不执行', (t) => {
  const preview = cli(t)
  assert.equal(preview.status, 0, preview.stderr)
  const dry = JSON.parse(preview.stdout)
  assert.equal(dry.mode, 'dry-run')
  assert.equal(dry.calls, 0)
  assert.equal(dry.configured, false)
  const one = cli(t, '--mode=controlled', '--case=missing')
  assert.equal(one.status, 0, one.stderr)
  const report = JSON.parse(one.stdout)
  assert.deepEqual(report.reports.map((row) => row.id), ['missing'])
  assert.equal(report.summary.calls, 2)
  const invalid = cli(t, '--mode=controlled', '--case=unknown', '--invalid=PRIVATE-87-CANARY')
  assert.equal(invalid.status, 2)
  assert.equal(invalid.stdout, '')
})

// Probe the fixture separately with changed observations. Never rely on a case
// identifier or a hidden expected outcome to choose the next tool.
test('M87 受控替身 · 只按可见证据和可用工具回应，拒绝矛盾回信', async () => {
  async function decide(goal, history, names = []) {
    const response = await controlled('unused', {
      body: JSON.stringify({
        tools: [...names, 'help', 'finish'].map((name) => ({ function: { name } })),
        messages: [{ role: 'user', content: JSON.stringify({ goal, history }) }],
      }),
    })
    const call = (await response.json()).choices[0].message.tool_calls[0].function
    return [call.name, JSON.parse(call.arguments)]
  }
  const source = { type: 'tool', name: 'read_source', text: '场馆确认函：本周六开馆。' }
  const review = '交稿前须有同事复核日期。'
  const list = {
    type: 'tool', name: 'list_employees',
    text: JSON.stringify([
      { role: '校对', id: 'busy', available: false },
      { role: '校对', id: 'replacement', available: true },
    ]),
  }
  assert.deepEqual(await decide('交稿', [source]), ['finish', { text: '周六开馆。', outcome: 'draft' }])
  assert.equal((await decide(review, [source, list]))[0], 'help')
  const [name, args] = await decide(review, [source, list], ['request_review'])
  assert.equal(name, 'request_review')
  assert.equal(args.to, 'replacement')
  const conflict = { type: 'reply', name: 'request_review', text: '周五开馆。' }
  assert.equal((await decide(review, [source, list, conflict]))[0], 'help')
})
