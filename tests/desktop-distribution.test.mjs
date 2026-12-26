import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync, linkSync } from 'node:fs'
import { distributionServer } from '../backend/dist/http/distribution.js'
import { Distribution } from '../backend/dist/modules/distribution/service.js'
import { settings, assets, installerName, publication } from '../backend/dist/modules/distribution/protocol.js'
import { DistributionFiles, candidateReceipt } from '../backend/dist/infrastructure/updates/distribution-files.js'
import { DesktopUpdates } from '../backend/dist/infrastructure/updates/desktop-updates.js'
import { filename } from '../backend/dist/infrastructure/updates/manifest.js'
import { probe } from '../backend/dist/infrastructure/updates/probe.js'

const base = 'https://updates.example.invalid/stable/'
const day = 86400000
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const page = readFileSync('frontend/distribution.html', 'utf8')

async function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'consors-feed-'))
  const root = join(folder, 'origin')
  mkdirSync(root)
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const env = { CONSORS_UPDATE_BASE: base, CONSORS_UPDATE_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    CONSORS_APPLE_TEAM: 'A1B2C3D4E5', CONSORS_WINDOWS_CERT: 'C'.repeat(40), CONSORS_DISTRIBUTION_ROOT: root }
  const pins = settings(env)
  const [mac, win] = pins
  const service = new Distribution(pins, await DistributionFiles.at(root))
  const cli = (...args) => spawnSync(process.execPath, ['backend/dist/bootstrap/distribution.js', ...args], { encoding: 'utf8', env })
  const sign = (pin, build = 116, change = '') => {
    const config = { ...pin, build, version: '0.100.2' }
    const source = mkdtempSync(join(folder, 'signed-'))
    const update = Buffer.from('synthetic ' + config.target + ' ' + build + change)
    const medium = Buffer.from('synthetic disk image ' + build + change)
    writeFileSync(join(source, filename(pin.target, config)), update)
    const hasImage = pin === mac
    if (hasImage) writeFileSync(join(source, installerName(pin.target, config)), medium)
    writeFileSync(join(source, 'candidate.json'), JSON.stringify({
      config, sha256: digest(update), installer: hasImage ? digest(medium) : undefined,
    }))
    const result = spawnSync(process.execPath, ['scripts/sign-desktop-update.mjs', source], {
      input: privateKey.export({ type: 'pkcs8', format: 'pem' }), encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr)
    return source
  }
  async function publish(pin, source, now = Date.now) {
    const writer = new Distribution(pins, await DistributionFiles.at(root, source), now)
    return writer.publish(pin.target, await candidateReceipt(source, pin.target))
  }
  return { root, env, pins, mac, win, service, cli, sign, publish }
}

async function listen(t, service) {
  const server = distributionServer(service, page, base)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = (name, init = {}) => fetch(origin + '/stable/' + name, init)
  // Only substitute the transport. The actual controller, streaming body,
  // signature checks, file repository and client download logic run normally.
  const request = async (url, init) => {
    assert.ok(url.startsWith(base))
    const response = await get(url.slice(base.length), init)
    return new Response(response.body, { status: response.status, headers: response.headers })
  }
  return { get, request, origin }
}

