import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  rmSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('开发库 · Compose 只在回环发布 PG，沿用应用角色并独立建测试库', (t) => {
  const compose = (...args) => spawnSync('docker', ['compose', ...args], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
    encoding: 'utf8', timeout: 30000,
  })
  const version = compose('version')
  if (version.error?.code === 'ENOENT' || version.status === 1) return t.skip('需要 Compose v2')
  assert.equal(version.status, 0, version.stderr)
  const config = compose('--env-file', '/dev/null', '-p', 'dev-check', '-f',
    'deploy/compose.dev.yaml', 'config', '--format', 'json')
  assert.equal(config.status, 0, config.stderr)
  const { services, volumes, secrets } = JSON.parse(config.stdout)
  assert.deepEqual(Object.keys(services), ['database'])
  const { database } = services
  assert.equal(database.ports.length, 1)
  assert.equal(database.ports[0].host_ip, '127.0.0.1')
  assert.equal(Number(database.ports[0].published), 55432)
  assert.equal(database.ports[0].target, 5432)
  assert.equal(database.restart, 'no')
  assert.equal(volumes.data.name, 'dev-check_data')
  assert.match(database.healthcheck.test.join(' '), /consors_app/)
  assert.match(secrets.consors_admin.file, /\.consors\/pg-dev\/secrets\/admin$/)
  assert.match(secrets.consors_db.file, /\.consors\/pg-dev\/secrets\/database$/)
  assert.deepEqual(database.volumes.filter(v => v.read_only).map(v => v.target).sort(), [
    '/docker-entrypoint-initdb.d/10-consors.sql', '/docker-entrypoint-initdb.d/20-dev.sql',
  ])
  assert.match(readFileSync('deploy/init-dev.sql', 'utf8'),
    /GRANT CONNECT, CREATE ON DATABASE consors_test TO consors_app;/)
})

// Exercise the actual shell entry in a disposable checkout. No Docker daemon or PG required.
function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'consors dev ')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'deploy'))
  mkdirSync(join(root, 'scripts'))
  copyFileSync('deploy/dev-postgres.sh', join(root, 'deploy/dev-postgres.sh'))
  writeFileSync(join(root, 'docker'), `#!/bin/sh
echo "$@" >> calls
case "$1" in
  context) echo unix:///test.sock ;;
  compose) exit "\${FAIL_COMPOSE:-0}" ;;
esac
`, { mode: 0o700 })
  const run = (target, extra) => spawnSync('sh', ['deploy/dev-postgres.sh', target], {
    cwd: root, encoding: 'utf8', timeout: 10000,
    env: { PATH: root + ':' + process.env.PATH, CONSORS_API_KEY: 'fixture',
      CONSORS_DATABASE_URL: 'invalid', CONSORS_TEST_DATABASE_URL: 'invalid', ...extra },
  })
  return { root, run, secrets: join(root, '.consors/pg-dev/secrets') }
}

test('开发库 · 工作台与测试库分开，重启复用密码，停用保留卷', (t) => {
  const { root, run, secrets } = fixture(t)
  writeFileSync(join(root, 'scripts/develop.mjs'), `
    const e = process.env
    console.log(JSON.stringify([process.cwd(), e.CONSORS_PORT, e.CONSORS_API_PORT,
      e.CONSORS_STORAGE, e.CONSORS_DATABASE_URL, e.CONSORS_DATABASE_PASSWORD_FILE,
      e.CONSORS_TEST_DATABASE_URL, e.CONSORS_API_KEY]))
  `)
  writeFileSync(join(root, 'scripts/test-module.mjs'), `
    import { readFileSync } from 'node:fs'
    const url = new URL(process.env.CONSORS_TEST_DATABASE_URL)
    if (url.password !== readFileSync('.consors/pg-dev/secrets/database', 'utf8').trim()) process.exit(1)
    url.password = ''
    console.log(JSON.stringify([url.href, process.env.CONSORS_DATABASE_URL, ...process.argv.slice(2)]))
  `)
  const dev = run('dev-pg')
  assert.equal(dev.status, 0, dev.stderr)
  const password = join(secrets, 'database')
  assert.deepEqual(JSON.parse(dev.stdout), [
    join(root, '.consors/pg-dev/office'), '4499', '4498', 'postgres',
    'postgresql://consors_app@127.0.0.1:55432/consors', password, null, null,
  ])
  const saved = readFileSync(password, 'utf8')
  assert.match(saved, /^[0-9a-f]{64}\n$/)
  assert.ok(saved !== readFileSync(join(secrets, 'admin'), 'utf8'))
  assert.equal(statSync(secrets).mode & 0o777, 0o700)
  const check = run('pg-test')
  assert.equal(check.status, 0, check.stderr)
  assert.deepEqual(JSON.parse(check.stdout), [
    'postgresql://consors_app@127.0.0.1:55432/consors_test', null,
    'tests/storage.test.mjs', '^M79[.]5 PG',
  ])
  assert.equal(run('pg-shell').status, 0)
  assert.equal(run('pg-stop').status, 0)
  const calls = readFileSync(join(root, 'calls'), 'utf8')
  assert.match(calls, /-p consors-pg-dev-\d+ .* up -d --wait --wait-timeout 90 database/)
  assert.match(calls, /exec database psql -X -U consors_app -d consors/)
  assert.match(calls, /stop database\n$/)
  assert.ok(!calls.includes(saved.trim()))
  assert.ok(saved === readFileSync(password, 'utf8'))
})

test('开发库 · 拒绝远端、启动失败和密码缺失，不切回已有数据库', (t) => {
  const { root, run, secrets } = fixture(t)
  assert.notEqual(run('pg-up', { DOCKER_HOST: 'tcp://example.invalid' }).status, 0)
  assert.ok(!existsSync(secrets))
  writeFileSync(join(root, 'scripts/develop.mjs'), 'process.exit(0)')
  assert.equal(run('dev-pg', { FAIL_COMPOSE: '17' }).status, 17)
  unlinkSync(join(secrets, 'admin'))
  assert.notEqual(run('pg-up').status, 0)
  assert.ok(!existsSync(join(secrets, 'admin')))
})
