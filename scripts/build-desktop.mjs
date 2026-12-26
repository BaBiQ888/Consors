import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, link, symlink, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { signing, authenticode, candidate, notarize, zip } from './desktop-signing.mjs'
import { installer, ico } from './windows-installer.mjs'
import { icon62 } from './build-mac.mjs'
import { backendTypes } from './backend-types.mjs'
import { buildBundles } from './build-meta.mjs'
import { serviceBundles, bundlePath } from './build-output.mjs'
import { releaseFile } from './release-inputs.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const desktop = join(root, 'desktop')
const args = process.argv.slice(2)
const windows = args[0] === '--windows'
if (windows) args.shift()
const signed = args[0] === '--signed'
if (signed) args.shift()
delete process.env.CONSORS_DESKTOP_UPDATES
const options = signing(windows, signed)
let config
const target = !windows ? 'aarch64-apple-darwin' :
  process.platform === 'win32' ? 'x86_64-pc-windows-msvc' : 'x86_64-pc-windows-gnu'
const sha = value => createHash('sha256').update(value).digest('hex')
const run = (tool, args, cwd = root) => execFileSync(tool, args, { cwd, stdio: 'inherit' })
const metadata = JSON.parse(await releaseFile(root, 'package.json'))

// Keep both platforms on the reviewed Node distribution. Cross builds use
// the unmodified Windows zip, including its own license next to node.exe.
if (process.version !== 'v24.10.0' || (!windows && (process.platform !== 'darwin' || process.arch !== 'arm64')))
  throw Error('请使用官方 Node.js 24.10.0。Mac 包需要 Apple Silicon，Windows 包请指定 --windows。')
const node = windows && process.env.CONSORS_WINDOWS_NODE ? resolve(process.env.CONSORS_WINDOWS_NODE) : process.execPath
const nodeLicense = await readFile(resolve(dirname(node), windows ? 'LICENSE' : '../LICENSE'))
const binaryHash = windows ? '93d6b1a22733fb035b19649041c0574b1a890df75ebce9d5e6e1bbe35d12b4a8'
  : '9e759d34d97af8a71b75854d20af297794611155406997f06d796b5e0f6d573b'
const licenseHash = windows ? 'b4c7840e841ab8f14543646bd941d01a459fb0f8ce1249244341b2a63272ca79'
  : '537308465103a306d0e3eecf42632b4ff1b48aaaec044e9fc10a78c81fd00b34'
if (sha(await readFile(node)) !== binaryHash || sha(nodeLicense) !== licenseHash)
  throw Error('内置运行时或许可与核对版本不一致。请使用对应架构的官方压缩包。')
const withImage = args.at(-1) === '--dmg'
if (withImage) args.pop()
if ((windows && withImage) || (args.length && (args.length !== 2 || args[0] !== '--out' ||
    !args[1] || (!windows && !args[1].endsWith('.app')))))
  throw Error('请使用 --out 指定新的 Windows 输出目录或 Mac .app 路径。--dmg 仅限 Mac。')
const dest = resolve(args[1] || (windows ? 'dist/Consors Windows' : 'dist/Consors Desktop.app'))
const image = dest.slice(0, -4) + '.dmg'
async function absent() {
  for (const file of [dest, ...(withImage ? [image] : []), ...(!windows && options.channel ? [dest + '.updates'] : [])])
    if (await lstat(file).catch(error => { if (error.code !== 'ENOENT') throw error }))
      throw Error('应用或安装镜像已存在，请使用 --out 指定新路径。')
}