test('M116 真实签名命令、两端发布、桌面客户端和外部读回使用同一批字节', async t => {
  const { root, pins, mac, win, cli, sign, service } = await fixture(t)
  const { get, request } = await listen(t, service)
  assert.equal((await get('readyz')).status, 503)
  assert.equal(cli('publish', mac.target, sign(mac)).status, 0)
  assert.equal(cli('check').status, 1)
  const partial = await (await get('')).text()
  assert.match(partial, /Consors-darwin-arm64-0\.100\.2-116\.dmg/)
  assert.doesNotMatch(partial, /Consors-win32-x64-/)
  assert.equal(cli('publish', win.target, sign(win)).status, 0)
  assert.equal(cli('check').status, 0)
  assert.equal((await get('readyz')).status, 200)
  const html = await (await get('')).text()
  assert.match(html, /Consors-win32-x64-0\.100\.2-116\.exe/)
  assert.doesNotMatch(html, /{{|<script|candidate\.json|\.zip/)
  const sums = await (await get('SHA256SUMS')).text()
  assert.equal(sums.trim().split('\n').length, 3)
  for (const pin of pins) {
    const item = await probe(pin, request)
    assert.equal(item.build, 116)
    assert.ok(html.includes(item.installer.sha256))
    assert.deepEqual(await candidateReceipt(root, pin.target), item.receipt)
    const current = new DesktopUpdates(mkdtempSync(join(root, 'client-')),
      { ...pin, version: '0.100.2', build: 115 }, assert.fail, request)
    await current.check()
    assert.equal(current.status().phase, 'ready')
    const cached = new DesktopUpdates(mkdtempSync(join(root, 'current-')),
      { ...pin, version: '0.100.2', build: 116 }, assert.fail, request)
    await cached.check()
    assert.equal(cached.status().phase, 'current')
    assert.ok(assets(item).every(asset => sums.includes(asset.sha256 + '  ' + asset.name)))
  }
})

test('M116 只提供当前签名版本，支持 HEAD 和字节范围，拒绝目录、其他文件和写入', async t => {
  const { root, mac, service, publish, sign } = await fixture(t)
  const item = await publish(mac, sign(mac))
  writeFileSync(join(root, 'candidate.json'), 'not public')
  const { get, origin } = await listen(t, service)
  const { name, size } = item.installer
  const head = await get(name, { method: 'HEAD' })
  assert.equal(Number(head.headers.get('content-length')), size)
  assert.match(head.headers.get('content-disposition'), /attachment/)
  assert.equal(await head.text(), '')
  const cut = range => get(name, { headers: { range } })
  const partial = await cut('bytes=0-2')
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get('content-range'), 'bytes 0-2/' + size)
  assert.equal(await partial.text(), 'syn')
  assert.equal(await (await cut('bytes=-3')).text(), '116')
  assert.equal((await cut('bytes=8-1')).status, 416)
  assert.equal((await cut('bytes=0-1,2-3')).status, 416)
  for (const file of ['candidate.json', 'desktop-updates/Setup.exe', 'app.zip', name + '?x', '%2fetc', '../package.json'])
    assert.equal((await get(file)).status, 404)
  assert.equal((await fetch(origin + '/')).status, 404)
  assert.equal((await get(name, { method: 'PUT', body: 'bad' })).status, 405)
  assert.equal((await get('darwin-arm64.json')).headers.get('cache-control'), 'no-store, no-transform')
  assert.equal((await get('darwin-arm64.json', { method: 'DELETE' })).status, 405)
})

test('M116 签名、平台、更新源、发布者、安装包和时效独立校验，失败时保留原版本', async t => {
  const { mac, win, sign, service, publish } = await fixture(t)
  const old = await publish(mac, sign(mac))
  const source = sign(mac, 117)
  const receipt = await candidateReceipt(source, mac.target)
  const item = publication(receipt, mac, Date.now())
  for (const pin of [win, { ...mac, base: base + 'other/' }, { ...mac, publisher: 'B1C2D3E4F5' }])
    assert.throws(() => publication(receipt, pin, Date.now()))
  const altered = JSON.parse(receipt)
  altered.signature = JSON.parse(old.receipt).signature
  assert.throws(() => publication(Buffer.from(JSON.stringify(altered)), mac, Date.now()))
  assert.throws(() => publication(receipt, mac, item.expires))
  writeFileSync(join(source, item.installer.name), Buffer.alloc(item.installer.size))
  await assert.rejects(publish(mac, source))
  assert.equal((await service.state(mac.target)).item.build, 116)
  await assert.rejects(publish(mac, sign(mac, 115)))
  await assert.rejects(publish(mac, sign(mac, 116, 'other')))
  const renewal = await publish(mac, sign(mac))
  assert.equal(renewal.sha256, old.sha256)
  await publish(mac, sign(mac, 117))
  assert.equal((await service.state(mac.target)).item.build, 117)
})

test('M116 发布锁、异常中断、暂停恢复、文件变更和链接均不暴露未校验数据', async t => {
  const { root, win, pins, service, sign, publish, cli } = await fixture(t)
  const source = sign(win)
  const guard = join(root, '.publishing')
  mkdirSync(guard)
  await assert.rejects(publish(win, source))
  assert.deepEqual(readdirSync(root), ['.publishing'])
  rmSync(guard, { recursive: true })
  const item = await publish(win, source)
  const { get } = await listen(t, service)
  const name = item.update.name, path = join(root, name)
  assert.equal((await get(name)).status, 200)
  assert.equal(cli('pause', win.target).status, 0)
  assert.equal((await get(name)).status, 503)
  assert.equal((await get(win.target + '.json')).status, 503)
  await publish(win, source)
  assert.equal((await service.state(win.target)).status, 'paused')
  assert.equal(cli('resume', win.target).status, 0)
  const expired = new Distribution(pins, await DistributionFiles.at(root), () => item.expires + day)
  assert.equal((await expired.state(win.target)).status, 'unavailable')
  const alias = join(root, 'alias')
  linkSync(path, alias)
  assert.equal((await get(name)).status, 503)
  rmSync(alias)
  assert.equal((await get(name)).status, 200)
  writeFileSync(path, Buffer.alloc(item.size))
  assert.equal((await get(name)).status, 503)
  assert.equal((await get(win.target + '.json')).status, 503)
  await service.pause(win.target, true)
  await assert.rejects(service.pause(win.target, false))
  assert.equal((await service.state(win.target)).status, 'paused')
})

test('M116 无正式配置或候选凭据时阻止上线，错误信息不回显输入', async t => {
  const { cli, env, win, root } = await fixture(t)
  assert.throws(() => settings({ ...env, CONSORS_UPDATE_PUBLIC_KEY: '' }))
  assert.throws(() => settings({ ...env, CONSORS_UPDATE_BASE: 'http://example.invalid/' }))
  assert.equal(cli('publish', 'unknown', root).status, 1)
  const failed = cli('publish', win.target, root)
  assert.equal(failed.status, 1)
  assert.ok(!failed.stderr.includes(root))
  assert.ok(!failed.stderr.includes(env.CONSORS_UPDATE_PUBLIC_KEY))
  assert.deepEqual(readdirSync(root), [])
})
