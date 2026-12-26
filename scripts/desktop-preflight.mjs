import { execFileSync } from 'node:child_process'
import { channel } from '../backend/dist/infrastructure/updates/manifest.js'
import { signing } from './desktop-signing.mjs'
import { readFileSync } from 'node:fs'

const target = process.argv[2]
if (process.argv.length !== 3 || !['darwin-arm64', 'win32-x64'].includes(target))
  throw Error('请指定 darwin-arm64 或 win32-x64。')
const windows = target === 'win32-x64'
const required = ['CONSORS_UPDATE_BASE', 'CONSORS_UPDATE_PUBLIC_KEY', ...(windows
  ? ['CONSORS_WINDOWS_CERT', 'CONSORS_TIMESTAMP_URL']
  : ['CONSORS_MAC_IDENTITY', 'CONSORS_APPLE_TEAM', 'CONSORS_NOTARY_PROFILE'])]
const missing = required.filter(name => !process.env[name])
if (missing.length) {
  console.error('缺少以下配置\n' + missing.join('\n'))
  process.exitCode = 1
} else {
  let stage = '原生平台、证书与构建号'
  try {
    const options = signing(windows, true)
    stage = '更新源、公钥与版本'
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    channel({ ...options.channel, target, version, build: options.build, publisher: options.publisher }, target)
    const check = (name, args) => execFileSync(name, args, { stdio: 'ignore', timeout: 15000 })
    stage = 'Node.js 24.10.0 和 Rust 工具链'
    if (process.version !== 'v24.10.0' || process.platform + '-' + process.arch !== target) throw Error()
    check('cargo', ['-V'])
    if (windows) {
      stage = 'SignTool、NSIS 与当前用户代码签名证书'
      check('where.exe', ['signtool.exe'])
      check(process.env.MAKENSIS || 'makensis', ['/VERSION'])
      check('powershell.exe', ['-NoLogo', '-NonInteractive', '-NoProfile', '-Command',
        '$cert = Get-ChildItem Cert:\\CurrentUser\\My -CodeSigningCert | Where-Object Thumbprint -eq $env:CONSORS_WINDOWS_CERT; ' +
        'if (!$cert -or !$cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date) -or $cert.NotBefore -gt (Get-Date)) { exit 1 }'])
    } else {
      stage = 'Apple 公证工具'
      for (const tool of ['notarytool', 'stapler', 'swiftc']) check('/usr/bin/xcrun', ['--find', tool])
    }
    console.log('本机配置预检通过', target, version, options.build, '未尝试签名、公证或发布。')
  } catch {
    console.error('请核对' + stage + '。')
    process.exitCode = 1
  }
}