async function notices(assets) {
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
    if (target.endsWith('-gnu') && pkg.name === 'webview2-com-sys') {
      const loader = await readFile(join(dir, 'x64/WebView2Loader.dll'))
      if (sha(loader) !== '8427b1fc58ec707813e5c0a51eb5d69397bb333250a7b891be4d3b123f1e0f1c')
        throw Error('WebView2 加载程序与核对版本不一致。')
      await writeFile(join(assets, 'WebView2Loader.dll'), loader)
    }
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
    ...outputs.filter(file => !/^backend\/dist\/(?:modules\/distribution\/|infrastructure\/updates\/(?:distribution-files|probe)\.js$|(?:http|bootstrap)\/distribution\.js$)/.test(file)),
    ...Object.keys(serviceBundles).map(bundlePath),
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
  const app = join(stage, windows ? 'Office' : 'Consors Desktop.app')
  const bin = windows ? app : join(app, 'Contents/MacOS')
  const assets = windows ? app : join(app, 'Contents/Resources')
  await mkdir(bin, { recursive: true })
  await mkdir(assets, { recursive: true })
  const outputs = await backendTypes({ check: false })
  if (options.channel) {
    const { channel } = await import('../backend/dist/infrastructure/updates/manifest.js')
    const id = windows ? 'win32-x64' : 'darwin-arm64'
    config = channel({ ...options.channel, publisher: options.publisher, version: metadata.version,
      build: options.build, target: id }, id)
  }
  await buildBundles()
  run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'desktop', '--noEmit'])
  for (const [dir, names] of [['ui', ['index.html', 'office.js', 'office.css', 'NOTICE.txt']], ['icons', ['icon.png', 'icon.ico']]]) {
    const folder = join(desktop, dir)
    await mkdir(folder, { recursive: true })
    if (!(await lstat(folder)).isDirectory() ||
      (await readdir(folder, { withFileTypes: true })).some(entry => !entry.isFile() || !names.includes(entry.name)))
      throw Error('桌面生成目录含未知资源或链接，请核对 ' + dir)
  }
  const png = icon62(true)
  await writeFile(join(desktop, 'icons/icon.png'), png)
  if (windows) await writeFile(join(desktop, 'icons/icon.ico'), ico(png))
  run(process.execPath, ['scripts/build-frontend.mjs', '--desktop'])
  // Debug assertions in dependencies can embed the builder's home and
  // registry paths even after the executable's debug symbols are stripped.
  const flags = process.env.CARGO_ENCODED_RUSTFLAGS?.split('\x1f') ??
    (process.env.RUSTFLAGS || '').split(/\s+/).filter(Boolean)
  const sysroot = execFileSync('rustc', ['--print', 'sysroot'], { cwd: desktop, encoding: 'utf8' }).trim()
  for (const [path, label] of [[homedir(), 'home'], ...(windows ? [[resolve(root, '..'), 'build']] : [[root, 'source']]), [sysroot, 'rust'],
    [process.env.CARGO_HOME || join(homedir(), '.cargo'), 'cargo']])
    flags.push('--remap-path-prefix=' + resolve(path) + '=/' + label)
  execFileSync('cargo', ['build', '--locked', '--jobs', '2', ...(signed ? ['--release'] : []), ...(windows ? ['--target', target] : [])], {
    cwd: desktop, stdio: 'inherit', env: { ...process.env,
      CONSORS_DESKTOP_BUILD: String(options.build),
      ...(config && { CONSORS_DESKTOP_UPDATES: JSON.stringify(config) }), CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
  })
  await runtimeFiles(join(assets, 'runtime'), outputs)
  const exe = join('target', windows ? target : '', signed ? 'release' : 'debug',
    windows ? 'consors-desktop.exe' : 'consors-desktop')
  await cp(join(desktop, exe), join(bin, windows ? 'Consors.exe' : 'Consors'))
  await cp(node, join(bin, windows ? 'node.exe' : 'node'))
  if (sha(await readFile(join(bin, windows ? 'node.exe' : 'node'))) !== binaryHash)
    throw Error('内置运行时复制校验失败。')
  await writeFile(join(assets, 'Node-LICENSE.txt'), nodeLicense)
  await writeFile(join(assets, 'Rust-NOTICES.txt'), await notices(assets))
  await cp(join(desktop, 'ui/NOTICE.txt'), join(assets, 'Web-NOTICES.txt'))
  if (windows) {
    if (target.endsWith('-gnu')) await lstat(join(assets, 'WebView2Loader.dll'))
    authenticode(options, join(bin, 'Consors.exe'))
    await installer(stage, desktop, metadata.version, options)
    if (config) await candidate(join(stage, 'updates'), config, join(stage, 'Consors-Setup-x64.exe'))
    await absent()
    await rename(stage, dest)
    console.log('Consors Desktop · Windows x64 · ' + (signed ? '已签名' : '未签名试用包') + ' · ' + dest)
  } else {
    await macPackage(app, bin, assets)
  }
} finally {
  await rm(stage, { recursive: true, force: true })
}

