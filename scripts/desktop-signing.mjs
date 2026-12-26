import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const call = (tool, args) => execFileSync(tool, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
const fingerprint = /^[0-9A-F]{40}$/

export function signing(windows, signed, env = process.env) {
  const build = Number(env.CONSORS_DESKTOP_BUILD ?? 117)
  if (!Number.isInteger(build) || build < 1 || build > 65535) throw Error('无效的桌面构建号。')
  if (!signed) return { build }
  if (process.platform !== (windows ? 'win32' : 'darwin')) throw Error('正式签名须在对应系统执行。')
  const base = env.CONSORS_UPDATE_BASE, publicKey = env.CONSORS_UPDATE_PUBLIC_KEY
  if (!!base !== !!publicKey) throw Error('请同时提供更新地址与更新公钥。')
  const channel = base ? { base, publicKey } : undefined
  if (windows) {
    const cert = env.CONSORS_WINDOWS_CERT, timestamp = env.CONSORS_TIMESTAMP_URL
    if (!fingerprint.test(cert ?? '') || !/^https:\/\/[a-zA-Z0-9.-]+[a-zA-Z0-9/_.-]*$/.test(timestamp ?? '') ||
        new URL(timestamp).href !== timestamp) throw Error('需要 Windows 证书指纹和 HTTPS 时间戳服务。')
    return { build, channel, cert, timestamp, publisher: cert }
  }
  const cert = env.CONSORS_MAC_IDENTITY, profile = env.CONSORS_NOTARY_PROFILE, publisher = env.CONSORS_APPLE_TEAM
  if (!fingerprint.test(cert ?? '') || !/^[A-Z0-9]{10}$/.test(publisher ?? '') ||
      !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/.test(profile ?? ''))
    throw Error('需要 Developer ID Application 证书指纹、Team ID 和钥匙串公证配置。')
  const list = call('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'])
  if (!list.split('\n').some(line => line.includes(cert + ' "Developer ID Application: ') &&
      line.trimEnd().endsWith('(' + publisher + ')"'))) throw Error('没有匹配的 Developer ID Application。')
  return { build, channel, cert, profile, publisher }
}

export function authenticode({ cert, timestamp }, path) {
  if (!cert) return
  call('signtool.exe', ['sign', '/sha1', cert, '/fd', 'SHA256', '/tr', timestamp, '/td', 'SHA256', path])
  call('signtool.exe', ['verify', '/pa', '/all', '/tw', path])
}

export function zip(app, file) {
  call('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, file])
}

export function notarize({ profile }, submission, product) {
  const result = JSON.parse(call('/usr/bin/xcrun', ['notarytool', 'submit', submission,
    '--keychain-profile', profile, '--wait', '--output-format', 'json']))
  if (result.status !== 'Accepted') throw Error('Apple 未通过公证。请在公证服务中核查日志。')
  call('/usr/bin/xcrun', ['stapler', 'staple', product])
  call('/usr/bin/xcrun', ['stapler', 'validate', product])
  if (product.endsWith('.app')) call('/usr/sbin/spctl', ['--assess', '--type', 'execute', product])
}

export async function candidate(folder, config, source, image) {
  const { filename } = await import('../backend/dist/infrastructure/updates/manifest.js')
  await mkdir(folder)
  const path = join(folder, filename(config.target, config))
  if (config.target === 'win32-x64') await copyFile(source, path)
  else zip(source, path)
  const digest = async path => createHash('sha256').update(await readFile(path)).digest('hex')
  const sha256 = await digest(path)
  let installer
  if (image && config.target === 'darwin-arm64') {
    const { installerName } = await import('../backend/dist/modules/distribution/protocol.js')
    const dest = join(folder, installerName(config.target, config))
    await copyFile(image, dest)
    installer = await digest(dest)
  }
  await writeFile(join(folder, 'candidate.json'), JSON.stringify({ config, sha256, installer }), { flag: 'wx' })
}
