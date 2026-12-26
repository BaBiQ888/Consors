// Portable service and reproducible source snapshots. Keep runtime data, user models,
// local configuration and all credentials out of both, even in a dirty checkout.
import { readFile, readdir, writeFile, mkdir, lstat, link, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { zipSync, unzipSync } from 'fflate'
import { backendTypes } from './backend-types.mjs'
import { bundles } from './build-output.mjs'
import { buildBundles } from './build-meta.mjs'
import { backendContracts, frontendFiles, releaseFile, releasePath } from './release-inputs.mjs'

const output = await backendTypes()
await buildBundles({ check: true })
await buildBundles({ check: true, verification: true })
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const metadata = JSON.parse(await releaseFile(root, 'package.json'))
if (!/^\d+\.\d+\.\d+$/.test(metadata.version)) throw Error('版本号无效')
const name = 'Consors-v' + metadata.version
const dest = join(root, 'dist')
await mkdir(dest, { recursive: true })
if (!(await lstat(dest)).isDirectory()) throw Error('输出目录不应为链接。')
const required = [
  ...frontendFiles,
  ...backendContracts,
  'server/start.mjs',
  'package.json',
  'package-lock.json',
  'docs/guides/postgres.md',
  'docs/guides/sdk.md',
  'docs/M100.md',
  'docs/architecture/open-api.md',
  'docs/guides/evaluation.md',
  'scripts/speech/package.json',
  'scripts/speech/package-lock.json',
  'scripts/speech/install.mjs',
  'scripts/evaluate.mjs',
  'scripts/route-evaluation.mjs',
  'frontend/evaluation/index.html',
  'frontend/distribution.html',
  'deploy/consors-distribution.service',
  'deploy/distribution.env.example',
  'deploy/Caddyfile.distribution',
  'sdk/consors.mjs',
  'examples/open-work.mjs',
  'examples/open-app.mjs',
  'scripts/migrate-storage.mjs',
  'scripts/storage-import.mjs',
  'scripts/develop.mjs',
  'scripts/macos-api.mjs',
  'docs/guides/macos-api.md',
  '.env.example',
  'scripts/m30-check.mjs',
  'docs/examples/M29-上线评审.md',
  'docs/examples/协作软件对比-虚构示例.docx',
  'docs/examples/协作软件对比-虚构示例.pptx',
  'scripts/is-entry.mjs',
  'scripts/m31-check.mjs',
  'scripts/m32-check.mjs',
  'scripts/m40-check.mjs',
  'scripts/check-collaboration.mjs',
  'deploy/consors-cloud.service',
  'docs/M38-M42-验收.md',
  'docs/M15.md',
  'docs/M28-M32-验收.md',
  'docs/M33-M37-验收.md',
  'docs/M12.md',
  'docs/M18.md',
  'docs/M14.md',
  'docs/M22-server.md',
  'docs/M22.md',
  'docs/M13.md',
  'scripts/check-agents.mjs',
  'docs/M43-M47-验收.md',
  'docs/M48-M52-验收.md',
  'docs/M58-M62-验收.md',
  'scripts/worker60.mjs',
  'scripts/check-market.mjs',
  'mac/Consors.swift',
  'mac/Updates.swift',
  'scripts/build-mac.mjs',
  'scripts/check-work-storage.mjs',
  'scripts/check-harness.mjs',
  'docs/M68-M72-验收.md',
  'scripts/check-delivery.mjs',
  'docs/M63-M67-验收.md',
  'docs/M53-M57-验收.md',
  'shared/plugins/m55-sdk.mjs',
  'shared/plugins/m55-aftercare.json',
  'shared/plugins/review-deadlines.json',
  'scripts/check-aftercare.mjs',
  'shared/fixtures/browser-site.mjs',
  'scripts/check-workflow.mjs',
  ...[
    28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51,
    52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75,
    76, 77, 78, 79, 80, 81, 82, 83, 84, 85,
  ].map((n) => 'docs/M' + n + '.md'),
]
const extra = [
  '.dockerignore',
  'deploy/compose.yaml',
  'deploy/compose.dev.yaml',
  'deploy/init-dev.sql',
  'deploy/dev-postgres.sh',
  'deploy/Dockerfile',
  'deploy/init-database.sql',
  'deploy/start-station.sh',
  'deploy/health.mjs',
  'frontend/package.json',
  'backend/package.json',
  'backend/tsconfig.json',
  'backend/tsconfig.worker.json',
  'desktop/.gitignore',
  'desktop/Cargo.toml',
  'desktop/Cargo.lock',
  'desktop/build.rs',
  'desktop/src/main.rs',
  'desktop/src/service.rs',
  'desktop/src/system.rs',
  'desktop/src/update.rs',
  'desktop/src/mac.rs',
  'desktop/src/windows.rs',
  'desktop/src/windows/tray.rs',
  'desktop/src/windows/delivery.rs',
  'desktop/src/windows_rules.rs',
  'desktop/windows/installer.nsi',
  'desktop/windows/verify.ps1',
  '.github/workflows/desktop-windows.yml',
  'desktop/src/Mac.swift',
  'desktop/tauri.conf.json',
  'desktop/tsconfig.json',
  'desktop/web/index.html',
  'desktop/web/start.ts',
  'desktop/web/client.ts',
  'desktop/web/verify.ts',
  'desktop/web/workspace.ts',
  'scripts/check-market.d.mts',
  'shared/fixtures/browser-site.d.mts',
  'shared/plugins/m55-sdk.d.mts',
  'frontend/README.md',
  'backend/README.md',
  'shared/README.md',

  'README.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'THIRD_PARTY_NOTICES.md',
  '.github/ISSUE_TEMPLATE/bug_report.md',
  '.github/ISSUE_TEMPLATE/feature_request.md',
  '.github/pull_request_template.md',
  'agent.md',
  'AGENTS.md',
  'tsconfig.json',
  '.gitignore',
  '.gitattributes',
]
const files = new Map()
async function include(file) {
  if (files.has(file)) return
  files.set(file, await releaseFile(root, file))
}
async function collect(folder, pattern, recursive = false) {
  const path = await releasePath(root, folder, true)
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
    if (entry.isDirectory() && recursive && !['node_modules', 'dist'].includes(entry.name))
      await collect(folder + '/' + entry.name, pattern, true)
    if (entry.isFile() && pattern.test(entry.name)) await include(folder + '/' + entry.name)
  }
}
function metadataFor() {
  return { mtime: new Date(2000, 0, 1), os: 3, attrs: 0o100644 << 16 }
}
async function publish(suffix = '', filter = () => true) {
  const folder = name + suffix
  const archive = {}
  let sums = ''
  for (const file of [...files.keys()].filter(filter).sort()) {
    const bytes = files.get(file)
    archive[folder + '/' + file] = [bytes, metadataFor()]
    sums += sha(bytes) + '  ' + file + '\n'
  }
  archive[folder + '/SHA256SUMS'] = [new TextEncoder().encode(sums), metadataFor()]
  const bytes = zipSync(archive, { level: 6 })
  const extracted = unzipSync(bytes)
  for (const [file, content] of files) {
    if (!filter(file)) continue
    if (sha(extracted[folder + '/' + file]) !== sha(content)) throw Error('校验失败 ' + file)
  }
  const output = join(dest, folder + '.zip')
  const temp = join(dest, randomUUID() + '.tmp')
  await writeFile(temp, bytes, { flag: 'wx' })
  try {
    await link(temp, output)
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    if (!(await lstat(output)).isFile() || sha(await readFile(output)) !== sha(bytes))
      throw Error('已有同名版本且内容不同，请先保留旧版并更新版本号。')
  } finally {
    await unlink(temp)
  }
  console.log(sha(bytes), folder + '.zip', Object.keys(archive).length - 1 + ' 个文件')
}
for (const file of required) await include(file)
// Only the pinned runtime subset, including its original notices. Do not
// recursively ship third-party directories or machine-specific settings.
const playwrightFiles = JSON.parse(await releaseFile(root, 'vendor/playwright-checksums.json'))
for (const [file, hash] of Object.entries(playwrightFiles)) {
  if (!/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(file) || file.includes('..'))
    throw Error('依赖路径无效')
  const entry = 'vendor/playwright-core/' + file
  await include(entry)
  if (sha(files.get(entry)) !== hash) throw Error('浏览器运行库校验失败 ' + file)
}
await include('vendor/playwright-checksums.json')
for (const file of [...output, ...bundles]) await include(file)
const client = new Set([...frontendFiles, 'frontend/evaluation/index.html'])
const service = new Set([
  'package.json',
  'package-lock.json',
  'docs/guides/postgres.md',
  'docs/guides/sdk.md',
  'docs/M100.md',
  'docs/architecture/open-api.md',
  'docs/guides/evaluation.md',
  'scripts/speech/package.json',
  'scripts/speech/package-lock.json',
  'scripts/speech/install.mjs',
  'scripts/evaluate.mjs',
  'scripts/route-evaluation.mjs',
  'frontend/evaluation/index.html',
  'frontend/distribution.html',
  'deploy/consors-distribution.service',
  'deploy/distribution.env.example',
  'deploy/Caddyfile.distribution',
  'sdk/consors.mjs',
  'examples/open-work.mjs',
  'examples/open-app.mjs',
  'scripts/migrate-storage.mjs',
  'scripts/storage-import.mjs',
  'Makefile',
  'scripts/macos-api.mjs',
  'docs/guides/macos-api.md',
  '.env.example',
  'scripts/worker60.mjs',
  'scripts/check-market.mjs',
  'scripts/check-work-storage.mjs',
  'scripts/is-entry.mjs',
])
const runtime = new Set(files.keys())
await collect('backend/src', /\.ts$/, true)
for (const file of extra) await include(file)
for (const [path, pattern] of [
  ['frontend', /\.(ts|tsx|css)$/],
  ['shared', /\.(ts|mjs)$/],
  ['tests', /\.mjs$/],
  ['scripts', /\.mjs$/],

  ['vendor/pi', /^(?:LICENSE|.*\.(js|ts|md))$/],
  ['docs', /\.md$/],
])
  await collect(path, pattern, ['frontend', 'shared'].includes(path))
