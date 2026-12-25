import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, link, symlink, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { icon62 } from './build-mac.mjs'
import { backendTypes } from './backend-types.mjs'
import { buildBundles } from './build-meta.mjs'
import { serviceBundles, bundlePath } from './build-output.mjs'
import { releaseFile } from './release-inputs.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const desktop = join(root, 'desktop')
const target = 'aarch64-apple-darwin'
const sha = value => createHash('sha256').update(value).digest('hex')
const run = (tool, args, cwd = root) => execFileSync(tool, args, { cwd, stdio: 'inherit' })
const metadata = JSON.parse(await releaseFile(root, 'package.json'))

// This target is a local, ad hoc signed prototype. Only accept the reviewed Node binary.
if (process.platform !== 'darwin' || process.arch !== 'arm64' || process.version !== 'v24.10.0')
  throw Error('首版桌面包需使用 Apple Silicon Mac 和官方 Node.js 24.10.0 arm64。')
const nodeLicense = await readFile(resolve(dirname(process.execPath), '../LICENSE'))
if (sha(await readFile(process.execPath)) !== '9e759d34d97af8a71b75854d20af297794611155406997f06d796b5e0f6d573b' ||
    sha(nodeLicense) !== '537308465103a306d0e3eecf42632b4ff1b48aaaec044e9fc10a78c81fd00b34')
  throw Error('内置运行时或许可与核对版本不一致。')
const args = process.argv.slice(2)
const withImage = args.at(-1) === '--dmg'
if (withImage) args.pop()
if (args.length && (args.length !== 2 || args[0] !== '--out' || !args[1]?.endsWith('.app')))
  throw Error('请使用 --out 指定新的 .app 路径。')
const dest = resolve(args[1] || 'dist/Consors Desktop.app')
const image = dest.slice(0, -4) + '.dmg'
async function absent() {
  for (const file of withImage ? [dest, image] : [dest])
    if (await lstat(file).catch(error => { if (error.code !== 'ENOENT') throw error }))
      throw Error('应用或安装镜像已存在，请使用 --out 指定新路径。')
}

async function notices() {
  const { packages } = JSON.parse(execFileSync('cargo', [
    'metadata', '--locked', '--format-version', '1', '--filter-platform', target,
  ], { cwd: desktop, maxBuffer: 16 * 1024 * 1024 }))
  const parts = []
  for (const pkg of packages) {
    if (!pkg.source) {
      if (pkg.name !== 'consors-desktop' || pkg.version !== metadata.version)
        throw Error('请核对桌面版本和本地依赖。')
      continue
    }
    if (pkg.source !== 'registry+https://github.com/rust-lang/crates.io-index' || !pkg.license)
      throw Error('请检查 Rust 依赖来源与许可。')
    parts.push(pkg.name + ' ' + pkg.version + ' · ' + pkg.license,
      'https://crates.io/crates/' + pkg.name + '/' + pkg.version)
    const dir = dirname(pkg.manifest_path)
    for (const file of await readdir(dir, { withFileTypes: true })) {
      if (file.isFile() && /^(licen[sc]e|copying|notice|copyright)/i.test(file.name))
        parts.push(await readFile(join(dir, file.name), 'utf8'))
    }
  }
  return parts.join('\n\n')
}

async function runtimeFiles(directory, outputs) {
  const browser = JSON.parse(await releaseFile(root, 'vendor/playwright-checksums.json'))
  const entries = [
    ...outputs, ...Object.keys(serviceBundles).map(bundlePath),
    'shared/plugins/m55-sdk.mjs', 'shared/plugins/m55-aftercare.json',
    'shared/plugins/review-deadlines.json', 'shared/fixtures/browser-site.mjs',
    'scripts/check-market.mjs', 'scripts/is-entry.mjs', 'scripts/worker60.mjs',
    'vendor/playwright-checksums.json', 'THIRD_PARTY_NOTICES.md',
  ]
  const prefix = 'vendor/playwright-core/'
  for (const file of [...entries, ...Object.keys(browser).map(f => prefix + f)]) {
    const bytes = await releaseFile(root, file)
    if (file.startsWith(prefix) && sha(bytes) !== browser[file.slice(prefix.length)])
      throw Error('请核对浏览器运行库。')
    const path = join(directory, file)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, bytes)
  }
  await writeFile(join(directory, 'package.json'), JSON.stringify({ type: 'module', version: metadata.version }))
}

