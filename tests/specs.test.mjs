import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('设计校验 · 重复证据、过期结果、缺失设计和手写文件保护', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'consors-specs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = (p) => join(root, p)
  const copy = (p) => cpSync(p, file(p), { recursive: true })
  const run = (...args) => {
    const r = spawnSync(process.execPath, ['scripts/specs.mjs', ...args], {
      cwd: root,
      encoding: 'utf8',
    })
    if (r.error) throw r.error
    return r
  }
  const rejected = (pattern, ...args) => {
    const r = run(...args)
    assert.equal(r.status, 1)
    assert.match(r.stderr, pattern)
  }
  for (const p of ['scripts/specs.mjs', 'docs/agent-working-prd.md', 'docs/acceptance', 'specs'])
    copy(p)
  const evidence = 'docs/acceptance/M01-M11.md'
  const row = readFileSync(file(evidence), 'utf8')
    .split('\n')
    .find((s) => s.startsWith('| A01 '))
  assert.ok(row)
  appendFileSync(file(evidence), '\n' + row + '\n')
  rejected(/A01 有多条结论/)
  copy(evidence)
  // Create only the paths linked from the design pages. No product code or data is executed.
  const dirs = [
    'specs/README.md',
    'docs/acceptance/README.md',
    ...Object.values(JSON.parse(readFileSync(file('specs/catalog.json'), 'utf8')).modules).flatMap(
      (m) => ['plan.md', 'spec.md', 'tasks.md'].map((f) => m.folder + f),
    ),
  ]
  for (const item of dirs) {
    const source = readFileSync(file(item), 'utf8')
    for (const [, rel] of source.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(https?:|#)/.test(rel)) continue
      const path = join(item, '..', rel.split('#')[0])
      assert.ok(!path.startsWith('..'))
      if (
        !path.startsWith('specs/') &&
        !path.startsWith('docs/acceptance') &&
        path !== 'docs/agent-working-prd.md'
      ) {
        mkdirSync(file(join(path, '..')), { recursive: true })
        appendFileSync(file(path), '')
      }
    }
  }
  const clean = run()
  assert.equal(clean.status, 0, clean.stderr.slice(0, 390))
  const tasks = readFileSync(file('specs/004-m04/tasks.md'), 'utf8')
  assert.match(tasks, /node --test --test-concurrency=1 --test-name-pattern=/)
  assert.match(tasks, /分模块回归规范/)
  assert.doesNotMatch(tasks, /node --test .*test\.mjs .*test\.mjs/)
  const page = 'specs/001-m01/spec.md'
  appendFileSync(file(page), '\n过期示例\n')
  rejected(/内容过期/)
  writeFileSync(file(page), '手工编写的文档')
  rejected(/请先合并手工文件/, '--write')
  assert.equal(readFileSync(file(page), 'utf8'), '手工编写的文档')
  copy(page)
  const plan = 'specs/001-m01/plan.md'
  const original = readFileSync(file(plan), 'utf8')
  writeFileSync(file(plan), original.replace('## 数据与接口', '## 其他'))
  rejected(/技术设计缺少 数据与接口/)
  copy(plan)
  const modules = JSON.parse(readFileSync(file('specs/modules.json'), 'utf8'))
  modules.M1.story += ' 复验时使用另一家公司。'
  writeFileSync(file('specs/modules.json'), JSON.stringify(modules))
  const sync = run('--write')
  assert.equal(sync.status, 0, sync.stderr.slice(0, 390))
  assert.equal(run().status, 0)
  assert.equal(readFileSync(file(plan), 'utf8'), original)
  assert.ok(readFileSync(file(page), 'utf8').includes(modules.M1.story))
})
