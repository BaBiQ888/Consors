import { isEntry } from './is-entry.mjs'
// This script also runs from the portable distribution. No npm dependencies.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, lstat, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const xml = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const versionRx = /^(?:0|[1-9]\d{0,6})(?:\.(?:0|[1-9]\d{0,6})){2}$/

export function settings62(args, html) {
  const opts = new Map()
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i]
    if (
      !['--out', '--feed', '--public-key'].includes(key) ||
      opts.has(key) ||
      !args[i + 1] ||
      args[i + 1].startsWith('--')
    )
      throw Error('参数无效，请检查 --out、--feed 和 --public-key。')
    opts.set(key, args[i + 1])
  }
  const version = html
    .toString('utf8')
    .match(/<meta name="consors-version" content="([^"]+)">/)?.[1]
  if (!versionRx.test(version)) throw Error('请先生成带有效版本的 Consors.html。')
  const dest = resolve(opts.get('--out') ?? join(root, 'dist', 'Consors-v' + version + '.app'))
  if (!dest.endsWith('.app')) throw Error('输出路径应以 .app 结尾。')
  const feed = opts.get('--feed') ?? '',
    key = opts.get('--public-key') ?? ''
  if (feed || key) {
    if (
      !/^https:\/\/[a-zA-Z0-9.-]+\/[a-zA-Z0-9._/-]+\.json$/.test(feed) ||
      feed.length > 1024 ||
      new URL(feed).href !== feed
    )
      throw Error('更新清单需要固定的 HTTPS JSON 地址。')
    const bytes = Buffer.from(key, 'base64')
    if (bytes.length !== 32 || bytes.toString('base64') !== key || !bytes.some((v) => v))
      throw Error('请提供 32 字节 Ed25519 公钥的标准 Base64。')
  }
  return { version, dest, feed, key, hash: createHash('sha256').update(html).digest('hex') }
}

function info({ version, feed, key, hash }) {
  const strings = {
    CFBundleName: 'Consors',
    CFBundleDisplayName: 'Consors',
    CFBundleExecutable: 'Consors',
    CFBundleIdentifier: 'com.consors.office.mac',
    CFBundlePackageType: 'APPL',
    CFBundleIconFile: 'Office.icns',
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    CFBundleDevelopmentRegion: 'zh_CN',
    LSMinimumSystemVersion: '13.0',
    ConsorsDeskSHA256: hash,
    ConsorsFeedURL: feed,
    ConsorsReleaseKey: key,
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>\n' +
    Object.entries(strings)
      .map(([k, v]) => '<key>' + k + '</key><string>' + xml(v) + '</string>')
      .join('\n') +
    '\n<key>NSHighResolutionCapable</key><true/>\n<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>\n</dict></plist>\n'
  )
}

// A small arched office window in the workbench palette. ICNS supports PNG chunks.
export function icon62(single = false) {
  function uint(n) {
    const b = Buffer.alloc(4)
    b.writeUInt32BE(n)
    return b
  }
  const block = (tag, data) => Buffer.concat([Buffer.from(tag), uint(data.length + 8), data])
  function chunk(tag, data) {
    const body = Buffer.concat([Buffer.from(tag), data])
    return Buffer.concat([uint(data.length), body, uint(crc32(body))])
  }
  function png(size) {
    const pixels = Buffer.alloc(size * (size * 4 + 1))
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const u = ((x + 0.5) * 100) / size,
          v = ((y + 0.5) * 100) / size
        const du = Math.max(0, Math.abs(u - 50) - 24),
          dv = Math.max(0, Math.abs(v - 50) - 24)
        if (du * du + dv * dv > 400) continue
        const rim = (u - 50) ** 2 + Math.min(0, v - 47) ** 2
        const arch = v < 74 && rim < 24 ** 2
        const pane = v < 68 && rim < 18 ** 2 && Math.abs(u - 50) > 2 && Math.abs(v - 50) > 2
        const color =
          arch && !pane
            ? [237, 246, 225]
            : pane && u > 50 && v > 50
              ? [222, 180, 106]
              : [26, Math.round(89 - v * 0.28), 65]
        pixels.set([...color, 255], y * (size * 4 + 1) + 1 + x * 4)
      }
    return Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', Buffer.concat([uint(size), uint(size), Buffer.from([8, 6, 0, 0, 0])])),
      chunk('IDAT', deflateSync(pixels)),
      chunk('IEND', Buffer.alloc(0)),
    ])
  }
  if (single) return png(256)
  return block(
    'icns',
    Buffer.concat(
      [
        ['icp4', 16],
        ['icp5', 32],
        ['icp6', 64],
        ['ic07', 128],
        ['ic08', 256],
        ['ic09', 512],
        ['ic10', 1024],
      ].map(([tag, size]) => block(tag, png(size))),
    ),
  )
}

