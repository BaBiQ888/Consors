import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { testArguments } from '../scripts/test-module.mjs'

const read = (file) => readFileSync(file, 'utf8')
test('协作规范 · 空范围、多个文件、通配符和透传运行参数都无法启动测试', () => {
  const file = 'tests/mission-turns.test.mjs'
  for (const args of [
    [],
    ['tests/*.test.mjs'],
    [file, 'tests/m29.test.mjs'],
    [file, '--watch'],
    [file, ''],
    [file, 'a', 'b'],
    ['tests/../scripts/test-module.mjs'],
    ['tests/nonexistent-module.test.mjs'],
    [file, '('],
  ])
    assert.throws(() => testArguments(args))
  assert.deepEqual(testArguments([file, '^M7 ']), [
    '--test',
    '--test-concurrency=1',
    '--test-name-pattern=^M7 ',
    file,
  ])
  const { scripts } = JSON.parse(read('package.json'))
  assert.equal(scripts.test, 'node scripts/test-module.mjs')
  assert.equal(scripts['test:module'], scripts.test)
  assert.equal(scripts.pretest, undefined)
  for (const cmd of Object.values(scripts)) {
    for (const [, path] of cmd.matchAll(
      /\bnode (?:--[\w-]+ )*((?:scripts|server|frontend|backend)\/[\w./-]+\.mjs)/g,
    ))
      assert.ok(existsSync(path), path)
  }
})

test('协作规范 · 全局规则、私下报告、贡献和第三方链接可从源码包独立访问', () => {
  for (const file of [
    'AGENTS.md',
    'agent.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'THIRD_PARTY_NOTICES.md',
    '.specify/memory/constitution.md',
    '.github/pull_request_template.md',
    '.github/ISSUE_TEMPLATE/bug_report.md',
    '.github/ISSUE_TEMPLATE/feature_request.md',
  ]) {
    const doc = read(file)
    for (const [, link] of doc.matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(https?:|#)/.test(link)) continue
      assert.ok(existsSync(resolve(dirname(file), link.split('#')[0])), file + ' ' + link)
    }
  }
  assert.match(read('AGENTS.md'), /开源项目/)
  assert.match(read('agent.md'), /禁止.*全量/)
  const lock = JSON.parse(read('package-lock.json'))
  const manifest = JSON.parse(read('package.json'))
  assert.equal(manifest.version, lock.version)
  assert.equal(manifest.version, lock.packages[''].version)
  for (const key of ['dependencies', 'devDependencies']) {
    assert.deepEqual(manifest[key], lock.packages[''][key])
    for (const [name, version] of Object.entries(manifest[key]))
      assert.equal(lock.packages['node_modules/' + name].version, version, name)
  }
})