// New reference files require an explicit review before entering source archives.
for (const file of [
  'vendor/mediapipe/LICENSE',
  'vendor/mediapipe/NOTICE',
  'vendor/mediapipe/README.md',
  'vendor/mediapipe/face_detection_short_range.tflite',
  'vendor/mediapipe/face_landmark.tflite',
  'docs/assets/office-concept.png',
  'docs/assets/little-sun.blend',
  'scripts/export-showroom.py',
  'docs/assets/office-m1.png',
  'docs/assets/office-m10.png',
  'docs/assets/office-m24.png',
  'docs/assets/office-m3.png',
  'docs/assets/office-m6-night.png',
  'docs/assets/office-m9-tea.png',
  'docs/assets/office-m9.png',
  'docs/examples/M11-主管托管示例.json',
  'docs/examples/M11-团队简报.md',
  'docs/examples/M4-审阅示例.json',
  'docs/examples/M4-批准沿用封面-V1.png',
  'docs/examples/M4-批准稿.md',
  'docs/examples/M4-返工封面.png',
  'docs/examples/M4-返工稿.md',
  'docs/examples/M5-首单复验封面-V2.png',
  'docs/examples/M5-首单复验正文-V2.md',
  'docs/examples/M5-首发封面.png',
  'docs/examples/M5-首发稿.md',
  'docs/examples/M5-验收示例.json',
  'docs/examples/M6-资料核查.md',
  'docs/examples/M7-团队简报.md',
  'docs/examples/M7-成长示例.json',
  'docs/examples/M7-经验应用.md',
  'docs/examples/M8-AI员工示例.json',
  'docs/examples/M8-分工建议.md',
  'docs/examples/M8-核查回执.md',
  'docs/examples/选题会简报.md',
  'docs/examples/选题会记录.md',
  'docs/examples/首发封面.png',
  'docs/examples/首发文章.md',
  'docs/examples/首发选题会.md',
])
  await include(file)