await absent()
await mkdir(dirname(dest), { recursive: true })
const stage = await mkdtemp(join(dirname(dest), '.desktop-'))
try {
  const app = join(stage, 'Consors Desktop.app')
  const bin = join(app, 'Contents/MacOS')
  const assets = join(app, 'Contents/Resources')
  await mkdir(bin, { recursive: true })
  await mkdir(assets, { recursive: true })
  const outputs = await backendTypes({ check: false })
  await buildBundles()
  run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'desktop', '--noEmit'])
  for (const [dir, names] of [['ui', ['index.html', 'office.js', 'office.css', 'NOTICE.txt']], ['icons', ['icon.png']]]) {
    const folder = join(desktop, dir)
    await mkdir(folder, { recursive: true })
    if (!(await lstat(folder)).isDirectory() ||
      (await readdir(folder, { withFileTypes: true })).some(entry => !entry.isFile() || !names.includes(entry.name)))
      throw Error('桌面生成目录含未知资源或链接，请核对 ' + dir)
  }
  await writeFile(join(desktop, 'icons/icon.png'), icon62(true))
  run(process.execPath, ['scripts/build-frontend.mjs', '--desktop'])
  // Debug assertions in dependencies can embed the builder's home and
  // registry paths even after the executable's debug symbols are stripped.
  const flags = process.env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ??
    (process.env.RUSTFLAGS || '').split(/\s+/).filter(Boolean)
  const sysroot = execFileSync('rustc', ['--print', 'sysroot'], { cwd: desktop, encoding: 'utf8' }).trim()
  for (const [path, label] of [[homedir(), 'home'], [root, 'source'], [sysroot, 'rust'],
    [process.env.CARGO_HOME || join(homedir(), '.cargo'), 'cargo']])
    flags.push('--remap-path-prefix=' + resolve(path) + '=/' + label)
  execFileSync('cargo', ['build', '--locked', '--jobs', '2'], {
    cwd: desktop, stdio: 'inherit', env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
  })
  await runtimeFiles(join(assets, 'runtime'), outputs)
  await cp(join(desktop, 'target/debug/consors-desktop'), join(bin, 'Consors'))
  await cp(process.execPath, join(bin, 'node'))
  await writeFile(join(assets, 'Node-LICENSE.txt'), nodeLicense)
  await writeFile(join(assets, 'Rust-NOTICES.txt'), await notices())
  await cp(join(desktop, 'ui/NOTICE.txt'), join(assets, 'Web-NOTICES.txt'))
  await writeFile(join(assets, 'Office.icns'), icon62())
  const plist = {
    CFBundleName: 'Consors Desktop', CFBundleDisplayName: 'Consors Desktop',
    CFBundleExecutable: 'Consors', CFBundleIdentifier: 'com.consors.office.desktop',
    CFBundlePackageType: 'APPL', CFBundleIconFile: 'Office.icns',
    CFBundleShortVersionString: metadata.version, CFBundleVersion: '113',
    LSMinimumSystemVersion: '13.0', CFBundleDevelopmentRegion: 'zh_CN',
  }
  await writeFile(join(app, 'Contents/Info.plist'), '<plist version="1.0"><dict>' +
    Object.entries(plist).map(([k, v]) => '<key>' + k + '</key><string>' + v + '</string>').join('') +
    '<key>NSHighResolutionCapable</key><true/></dict></plist>')
  run('/usr/bin/plutil', ['-lint', join(app, 'Contents/Info.plist')])
  // V8 requires MAP_JIT. Keep that entitlement off the shell, and drop
  // debugger access and library overrides from the development runtime.
  const jit = join(stage, 'node.plist')
  await writeFile(jit, '<plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>')
  const sign = ['--force', '--sign', '-', '--timestamp=none', '--options', 'runtime']
  run('/usr/bin/codesign', [...sign, '--entitlements', jit, join(bin, 'node')])
  run('/usr/bin/codesign', [...sign, app])
  run('/usr/bin/codesign', ['--verify', '--strict', join(bin, 'node')])
  run(join(bin, 'node'), ['-e', 'if (process.version !== "v24.10.0") process.exit(1)'])
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  const dmg = join(stage, 'Consors.dmg')
  if (withImage) {
    const folder = join(stage, 'Install')
    await mkdir(folder)
    await cp(app, join(folder, 'Consors Desktop M113.app'), { recursive: true })
    await symlink('/Applications', join(folder, 'Applications'))
    await writeFile(join(folder, '安装与升级.txt'), [
      'Consors Desktop · M113 · Apple Silicon 本机试用版',
      '如已使用旧版，请先备份工作区并完全退出。保留旧应用与备份。',
      '将 Consors Desktop M113 拖入 Applications，推出磁盘镜像，再从应用程序打开。',
      '关闭窗口后，已接单的工作可能继续计费。从楼宇图标返回或按 ⌘Q 完全退出。',
      '此包仅作本机验证，使用临时签名，未经 Apple 公证。请保留系统安全设置。',
    ].join('\n') + '\n')
    run('/usr/bin/hdiutil', ['create', '-volname', 'Consors Desktop', '-srcfolder', folder,
      '-fs', 'HFS+', '-format', 'UDZO', dmg])
    run('/usr/bin/hdiutil', ['verify', dmg])
  }
  await absent()
  await rename(app, dest)
  if (withImage) {
    await link(dmg, image)
    console.log('SHA-256', sha(await readFile(image)))
  }
  console.log('Consors Desktop · 本机临时签名 · ' + dest)
} finally {
  await rm(stage, { recursive: true, force: true })
}
