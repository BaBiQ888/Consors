import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { testArguments } from '../scripts/test-module.mjs'

const read = (file) => readFileSync(file, 'utf8')
const make = (...args) =>
  spawnSync('make', ['-s', ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH },
    timeout: 5000,
  })
const optional = { skip: !make('--version').stdout?.includes('GNU Make') }

test('维护入口 · 默认仅列出帮助，启动和专项验收映射到独立 Node 入口', optional, () => {
  const help = make()
  assert.equal(help.status, 0, help.stderr)
  assert.equal(help.stdout, make('help').stdout)
  const targets = {
    'monitor-soak': 'scripts/monitor-soak.mjs --seconds=2 --interval-ms=250 --inject',
    dev: 'scripts/develop.mjs',
    frontend: 'frontend/start.mjs',
    backend: 'backend/dist/start.js --api-only',
    'api-up': 'scripts/macos-api.mjs up',
    'api-status': 'scripts/macos-api.mjs status',
    'api-restart': 'scripts/macos-api.mjs restart',
    'api-down': 'scripts/macos-api.mjs down',
    start: 'backend/dist/start.js --open',
    tools: 'backend/dist/start.js --tools --open',
    cloud: 'backend/dist/start.js --cloud --open',
  }
  for (const name of [
    'harness',
    'delivery',
    'market',
    'aftercare',
    'workflow',
    'agents',
    'collaboration',
  ])
    targets['check-' + name] = 'scripts/check-' + name + '.mjs'
  for (const [target, command] of Object.entries(targets)) {
    assert.ok(help.stdout.includes('  ' + target + ' '), target)
    assert.ok(existsSync(command.split(' ')[0]), command)
    // Dry run only. Do not start any services or other module checks.
    const listed = make('-n', target)
    assert.equal(listed.status, 0, listed.stderr)
    assert.equal(listed.stdout.trim(), 'node ' + command)
  }
  assert.notEqual(make('-n', '-j4', 'test', 'check-harness').status, 0)
  assert.notEqual(make('-n', 'check-harness', 'check-delivery').status, 0)
  assert.notEqual(make('-n', 'test', 'monitor-soak').status, 0)
  assert.notEqual(make('-n', 'pg-test', 'test').status, 0)
  for (const name of ['dev-pg', 'pg-up', 'pg-test', 'pg-shell', 'pg-stop']) {
    assert.ok(help.stdout.includes('  ' + name + ' '))
    assert.equal(make('-n', name).stdout.trim(), 'sh deploy/dev-postgres.sh ' + name)
  }
})

test('维护入口 · 分包只列实际入口，文件和正则原样交给单模块校验器', optional, (t) => {
  const root = mkdtempSync(join(tmpdir(), 'consors make '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'Makefile'), read('Makefile'))
  const run = (...args) => make('-C', root, ...args)
  mkdirSync(join(root, 'backend/dist'), { recursive: true })
  writeFileSync(join(root, 'backend/dist/start.js'), '')
  const help = run().stdout
  assert.match(help, /backend/)
  assert.doesNotMatch(help, /frontend|check-harness|test|dev|pg-up/)
  assert.notEqual(run('-n', 'frontend').status, 0)
  assert.notEqual(run('-n', 'api-up').status, 0)
  mkdirSync(join(root, 'scripts'))
  writeFileSync(
    join(root, 'scripts/macos-api.mjs'),
    'console.log(JSON.stringify([process.argv[2],process.env.API_DIR,process.env.CONSORS_API_PORT,process.env.REPLACE_PID]))',
  )
  const folder = "office $HOME ' (1)"
  const start = run('api-up', 'API_DIR=' + folder, 'CONSORS_API_PORT=4600', 'REPLACE_PID=12345')
  assert.equal(start.status, 0, start.stderr)
  assert.deepEqual(JSON.parse(start.stdout), ['up', folder, '4600', '12345'])
  writeFileSync(
    join(root, 'scripts/test-module.mjs'),
    'console.log(JSON.stringify(process.argv.slice(2)))',
  )
  const file = 'tests/split.test.mjs'
  const pattern = '^独立进程 (UI|API) [$] "字符" $'
  assert.deepEqual(JSON.parse(run('test', 'FILE=' + file).stdout), [file])
  const result = run('test', 'FILE=' + file, 'PATTERN=' + pattern)
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), [file, pattern])
})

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
      /\bnode (?:--[\w-]+ )*((?:scripts|server|frontend|backend)\/[\w./-]+\.m?js)/g,
    ))
      assert.ok(existsSync(path), path)
  }
})

test('协作规范 · 产品首页、分类文档与贡献指南的相对链接有效', () => {
  const categories = ['docs/development', 'docs/guides', 'docs/history']
  for (const file of [
    'README.md',
    'docs/README.md',
    'docs/architecture/source-map.md',
    ...categories.flatMap((folder) =>
      readdirSync(folder)
        .filter((entry) => entry.endsWith('.md'))
        .map((entry) => join(folder, entry)),
    ),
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
    const links = [
      ...doc.matchAll(/\]\(([^)]+)\)/g),
      ...doc.matchAll(/<img\s[^>]*src="([^"]+)"/g),
    ]
    for (const [, link] of links) {
      if (/^(https?:|#)/.test(link)) continue
      assert.ok(existsSync(resolve(dirname(file), link.split('#')[0])), file + ' ' + link)
    }
  }
})

test('协作规范 · 开发和回归规则明确，依赖与锁文件保持一致', () => {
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
