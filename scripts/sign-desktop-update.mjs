import { createHash, createPrivateKey, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { channel, filename, release } from '../backend/dist/infrastructure/updates/manifest.js'

const folder = process.argv[2]
if (!folder || process.argv.length !== 3 || process.stdin.isTTY)
  throw Error('用法 node scripts/sign-desktop-update.mjs 更新候选目录 < 离线私钥文件')
const { config, sha256 } = JSON.parse(readFileSync(join(folder, 'candidate.json'), 'utf8'))
const checked = channel(config, config.target)
const { base, target, version, build } = checked
const file = readFileSync(join(folder, filename(target, checked)))
if (sha256 !== createHash('sha256').update(file).digest('hex')) throw Error('候选文件与构建记录不符。')
const issued = Date.now()
const payload = Buffer.from(JSON.stringify({
  app: 'com.consors.office.desktop', target, version, build, base, size: file.length, sha256,
  issued, expires: issued + 30 * 86400000,
}))
const pem = readFileSync(0)
let key
try { key = createPrivateKey(pem) } finally { pem.fill(0) }
if (key.asymmetricKeyType !== 'ed25519') throw Error('需要 Ed25519 更新密钥。')
const envelope = Buffer.from(JSON.stringify({
  payload: payload.toString('base64'), signature: sign(null, payload, key).toString('base64'),
}))
release(envelope, checked, issued)
writeFileSync(join(folder, target + '.json'), envelope, { flag: 'wx', flush: true })
console.log('已核验更新清单', target, version, build, sha256)
