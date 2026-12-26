import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { authenticode } from './desktop-signing.mjs'
import { join } from 'node:path'

export function ico(png) {
  // One PNG-compressed 256px RGBA image, shared with the application icon.
  const header = Buffer.from('00000100010000000000010020000000000016000000', 'hex')
  header.writeUInt32LE(png.length, 14)
  return Buffer.concat([header, png])
}

// Only delete files included in the build. Unknown files keep their parent
// directory in place. Never walk the user's data directory at uninstall time.
export async function cleanupList(root, prefix = '') {
  const commands = []
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    if (!/^[a-zA-Z0-9_.-]+$/.test(entry.name)) throw Error('安装清单含不支持的文件名。')
    const path = prefix + entry.name
    const literal = '"$0\\' + path.replaceAll('/', '\\') + '"'
    if (entry.isFile()) commands.push('Delete ' + literal)
    else if (entry.isDirectory()) {
      commands.push('!insertmacro CheckFolder ' + literal, ...await cleanupList(root, path + '/'), 'RMDir ' + literal)
    } else throw Error('安装包不允许链接。')
  }
  return commands
}

export async function installer(stage, desktop, version, options) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('版本号不适用于 Windows 安装包。')
  const cleanup = await cleanupList(join(stage, 'Office'))
  await writeFile(join(stage, 'cleanup.nsh'), cleanup.join('\n') + '\n')
  const flag = process.platform === 'win32' ? '/' : '-'
  execFileSync(process.env.MAKENSIS || 'makensis', [
    flag + 'V2', flag + 'NOCD', flag + 'INPUTCHARSET', 'UTF8', flag + 'DVERSION=' + version,
    flag + 'DBUILD=' + options.build,
    ...(options.cert ? [flag + 'DCERT=' + options.cert, flag + 'DTIMESTAMP=' + options.timestamp] : []),
    join(desktop, 'windows/installer.nsi'),
  ], { cwd: stage, stdio: 'inherit' })
  await rm(join(stage, 'cleanup.nsh'))
  const name = 'Consors-Setup-x64.exe'
  authenticode(options, join(stage, name))
  const hash = createHash('sha256').update(await readFile(join(stage, name))).digest('hex')
  await writeFile(join(stage, 'SHA256SUMS.txt'), hash + '  ' + name + '\n')
  console.log('SHA-256', hash)
}
