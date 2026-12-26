import { execFileSync } from 'node:child_process'
import { lstatSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { Prepare } from './desktop-updates.ts'

function run(binary: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return execFileSync(binary, args, {
    encoding: 'utf8', timeout: 30000, maxBuffer: 65536, windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'], env,
  }).trim()
}

// Paths come exclusively from the installed runtime and the private cache.
// PowerShell receives no interpolated commands or command line from the feed.
export const prepare: Prepare = (config, item, path) => {
  if (process.platform === 'win32' && config.target === 'win32-x64') {
    const { SystemRoot, LOCALAPPDATA } = process.env
    if (!SystemRoot || !LOCALAPPDATA ||
      dirname(process.execPath).toLowerCase() !== join(LOCALAPPDATA, 'Programs', 'Consors Desktop', 'app').toLowerCase())
      throw Error()
    const check = [
      '$ErrorActionPreference = "Stop"',
      '$s = Get-AuthenticodeSignature -LiteralPath $env:CONSORS_PACKAGE',
      'if ($s.Status -ne "Valid" -or !$s.TimeStamperCertificate -or $s.SignerCertificate.Thumbprint -ne $env:CONSORS_PUBLISHER) { exit 1 }',
      '$v = [Diagnostics.FileVersionInfo]::GetVersionInfo($env:CONSORS_PACKAGE)',
      'if ("$($v.FileMajorPart).$($v.FileMinorPart).$($v.FileBuildPart).$($v.FilePrivatePart)" -ne $env:CONSORS_VERSION) { exit 1 }',
      'Write-Output "verified"',
    ].join('\n')
    const verified = run(join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoLogo', '-NonInteractive', '-NoProfile', '-Command', check], {
        ...process.env, windir: SystemRoot, CONSORS_PACKAGE: path, CONSORS_PUBLISHER: config.publisher,
        CONSORS_VERSION: item.version + '.' + item.build,
      })
    if (verified !== 'verified') throw Error()
    return { path, discard() {} }
  }
  if (process.platform !== 'darwin' || config.target !== 'darwin-arm64') throw Error()
  const current = resolve(dirname(process.execPath), '../..')
  if (!current.endsWith('.app') || !lstatSync(current).isDirectory()) throw Error()
  const folder = mkdtempSync(join(dirname(current), '.consors-upgrade-'))
  const discard = () => rmSync(folder, { recursive: true, force: true })
  try {
    run('/usr/bin/ditto', ['-x', '-k', path, folder])
    const app = join(folder, 'Consors Desktop.app')
    if (!lstatSync(app).isDirectory()) throw Error()
    const requirement = 'anchor apple generic and identifier "com.consors.office.desktop" and certificate leaf[subject.OU] = "' +
      config.publisher + '" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
    const recheck = () => {
      if (!lstatSync(folder).isDirectory() || !lstatSync(app).isDirectory()) throw Error()
      run('/usr/bin/codesign', ['--verify', '--strict', '--deep', '-R=' + requirement, app])
    }
    recheck()
    run('/usr/sbin/spctl', ['--assess', '--type', 'execute', app])
    const field = (name: string) => run('/usr/bin/plutil',
      ['-extract', name, 'raw', '-o', '-', join(app, 'Contents/Info.plist')])
    if (field('CFBundleVersion') !== String(item.build) || field('CFBundleShortVersionString') !== item.version)
      throw Error()
    return { path: app, discard, recheck }
  } catch (error) {
    discard()
    throw error
  }
}
