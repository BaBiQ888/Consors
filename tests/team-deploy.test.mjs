import { test } from 'node:test'
import assert from 'node:assert/strict'
import { promisify } from 'node:util'
import { execFile, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { storageMode, connectionOptions } from '../backend/dist/infrastructure/storage/config.js'
import { stationPaths } from '../shared/dist/contracts/api.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { probe } from '../deploy/health.mjs'

const read = (name) => readFileSync(name, 'utf8')

test('独立同步站 · 构建上下文仅含运行代码，注册码和数据库密码运行时注入', () => {
  const allow = read('.dockerignore')
    .split('\n')
    .filter((line) => line.startsWith('!'))
  assert.deepEqual(
    allow.sort(),
    [
      '!package.json',
      '!package-lock.json',
      '!Consors.html',
      '!backend/dist/*.js',
      '!backend/dist/**/*.js',
      '!shared/dist/contracts/*.js',
      '!shared/plugins/*.mjs',
      '!shared/fixtures/*.mjs',
      '!server/start.mjs',
      '!deploy/start-station.sh',
      '!deploy/health.mjs',
    ].sort(),
  )
  assert.match(read('.dockerignore'), /^\*\*$/m)
  const image = read('deploy/Dockerfile')
  assert.match(image, /npm ci --omit=dev --ignore-scripts/)
  assert.match(image, /^USER node$/m)
  assert.doesNotMatch(image, /^(?:ARG |ADD |COPY \. )/m)
  const boot = read('deploy/start-station.sh')
  assert.match(boot, /cat \/run\/secrets\/consors_invite/)
  assert.match(boot, /\$\{#CONSORS_CLOUD_INVITE\}" -eq 64/)
  assert.match(boot, /^exec node server\/start.mjs --cloud$/m)
  const init = read('deploy/init-database.sql')
  assert.match(init, /CREATE ROLE consors_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE/)
  assert.match(init, /GRANT CONNECT, CREATE ON DATABASE consors TO consors_app/)
  assert.match(init, /pg_read_file\('\/run\/secrets\/consors_db'\)/)
  assert.doesNotMatch(read('deploy/compose.yaml'), /(?:POSTGRES_PASSWORD|CONSORS_CLOUD_INVITE):/)
})

test('独立同步站 · Compose 仅发布回环端口，数据库、管理员密码与应用隔离', (t) => {
  // Ask Compose to resolve the manifest without starting containers or reading host .env files.
  const run = (...args) =>
    spawnSync('docker', ['compose', ...args], {
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
      encoding: 'utf8',
      timeout: 10000,
    })
  if (run('version').status !== 0) return t.skip('需要 Docker Compose v2')
  const dir = mkdtempSync(join(tmpdir(), 'consors-compose-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const env = join(dir, '.env')
  writeFileSync(env, '')
  const result = run('--env-file', env, '-f', 'deploy/compose.yaml', 'config', '--format', 'json')
  assert.equal(result.status, 0, result.stderr)
  const { networks, services } = JSON.parse(result.stdout)
  const { database, station } = services
  assert.equal(networks.storage.internal, true)
  assert.deepEqual(Object.keys(database.networks), ['storage'])
  assert.equal(database.ports?.length ?? 0, 0)
  assert.ok(
    database.volumes.some((v) => v.type === 'volume' && v.target === '/var/lib/postgresql/data'),
  )
  assert.deepEqual(database.secrets.map((s) => s.source).sort(), ['consors_admin', 'consors_db'])
  assert.equal(station.ports.length, 1)
  assert.equal(station.ports[0].host_ip, '127.0.0.1')
  assert.equal(station.ports[0].target, 4400)
  assert.equal(Number(station.ports[0].published), 4400)
  assert.equal(station.read_only, true)
  assert.equal(station.depends_on.database.condition, 'service_healthy')
  assert.deepEqual(station.secrets.map((s) => s.source).sort(), ['consors_db', 'consors_invite'])
  assert.equal(station.environment.CONSORS_STORAGE, 'postgres')
  assert.equal(
    station.environment.CONSORS_DATABASE_URL,
    'postgresql://consors_app@database:5432/consors',
  )
  assert.equal(station.environment.CONSORS_DATABASE_PASSWORD_FILE, '/run/secrets/consors_db')
  assert.equal(station.environment.CONSORS_CONTAINER, '1')
  const secret = join(dir, 'database')
  writeFileSync(secret, 'a'.repeat(64) + '\n')
  assert.equal(storageMode(station.environment), 'postgres')
  const options = connectionOptions({
    ...station.environment,
    CONSORS_DATABASE_PASSWORD_FILE: secret,
  })
  assert.equal(options.host, 'database')
  assert.equal(options.user, 'consors_app')
  assert.equal(options.database, 'consors')
  assert.equal(options.password, 'a'.repeat(64))
  assert.equal(options.ssl, false)
  assert.ok(database.healthcheck.test.join(' ').includes('SELECT 1'))
  assert.deepEqual(station.healthcheck.test, ['CMD', 'node', 'deploy/health.mjs'])
})

test('独立同步站 · 小请求健康探针区分真实节点拒绝、Host 拒绝和已关闭服务', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'consors-station-probe-'))
  const hub = openHub({ path: join(dir, 'hosted.sqlite') })
  const origin = 'https://station.example.invalid'
  const settings = cloudSettings({
    CONSORS_CLOUD_ORIGIN: origin,
    CONSORS_CLOUD_INVITE: 'a'.repeat(64),
  })
  const server = createServer(
    httpListener(createHandler(settings, '', fetch, undefined, hub), settings),
  )
  let closed = false
  t.after(async () => {
    if (!closed) hub.close()
    await new Promise((resolve) => server.close(resolve))
    rmSync(dir, { recursive: true, force: true })
  })
  assert.ok(stationPaths.includes('/api/worker60'))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  assert.equal(await probe(port, origin), true)
  const runProbe = (value) => promisify(execFile)(process.execPath, ['deploy/health.mjs'], {
    env: { CONSORS_CLOUD_PORT: value, CONSORS_CLOUD_ORIGIN: origin },
    timeout: 5000,
  })
  await runProbe(String(port))
  await assert.rejects(runProbe('65536'), { code: 1 })
  assert.equal(await probe(port, ''), false)
  hub.close()
  closed = true
  assert.equal(await probe(port, origin), false)
})
