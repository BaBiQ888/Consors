import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { decisions } from './goals-decisions.mjs'
import { inventory, packet, requests } from './goals-packet.mjs'

const cases = requests()
const key = ({ module, action }) => module + '/' + action
const goals = new Map(cases.map(row => [row.goal, key(row)]))

test('M110 每项业务操作都有中文需求和独立的模型选择，字段符合现行契约', () => {
  const { catalog, goals: prompts } = packet(cases)
  const evidence = readFileSync('docs/acceptance/M110-dialogs.md', 'utf8')
  const table = evidence.split('\n').filter(line => /^\| \d+ \|/.test(line))
  assert.equal(table.length, catalog.length)
  const specs = new Map(catalog.map(row => [key(row), row]))
  assert.equal(catalog.length, 329)
  assert.equal(specs.size, catalog.length)
  assert.equal(goals.size, 365)
  assert.equal(cases.length, goals.size)
  assert.deepEqual(new Set(goals.values()), new Set(specs.keys()))
  assert.deepEqual(new Set(prompts), new Set(decisions.keys()))
  const linked = new Set()
  for (const line of table) {
    const [, , label, code, links] = line.split('|').map(s => s.trim())
    const module = label.startsWith('独立 ') ? '-1' : label.split(' ')[0].slice(1)
    const operation = module + '/' + code.slice(1,-1)
    assert.ok(specs.has(operation), operation)
    for (const [,goal,file,n] of links.matchAll(/\[([^\]]+)\]\(\.\.\/\.\.\/tests\/(goals-[\w-]+\.test\.mjs)#L(\d+)\)/g)) {
      assert.equal(goals.get(goal), operation, goal)
      assert.ok(readFileSync('tests/' + file, 'utf8').split('\n')[Number(n)-1]?.includes(goal), goal)
      linked.add(goal)
    }
  }
  assert.deepEqual(linked, new Set(prompts))
  for (const [goal, operation] of goals) {
    assert.match(goal, /\p{Script=Han}/u)
    const [id, action, slots] = decisions.get(goal)
    assert.equal(id + '/' + action, operation, goal)
    const { required, optional } = specs.get(operation)
    assert.equal(slots.length, new Set(slots).size, goal)
    assert.ok(required.every(k => slots.includes(k)), goal)
    assert.ok(slots.every(k => required.includes(k) || optional.includes(k)), goal)
  }
})

// With a fresh trace from the eight scoped files also require every goal to
// have reached the last rendered reply. Static coverage alone cannot prove it.
if (process.env.CONSORS_TEST_TRACE) {
  test('M110 本轮对话逐项匹配当前业务目录、需求、确认和页面回执', t => {
    const trace = readFileSync(process.env.CONSORS_TEST_TRACE, 'utf8')
    const rows = trace.trim().split('\n').map(line => JSON.parse(line))
    const received = new Map()
    for (const row of rows) {
      assert.equal(key(row), goals.get(row.goal), row.goal)
      assert.equal(typeof row.review, 'boolean')
      assert.equal(typeof row.order, 'boolean')
      assert.ok(Number.isSafeInteger(row.records) && row.records >= 0)
      if (row.review) assert.ok(row.records || row.order, row.goal)
      received.set(row.goal, key(row))
    }
    assert.deepEqual(received, goals)
    assert.deepEqual(new Set(received.values()), new Set(inventory().map(key)))
    t.diagnostic(received.size + ' 条需求，' + rows.length + ' 次完成对话，其中 ' +
      rows.filter(r => r.review).length + ' 次经确认提交')
  })
}