async function absent(dest) {
  try {
    await lstat(dest)
  } catch (e) {
    if (e.code === 'ENOENT') return
    throw e
  }
  throw Error('输出已存在，请选择未使用的 .app 路径。')
}
// Some upgraded Apple CLT installations leave both the old and new module
// map, each declaring SwiftBridging. Hide only an identical duplicate from
// this invocation. Never alter the installed SDK.
async function overlayFlags(temp) {
  const swiftc = execFileSync('/usr/bin/xcrun', ['--find', 'swiftc'], { encoding: 'utf8' }).trim()
  const folder = resolve(dirname(swiftc), '../include/swift')
  const old = join(folder, 'module.modulemap')
  const read = (path) => readFile(path, 'utf8').catch(() => '')
  const clean = (text) =>
    text
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n')
      .trim()
  const first = clean(await read(old))
  if (
    !first.includes('module SwiftBridging') ||
    first !== clean(await read(join(folder, 'bridging.modulemap')))
  )
    return []
  const empty = join(temp, 'empty'),
    spec = join(temp, 'overlay.json')
  await writeFile(empty, '')
  await writeFile(
    spec,
    JSON.stringify({
      version: 0,
      roots: [{ type: 'file', name: old, 'external-contents': empty }],
    }),
  )
  return ['-vfsoverlay', spec, '-Xcc', '-ivfsoverlay', '-Xcc', spec]
}
async function build() {
  if (process.platform !== 'darwin' || !['x64', 'arm64'].includes(process.arch))
    throw Error('请在 Mac 上使用 Xcode Command Line Tools 构建。')
  const html = await readFile(join(root, 'Consors.html'))
  const cfg = settings62(process.argv.slice(2), html)
  await absent(cfg.dest)
  await mkdir(dirname(cfg.dest), { recursive: true })
  const stage = await mkdtemp(join(dirname(cfg.dest), '.consors-build-'))
  const temp = await mkdtemp(join(tmpdir(), 'consors-swift-'))
  const app = join(stage, 'Consors.app')
  const contents = join(app, 'Contents'),
    resources = join(contents, 'Resources'),
    bin = join(contents, 'MacOS', 'Consors')
  const run = (file, args) => execFileSync(file, args, { stdio: 'inherit' })
  try {
    await mkdir(dirname(bin), { recursive: true })
    await mkdir(resources)
    await writeFile(join(resources, 'Consors.html'), html)
    await writeFile(join(resources, 'Office.icns'), icon62())
    await writeFile(join(contents, 'Info.plist'), info(cfg))
    run('/usr/bin/plutil', ['-lint', join(contents, 'Info.plist')])
    const arch = process.arch === 'x64' ? 'x86_64' : 'arm64'
    run('/usr/bin/xcrun', [
      'swiftc',
      '-parse-as-library',
      '-swift-version',
      '5',
      '-target',
      arch + '-apple-macosx13.0',
      '-module-cache-path',
      join(temp, 'modules'),
      ...(await overlayFlags(temp)),
      '-Osize',
      join(root, 'mac/Updates.swift'),
      join(root, 'mac/Consors.swift'),
      '-o',
      bin,
    ])
    run('/usr/bin/codesign', [
      '--force',
      '--sign',
      '-',
      '--timestamp=none',
      '--options',
      'runtime',
      app,
    ])
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
    run(bin, ['--self-test'])
    await absent(cfg.dest)
    await rename(app, cfg.dest)
    console.log('已构建 Consors ' + cfg.version + ' · ' + arch + ' · 本机临时签名 · ' + cfg.dest)
  } finally {
    await rm(stage, { recursive: true, force: true })
    await rm(temp, { recursive: true, force: true })
  }
}
if (isEntry(import.meta.url))
  build().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
