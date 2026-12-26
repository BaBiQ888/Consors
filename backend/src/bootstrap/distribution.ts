import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { distributionServer } from '../http/distribution.ts'
import { DistributionFiles, candidateReceipt } from '../infrastructure/updates/distribution-files.ts'
import { probe } from '../infrastructure/updates/probe.ts'
import { settings, targets, type Publication } from '../modules/distribution/protocol.ts'
import { Distribution } from '../modules/distribution/service.ts'

function print(item: Publication, warn = true) {
  console.log(item.target, item.version, item.build, '有效期至', new Date(item.expires).toISOString())
  if (item.expires - Date.now() <= 7 * 86400000) {
    console.warn('清单将在七天内过期，请离线续签。')
    if (warn && !process.exitCode) process.exitCode = 2
  }
}

async function main() {
  const [action, platform, source, ...extra] = process.argv.slice(2)
  const target = targets.find(t => t === platform)
  const scoped = action === 'publish' || action === 'pause' || action === 'resume'
  if (extra.length || (!scoped && !['serve', 'check', 'probe'].includes(action ?? '')) ||
      (scoped ? !target : platform !== undefined) || (action === 'publish' ? !source : source !== undefined)) {
    console.error('用法 distribution serve | check | probe | publish <平台> <候选目录> | pause <平台> | resume <平台>')
    process.exitCode = 1
    return
  }
  const pins = settings(process.env)
  if (action === 'probe') {
    for (const pin of pins) {
      try { print(await probe(pin)) } catch {
        console.error(pin.target, '公网读回失败，请核对 TLS、缓存与文件完整性。')
        process.exitCode = 1
      }
    }
    return
  }
  const root = process.env.CONSORS_DISTRIBUTION_ROOT
  if (!root) throw Error()
  const folder = source && resolve(source)
  const service = new Distribution(pins, await DistributionFiles.at(root, folder))
  if (target && action === 'publish' && folder) {
    print(await service.publish(target, await candidateReceipt(folder, target)), false)
    console.log('本地分发目录已切换。请检查暂停状态并执行外部读回。')
    return
  }
  if (target && (action === 'pause' || action === 'resume')) {
    await service.pause(target, action === 'pause')
    console.log(target, action === 'pause' ? '已暂停' : '已恢复')
    return
  }
  if (action === 'check') {
    for (const id of targets) {
      const state = await service.state(id)
      if (state.status === 'ready') print(state.item)
      else {
        console.error(id, state.status === 'paused' ? '已暂停' : '不可用，请检查凭据、有效期和文件。')
        process.exitCode = 1
      }
    }
    return
  }
  const port = Number(process.env.CONSORS_DISTRIBUTION_PORT ?? 4416)
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !pins[0]) throw Error()
  const page = await readFile(new URL('../../../frontend/distribution.html', import.meta.url), 'utf8')
  const server = distributionServer(service, page, pins[0].base)
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  console.log('桌面分发服务已启动，仅监听本机端口', port)
  const stop = () => {
    server.close()
    setTimeout(() => server.closeAllConnections(), 15000).unref()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

void main().catch(() => {
  console.error('分发操作失败。请核对配置、发布锁、版本、签名、摘要和目录权限。')
  process.exitCode = 1
})
