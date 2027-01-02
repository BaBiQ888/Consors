import { desktopClient } from '../../../../infrastructure/transport/desktop'
import { action, type BusinessModule } from './contracts'
import { approval, pick } from './orgSupport'
import { cloud } from './orgCloud'
import { orgCollaboration } from './orgCollaboration'
import { orgEnterprise } from './orgEnterprise'
import { orgOffice } from './orgOffice'
import { partnerships } from './orgPartnership'

type Command = 'status' | 'hide' | 'service' | 'notifications' | 'update' | 'test'
type Bridge = { postMessage: (op: Command) => Promise<unknown> }
function bridge() {
  if (typeof window === 'undefined' || window.location.protocol !== 'file:' || window.self !== window.top) return
  const host = window as Window & { webkit?: { messageHandlers?: { consors?: Bridge } } }
  const channel = host.webkit?.messageHandlers?.consors
  return typeof channel?.postMessage === 'function' ? channel : undefined
}

// The station has no native bridge. Its host may ask the user to review a
// fixed operation. The user agent only identifies support for the dialog.
function station() {
  if (typeof window === 'undefined' || window.self !== window.top ||
    window.location.href !== 'http://127.0.0.1:4399/' ||
    !document.querySelector('meta[name=consors-duty]') || typeof window.prompt !== 'function') return
  const version = document.querySelector<HTMLMetaElement>('meta[name=consors-version]')?.content
  const tags = window.navigator.userAgent.split(/\s+/)
  if (version && tags.includes('ConsorsService/' + version) && tags.includes('ConsorsReview/1')) return version
}

function requestReview(op: Exclude<Command, 'status'>, label: string, target: boolean) {
  const version = station()
  if (!version) throw Error('需使用当前版本的 Mac 本机服务窗口，普通网页无原生权限。离线主窗口可用客户端菜单。')
  if (op === 'service') return { observation: { service: true } }
  const request = 'ConsorsReview/1/' + (op === 'notifications' ? target ? 'enable' : 'disable' : op)
  const prefix = request + '/' + version + '/'
  return approval([label, 'Mac 本机服务窗口 · ' + version, '须在 Mac 上另行批准一次。'], async signal => {
    signal.throwIfAborted()
    if (station() !== version) throw Error('本机服务窗口已变化。')
    const receipt = window.prompt(request, '')
    if (receipt === prefix + 'cancelled') throw Error('本人已取消此项 Mac 操作。')
    if (receipt !== prefix + 'accepted' || station() !== version || signal.aborted)
      throw Error('Mac 操作未确认，请先核对客户端状态和系统授权。')
    return 'Mac 客户端已受理 · ' + label + '。实际结果以客户端为准。'
  // Window, reminder and update-check requests stay on this Mac, which asks again itself.
  }, 'local')
}

async function invoke(channel: Bridge, op: Command, signal: AbortSignal) {
  const version = document.querySelector<HTMLMetaElement>('meta[name=consors-version]')?.content
  const active = AbortSignal.any([signal, AbortSignal.timeout(10000)])
  active.throwIfAborted()
  if (!version || channel !== bridge()) throw Error('客户端来源已变化。')
  let abort!: () => void
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(Error('原生操作未确认，请先核对客户端。'))
    active.addEventListener('abort', abort, { once: true })
  })
  try {
    const reply = await Promise.race([channel.postMessage(op), stopped])
    active.throwIfAborted()
    if (!reply || typeof reply !== 'object' || channel !== bridge() ||
      !('version' in reply) || reply.version !== version ||
      !('updates' in reply) || typeof reply.updates !== 'boolean' ||
      !('notifications' in reply) || typeof reply.notifications !== 'boolean')
      throw Error('请核对 Mac 客户端版本和授权。')
    return { version, updates: reply.updates, notifications: reply.notifications }
  } finally {
    active.removeEventListener('abort', abort)
  }
}

function command(op: Exclude<Command, 'status'>, description: string) {
  return action(description, op === 'notifications' ? 'enabled' : '', async ({ signal }, { enabled }) => {
    const target = op === 'notifications' && pick(['yes', 'no'], enabled) === 'yes'
    const label = op === 'notifications' ? (target ? '开启' : '关闭') + '离线工作台未读提醒' : description
    if (desktopClient) {
      const client = desktopClient
      if (op === 'service') return { observation: { service: true } }
      if (op !== 'hide') throw Error('当前桌面版尚不支持这项系统操作。')
      return approval(['收起桌面窗口', '已接单的后台工作仍可继续。'], async active => {
        active.throwIfAborted()
        await client.hide()
        return '已请求收起窗口，请核对系统提示。'
      }, 'local')
    }
    const channel = bridge()
    if (!channel) return requestReview(op, label, target)
    const state = await invoke(channel, 'status', signal)
    if (op === 'test' && !state.notifications) throw Error('请先开启系统提醒。')
    if (op === 'update' && !state.updates) throw Error('客户端未配置签名更新源。')
    if (op === 'notifications' && state.notifications === target) return { observation: state }
    return approval([label, 'Mac 客户端 · ' + state.version], async active => {
      if (JSON.stringify(await invoke(channel, 'status', active)) !== JSON.stringify(state))
        throw Error('客户端状态已变化。')
      const result = await invoke(channel, op, active)
      if (op === 'notifications' && result.notifications !== target) throw Error('通知开关未确认，请检查系统授权。')
      return '已向客户端请求 · ' + label
    }, 'local')
  })
}

const mac: BusinessModule = {
  id: 62, name: 'Mac 客户端',
  scope: '检查是否支持逐次核准只用无参数 status。test 会请求系统提醒，仅限明确要求发送测试提醒。service 连接本机服务，update 请求检查签名更新，hide 收起窗口，notifications 按 enabled=yes 或 no 改变未读提醒。原生请求仍由 Mac 本人批准。',
  actions: {
    status: action('核对运行环境和 Mac 逐次核准支持。仅离线主窗口可读取通知和更新源状态', '', async ({ signal }) => {
      if (desktopClient) return { observation: { native: true, service: true, hide: true, notifications: await desktopClient.alerts() === 'on', updates: false } }
      const channel = bridge()
      return { observation: channel ? { native: true, ...await invoke(channel, 'status', signal) }
        : { native: false, macReview: !!station(), service: typeof document !== 'undefined' && !!document.querySelector('meta[name=consors-duty]') } }
    }),
    notifications: command('notifications', 'Mac 原生未读提醒，enabled 为 yes 或 no'),
    test: command('test', '请 Mac 发送一条固定测试提醒，需已开启系统提醒'),
    service: command('service', '请求连接本机服务 127.0.0.1:4399'),
    update: command('update', '检查签名更新，下载和安装分别核准'),
    hide: command('hide', '收起当前 Mac 窗口到菜单栏'),
  },
}
export const organization: BusinessModule[] = [...orgOffice, cloud, partnerships, ...orgCollaboration, ...orgEnterprise, mac]
