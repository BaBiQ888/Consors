import { renderPage } from '../../shared/contracts/session'
import { installDesktopClient } from '../../frontend/infrastructure/transport/desktop'
import { action, session, update } from './client'
import { connect, repair, reportResult, status } from './workspace'

const panel = document.getElementById('startup')!
const message = document.getElementById('message')!
const retry = document.querySelector('button')!
let checking = false
let checkpoint = 10

function failure(reason = '无法连接本机服务。请先保存草稿，重新打开工作台后核对原单。') {
  panel.hidden = false
  message.textContent = reason
  retry.hidden = false
  if (checking) void action('failed', checkpoint)
}

// Show one unobtrusive reminder per downloaded version. Only the settings
// panel can request the native confirmation and pause the workspace.
async function watchUpdates() {
  let shown = ''
  async function refresh() {
    const status = await update('status').catch(() => undefined)
    if (status?.phase === 'unavailable') return
    const version = status?.version + ' (' + status?.nextBuild + ')'
    if (status?.phase === 'ready' && shown !== version && !document.hidden) {
      shown = version
      const notice = document.createElement('button')
      notice.className = 'desktop-receipt desktop-update'
      notice.textContent = '新版 ' + version + ' 已下载，查看更新'
      notice.onclick = () => { notice.remove(); void action('settings') }
      document.body.append(notice)
      setTimeout(() => notice.remove(), 15000)
    }
    setTimeout(refresh, 30000)
  }
  await refresh()
}

async function boot() {
  checking = await action('ready')
  const current = await status()
  try {
    checkpoint = 11
    installDesktopClient(await connect(current, failure))
    checkpoint = 12
    const active = await session()
    if (!active.duty || !active.token) throw Error('启动失败。')
    const tags = renderPage('<html><head></head></html>', active)
    const parsed = new DOMParser().parseFromString(tags, 'text/html')
    document.head.append(...parsed.head.querySelectorAll('meta'))
    await import('../../frontend/app/main')
  } catch (error) {
    failure(error instanceof Error ? error.message : '工作区未就绪，请检查存储权限。')
    if (checking) return
    const offer = (label: string, slot?: string) => {
      const button = document.createElement('button')
      button.textContent = label
      let armed = false
      button.onclick = async () => {
        if (!armed) {
          armed = true
          button.textContent = '确认使用此存档，替换当前页面副本'
          return
        }
        for (const item of panel.querySelectorAll('button')) item.disabled = true
        try { await repair(current, slot) }
        catch (error) {
          failure(error instanceof Error ? error.message : '恢复未完成，请重新打开后核对。')
          retry.disabled = false
        }
      }
      panel.append(button)
    }
    if (current.state === 'ready') offer('恢复本机存档 · ' + current.name + ' 等 ' + current.count + ' 家公司')
    for (const item of current.sets)
      offer('从备份恢复 · ' + item.name + ' · ' + new Date(item.created).toLocaleString(), item.slot)
    return
  }
  panel.hidden = true
  if (!checking) void watchUpdates()
  const result = reportResult()
  if (result) {
    message.textContent = result
    panel.hidden = false
    setTimeout(() => { if (retry.hidden) panel.hidden = true }, 5000)
  }
  if (checking) {
    const { verifyOffice } = await import('./verify')
    await verifyOffice(step => { checkpoint = step })
    checkpoint = 30
    await action('passed')
  }
}

retry.onclick = () => location.reload()
window.addEventListener('consors-disconnected', () => {
  checkpoint = 1
  failure()
})
void boot().catch(() => failure())