for (const folder of [
  'docs/acceptance',
  'docs/architecture',
  'docs/development',
  'docs/guides',
  'docs/history',
  'docs/roadmap',
  '.specify/templates',
  '.specify/memory',
])
  await collect(folder, /\.md$/)
await collect('specs', /^(?:README\.md|catalog\.json|modules\.json)$/)
for (const id of Object.keys(JSON.parse(await releaseFile(root, 'specs/modules.json')))) {
  if (!/^M[1-9][0-9]*(?:\.5)?$/.test(id)) throw Error('不支持的模块编号')
  const dir = 'specs/' + id.slice(1).split('.')[0].padStart(3, '0') + '-m' + id.slice(1).padStart(2, '0')
  for (const file of ['spec.md', 'plan.md', 'tasks.md']) await include(dir + '/' + file)
}
// Keep the public download host independent of the office and signing tools.
const distribution = new Set([
  'package.json', 'backend/package.json', 'shared/package.json', 'shared/dist/contracts/agent-runtime.js',
  'backend/dist/bootstrap/distribution.js', 'backend/dist/http/distribution.js',
  'backend/dist/modules/distribution/service.js', 'backend/dist/modules/distribution/protocol.js',
  'backend/dist/infrastructure/updates/manifest.js', 'backend/dist/infrastructure/updates/distribution-files.js',
  'backend/dist/infrastructure/updates/probe.js', 'frontend/distribution.html', 'deploy/consors-distribution.service',
  'deploy/Caddyfile.distribution', 'deploy/distribution.env.example', 'docs/M116.md', 'THIRD_PARTY_NOTICES.md',
])
for (const file of distribution) if (!files.has(file)) throw Error('分发服务缺少 ' + file)
if (process.argv.includes('--check')) {
  console.log('已检查本地发布输入，共 ' + files.size + ' 个文件。未创建压缩包。')
} else {
  await publish('-distribution', file => distribution.has(file))
  await publish('-frontend', (file) => client.has(file))
  await publish(
    '-backend',
    (file) =>
      runtime.has(file) &&
      (service.has(file) ||
        (file.startsWith('backend/') && !file.endsWith('-verification.js')) ||
        file.startsWith('shared/') ||
        file.startsWith('vendor/')),
  )
  await publish('', (file) => runtime.has(file))
  await publish('-source', (file) => !/^(backend|shared)\/dist\//.test(file))
}
