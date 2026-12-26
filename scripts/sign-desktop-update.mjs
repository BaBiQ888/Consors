import { createHash, createPrivateKey, sign } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { channel, filename, release } from '../backend/dist/infrastructure/updates/manifest.js'
import { installerName, publication, purpose } from '../backend/dist/modules/distribution/protocol.js'

const folder = process.argv[2]
if (!folder || process.argv.length !== 3 || process.stdin.isTTY)
  throw Error('用法 node scripts/sign-desktop-update.mjs 更新候选目录 < 离线私钥文件')

function inspect(name, expected) {
  const file = join(folder, name)
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > 256 * 1024 ** 2)
    throw Error('请核对候选文件类型和大小。')
  const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
  if (sha256 !== expected) throw Error('候选文件与构建记录不符。')
  return { sha256, size: stat.size }
}

const { config, sha256, installer } = JSON.parse(readFileSync(join(folder, 'candidate.json'), 'utf8'))
const checked = channel(config, config.target)
const { base, target, version, build, publisher } = checked
const update = inspect(filename(target, checked), sha256)
const medium = target === 'win32-x64' ? update :
  installer === undefined ? undefined : inspect(installerName(target, checked), installer)
const issued = Date.now()
const pem = readFileSync(0)
let key
try { key = createPrivateKey(pem) } finally { pem.fill(0) }
if (key.asymmetricKeyType !== 'ed25519') throw Error('需要 Ed25519 更新密钥。')
function envelope(record) {
  const payload = Buffer.from(JSON.stringify(record))
  return Buffer.from(JSON.stringify({
    payload: payload.toString('base64'), signature: sign(null, payload, key).toString('base64'),
  }))
}
const manifest = envelope({ app: 'com.consors.office.desktop', target, version, build, base, ...update,
  issued, expires: issued + 30 * 86400000 })
release(manifest, checked, issued)
const receipt = medium && envelope({ purpose, publisher, manifest: manifest.toString('base64'), ...medium })
const record = join(folder, target + '.distribution.json')
if (receipt) {
  publication(receipt, checked, issued)
  if (lstatSync(record, { throwIfNoEntry: false })) throw Error('请先保留旧的签名文件，使用新的签署目录。')
}
writeFileSync(join(folder, target + '.json'), manifest, { flag: 'wx', flush: true })
if (receipt) writeFileSync(record, receipt, { flag: 'wx', flush: true })
console.log(receipt ? '已核验分发凭据与更新清单' : '已核验更新清单，缺 DMG 无法分发', target, version, build, sha256)