async function macPackage(app, bin, assets) {
  await writeFile(join(assets, 'Office.icns'), icon62())
  const plist = {
    CFBundleName: 'Consors Desktop', CFBundleDisplayName: 'Consors Desktop',
    CFBundleExecutable: 'Consors', CFBundleIdentifier: 'com.consors.office.desktop',
    CFBundlePackageType: 'APPL', CFBundleIconFile: 'Office.icns',
    CFBundleShortVersionString: metadata.version, CFBundleVersion: String(options.build),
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
  const sign = ['--force', '--sign', options.cert ?? '-', signed ? '--timestamp' : '--timestamp=none', '--options', 'runtime']
  run('/usr/bin/codesign', [...sign, '--entitlements', jit, join(bin, 'node')])
  run('/usr/bin/codesign', [...sign, app])
  run('/usr/bin/codesign', ['--verify', '--strict', join(bin, 'node')])
  run(join(bin, 'node'), ['-e', 'if (process.version !== "v24.10.0") process.exit(1)'])
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  if (signed) {
    const upload = join(stage, 'submit.zip')
    zip(app, upload)
    notarize(options, upload, app)
  }
  const dmg = join(stage, 'Consors.dmg')
  if (withImage) {
    const folder = join(stage, 'Install')
    await mkdir(folder)
    run('/usr/bin/ditto', [app, join(folder, 'Consors Desktop.app')])
    await symlink('/Applications', join(folder, 'Applications'))
    await writeFile(join(folder, '安装与升级.txt'), [
      'Consors Desktop · Apple Silicon · ' + metadata.version + ' (' + options.build + ')',
      '如已使用旧版，请先备份工作区并完全退出。保留旧应用与备份。',
      '将 Consors Desktop 拖入 Applications，推出磁盘镜像，再从应用程序打开。',
      '关闭窗口后，已接单的工作可能继续计费。从楼宇图标返回或按 ⌘Q 完全退出。',
      signed ? '此应用已使用开发者身份签名并通过 Apple 公证。' : '此包仅作本机验证，使用临时签名，未经 Apple 公证。请保留系统安全设置。',
    ].join('\n') + '\n')
    run('/usr/bin/hdiutil', ['create', '-volname', 'Consors Desktop', '-srcfolder', folder,
      '-fs', 'HFS+', '-format', 'UDZO', dmg])
    if (signed) {
      run('/usr/bin/codesign', ['--sign', options.cert, '--timestamp', dmg])
      run('/usr/bin/codesign', ['--verify', '--strict', dmg])
      notarize(options, dmg, dmg)
    }
    run('/usr/bin/hdiutil', ['verify', dmg])
  }
  if (config) await candidate(join(stage, 'updates'), config, app, withImage ? dmg : undefined)
  await absent()
  await rename(app, dest)
  if (withImage) {
    await link(dmg, image)
    console.log('SHA-256', sha(await readFile(image)))
  }
  if (config) await rename(join(stage, 'updates'), dest + '.updates')
  console.log('Consors Desktop · ' + (signed ? '已签名并公证' : '本机临时签名') + ' · ' + dest)
}
