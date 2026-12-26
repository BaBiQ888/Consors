import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cleanupList, ico } from '../scripts/windows-installer.mjs'
import { icon62 } from '../scripts/build-mac.mjs'

const hash = data => createHash('sha256').update(data).digest('hex')
const output = process.env.CONSORS_WINDOWS_DIST

test('M114 托盘图标保留原始 256px PNG，锁定 Windows 构建依赖', async () => {
  const png = icon62(true)
  const icon = ico(png)
  assert.deepEqual([...icon.subarray(0, 8)], [0, 0, 1, 0, 1, 0, 0, 0])
  assert.equal(png.readUInt32BE(16), 256)
  assert.equal(icon.readUInt32LE(14), png.length)
  assert.deepEqual(icon.subarray(icon.readUInt32LE(18)), png)
  const { packages } = JSON.parse(await readFile('package-lock.json'))
  for (const platform of ['win32-x64', 'darwin-arm64']) {
    const item = packages['node_modules/@esbuild/' + platform]
    assert.equal(item.version, packages['node_modules/esbuild'].version)
    assert.match(item.integrity, /^sha512-/)
  }
})

test('M114 卸载只列出随包文件，拒绝安装脚本控制符和通配删除', async t => {
  const root = await mkdtemp(join(tmpdir(), '安装 清单 '))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'runtime'))
  await writeFile(join(root, 'runtime', 'desktop.js'), '')
  assert.deepEqual(await cleanupList(root), ['!insertmacro CheckFolder "$0\\runtime"', 'Delete "$0\\runtime\\desktop.js"', 'RMDir "$0\\runtime"'])
  await writeFile(join(root, '$INSTDIR'), '')
  await assert.rejects(cleanupList(root), /清单/)
})

function pe(bytes, machine, subsystem) {
  assert.equal(bytes.toString('ascii', 0, 2), 'MZ')
  const offset = bytes.readUInt32LE(60)
  assert.equal(bytes.readUInt32LE(offset), 0x4550)
  assert.equal(bytes.readUInt16LE(offset + 4), machine)
  assert.equal(bytes.readUInt16LE(offset + 24 + 68), subsystem)
}

test('M114 读回 Windows 安装包、图形程序、加载器和内置服务', { skip: !output }, async () => {
  const setup = 'Consors-Setup-x64.exe'
  const installer = await readFile(join(output, setup))
  pe(installer, 0x14c, 2) // NSIS Unicode bootstrap, x64 payload
  assert.equal((await readFile(join(output, 'SHA256SUMS.txt'), 'utf8')).trim(), hash(installer) + '  ' + setup)
  const asset = path => readFile(join(output, 'Office', path))
  const app = await asset('Consors.exe')
  pe(app, 0x8664, 2)
  const node = await asset('node.exe')
  pe(node, 0x8664, 3)
  assert.equal(hash(node), '93d6b1a22733fb035b19649041c0574b1a890df75ebce9d5e6e1bbe35d12b4a8')
  const license = (await asset('Node-LICENSE.txt')).toString('utf8').replaceAll('\r\n', '\n')
  // Windows ships the same root LICENSE as the Mac archive, with CRLF.
  assert.equal(hash(license), '537308465103a306d0e3eecf42632b4ff1b48aaaec044e9fc10a78c81fd00b34')
  if (app.includes('WebView2Loader.dll')) {
    const loader = await asset('WebView2Loader.dll')
    pe(loader, 0x8664, 3)
    assert.equal(hash(loader), '8427b1fc58ec707813e5c0a51eb5d69397bb333250a7b891be4d3b123f1e0f1c')
  }
  for (const name of ['Node-LICENSE.txt', 'Web-NOTICES.txt', 'Rust-NOTICES.txt',
    'runtime/backend/dist/bootstrap/desktop.js', 'runtime/shared/dist/contracts/session.js'])
    assert.ok((await asset(name)).length > 0, name)
})
