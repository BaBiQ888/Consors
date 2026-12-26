import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { channel, compare, filename, release } from '../backend/dist/infrastructure/updates/manifest.js'
import { DesktopRuntime } from '../backend/dist/bootstrap/desktop-runtime.js'
import { DesktopUpdates } from '../backend/dist/infrastructure/updates/desktop-updates.js'
import { candidate, signing } from '../scripts/desktop-signing.mjs'

const target = 'win32-x64', base = 'https://updates.example.invalid/stable/'
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const config = channel({ target, version: '0.100.2', build: 115, base, publisher: 'A'.repeat(40),
  publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') }, target)
const bytes = Buffer.from('isolated synthetic package')
const issued = Date.now()
const next = { target, base, version: '0.100.2', build: 116, app: 'com.consors.office.desktop',
  size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), issued, expires: issued + 86400000 }

function envelope(changes = {}, key = privateKey) {
  const payload = Buffer.from(JSON.stringify({ ...next, ...changes }))
  return Buffer.from(JSON.stringify({
    payload: payload.toString('base64'), signature: sign(null, payload, key).toString('base64'),
  }))
}
function directory(t) {
  const root = mkdtempSync(join(tmpdir(), 'consors-sign-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
const unreachable = () => assert.fail('unexpected callback')
function fixture(t, prepare = unreachable) {
  const root = directory(t)
  const folder = join(root, 'desktop-updates')
  const urls = []
  const source = { manifest: envelope(), file: bytes }
  const service = new DesktopUpdates(root, config, prepare, async (url, options) => {
    urls.push(url)
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    if (url.endsWith('.json')) return new Response(source.manifest)
    const file = source.file
    return new Response(new ReadableStream({ start(controller) {
      controller.enqueue(file.subarray(0, 3))
      controller.enqueue(file.subarray(3))
      controller.close()
    } }))
  })
  return { root, folder, urls, source, service }
}

test('M115 未配置时仅报告本机状态，错误证书、平台、地址或公钥拒绝启用', async t => {
  const root = directory(t)
  const disabled = new DesktopUpdates(root, undefined, unreachable, unreachable)
  await disabled.check()
  assert.equal(disabled.command('status').phase, 'unavailable')
  for (const verb of ['check', 'enable', 'install']) assert.throws(() => disabled.command(verb))
  assert.deepEqual(readdirSync(root), [])
  assert.throws(() => signing(process.platform === 'win32', true, {}))
  assert.deepEqual(signing(false, false, { CONSORS_UPDATE_BASE: base }), { build: 116 })
  assert.throws(() => signing(false, false, { CONSORS_DESKTOP_BUILD: '0' }))
  for (const bad of [{ base: 'http://example.invalid/' }, { base: base + '../' }, { base: base + '?token=x' },
    { base: 'https://user@example.invalid/' }, { target: 'darwin-arm64' }, { publisher: 'abc' },
    { publicKey: 'wrong' }, { build: 65536 }, { version: '1.02.3' }])
    assert.throws(() => channel({ ...config, ...bad }, target))
  const mac = channel({ ...config, target: 'darwin-arm64', publisher: 'A1B2C3D4E5' }, 'darwin-arm64')
  assert.equal(filename(mac.target, mac), 'Consors-darwin-arm64-0.100.2-115.zip')
  assert.equal(release(envelope({ target: mac.target }), mac, issued).build, 116)
})

test('M115 精确字节验签，拒绝跨产品、跨源、过期、超长、重定向指令及未来清单', () => {
  assert.ok(compare({ version: '0.100.10', build: 1 }, config) > 0)
  assert.throws(() => release(envelope({}, generateKeyPairSync('ed25519').privateKey), config, issued))
  const forged = JSON.parse(envelope())
  forged.payload = JSON.parse(envelope({ build: 65535 })).payload
  assert.throws(() => release(Buffer.from(JSON.stringify(forged)), config, issued))
  assert.throws(() => release(Buffer.alloc(8193), config, issued))
  for (const change of [{ target: 'darwin-arm64' }, { app: 'other' }, { base: base + 'beta/' },
    { expires: issued }, { issued: issued + 300001 }, { expires: issued + 32 * 86400000 },
    { url: base }, { size: 0 }, { size: 256 * 1024 ** 2 + 1 }, { sha256: 'wrong' }, { version: '1.2.3.4' }])
    assert.throws(() => release(envelope(change), config, issued))
})

test('M115 构建候选包、离线签清单、版本和包摘要回读，换包或错钥不写清单', async t => {
  const root = directory(t), artifact = join(root, 'sample'), folder = join(root, 'updates')
  writeFileSync(artifact, bytes)
  await candidate(folder, config, artifact)
  const run = key => spawnSync(process.execPath, ['scripts/sign-desktop-update.mjs', folder], {
    input: key.export({ format: 'pem', type: 'pkcs8' }), encoding: 'utf8',
  })
  const manifest = join(folder, target + '.json')
  assert.notEqual(run(generateKeyPairSync('ed25519').privateKey).status, 0)
  assert.throws(() => readFileSync(manifest))
  assert.equal(run(privateKey).status, 0)
  assert.equal(release(readFileSync(manifest), config, Date.now()).sha256, next.sha256)
  rmSync(manifest)
  writeFileSync(join(folder, filename(target, config)), 'changed')
  assert.notEqual(run(privateKey).status, 0)
  assert.throws(() => readFileSync(manifest))
})

test('M115 固定路径分块下载、缓存复核、系统校验与备份后才交接，重启区分成功和中断', async t => {
  const events = []
  const { root, folder, urls, service } = fixture(t, (_, item, path) => {
    assert.equal(item.build, 116)
    assert.deepEqual(readFileSync(path), bytes)
    events.push('verify')
    return { path, discard: unreachable, recheck() { events.push('recheck') } }
  })
  await Promise.all([service.check(), service.check()])
  assert.deepEqual(urls, [base + target + '.json', base + 'Consors-win32-x64-0.100.2-116.exe'])
  assert.equal(service.status().phase, 'ready')
  assert.equal(service.status().received, bytes.length)
  assert.equal(JSON.stringify(service.status()).includes(base), false)
  await service.check()
  assert.equal(urls.length, 3)
  assert.equal(new DesktopUpdates(root, config, unreachable).status().phase, 'ready')
  assert.deepEqual(await service.install(async () => { events.push('backup') }),
    { handoff: join(folder, 'Setup.exe'), sha256: next.sha256 })
  assert.deepEqual(events, ['verify', 'backup', 'recheck'])
  await assert.rejects(service.install(unreachable))
  assert.equal(new DesktopUpdates(root, config, unreachable).status().result, 'incomplete')
  writeFileSync(join(folder, 'pending'), '0.100.2/116')
  assert.equal(new DesktopUpdates(root, { ...config, build: 116 }, unreachable).status().result, 'installed')
  assert.equal(readdirSync(folder).includes('Setup.exe'), false)
})

test('M115 同版无需下载，拒绝降级、缓存回退、超量与错误摘要，重新检查可恢复', async t => {
  const { service, source, urls, folder } = fixture(t)
  source.manifest = envelope({ build: 115 })
  await service.check()
  assert.equal(service.status().phase, 'current')
  source.manifest = envelope({ build: 114 })
  await service.check()
  assert.equal(service.status().phase, 'error')
  assert.equal(urls.length, 2)
  source.manifest = envelope()
  for (const file of [Buffer.alloc(bytes.length + 1), Buffer.alloc(bytes.length), bytes.subarray(0, 4)]) {
    source.file = file
    await service.check()
    assert.equal(service.status().phase, 'error')
    assert.deepEqual(readdirSync(folder), [])
  }
  source.file = bytes
  await service.check()
  assert.equal(service.status().phase, 'ready')
  source.manifest = envelope({ build: 115 })
  await service.check()
  assert.equal(service.status().phase, 'error')
  await assert.rejects(service.install(unreachable))
})

test('M115 下载后篡改、系统拒绝与备份失败均阻止交接并清理候选', async t => {
  const { service, folder } = fixture(t)
  await service.check()
  writeFileSync(join(folder, 'Setup.exe'), Buffer.alloc(bytes.length))
  await assert.rejects(service.install(unreachable))
  await service.check()
  writeFileSync(join(folder, 'latest.json'), envelope({ build: 117 }))
  await assert.rejects(service.install(unreachable))
  let discarded = false
  const rejected = fixture(t, () => { throw Error('invalid publisher') })
  await rejected.service.check()
  await assert.rejects(rejected.service.install(unreachable), /invalid publisher/)
  const failed = fixture(t, () => ({ path: 'mock', discard() { discarded = true } }))
  await failed.service.check()
  await assert.rejects(failed.service.install(async () => { throw Error('disk full') }), /disk full/)
  assert.ok(discarded)
  assert.equal(readdirSync(failed.folder).includes('pending'), false)
})

test('M115 与真实本机服务联调，拒绝错配身份，关闭服务并生成可恢复备份后交接', async t => {
  const start = process.cwd()
  const { root, service } = fixture(t, (_, __, path) => ({ path, discard: unreachable }))
  await service.check()
  process.chdir(root)
  const runtime = new DesktopRuntime(config.version)
  try {
    // This fixture replaces only the update transport and platform verifier.
    runtime.updates = service
    const raw = JSON.stringify({ active: 'venue', companies: [{ id: 'venue', name: '测试', staff: [], tasks: [] }] })
    const binding = await runtime.run('workspace', '', { op: 'link', source: 'new', id: null, client: 'a'.repeat(48), raw })
    const wrong = await runtime.run('update', '', { action: 'install', binding: { ...binding, client: 'b'.repeat(48) } })
    assert.equal(wrong.active, true)
    assert.ok(wrong.error)
    const installed = await runtime.run('update', '', { action: 'install', binding })
    assert.equal(installed.sha256, next.sha256)
    const { sets } = await runtime.run('workspace', '', { op: 'status' })
    assert.equal(sets.length, 1)
    assert.deepEqual(await runtime.run('workspace', '', { op: 'restore', id: binding.id, slot: sets[0].slot }), { ok: true })
  } finally {
    await runtime.close()
    process.chdir(start)
  }
})

test('M115 只在用户选择后检查，偏好跨启动保存，取消或关闭不留下半包', async t => {
  const root = directory(t)
  let count = 0
  const request = async (url, { signal }) => {
    count++
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error()), { once: true }))
  }
  const service = new DesktopUpdates(root, config, unreachable, request)
  service.start()
  assert.equal(count, 0)
  assert.equal(service.command('enable').phase, 'checking')
  service.start()
  assert.equal(count, 1)
  service.command('cancel')
  await wait(10)
  assert.equal(service.status().phase, 'idle')
  const again = new DesktopUpdates(root, config, unreachable, request)
  assert.equal(again.status().automatic, true)
  again.start()
  assert.equal(count, 2)
  again.command('disable')
  service.command('disable')
  await wait(10)
  assert.equal(again.status().phase, 'idle')
  assert.deepEqual(readdirSync(join(root, 'desktop-updates')), [])
})
