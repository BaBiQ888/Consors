import { renderPage } from '../../shared/contracts/session'
import { installDesktopClient } from '../../frontend/infrastructure/transport/desktop'
import { action, client, session } from './client'

const status = document.getElementById('startup')!
const message = document.getElementById('message')!
const retry = document.querySelector('button')!
let checking = false

function failure() {
  status.hidden = false
  message.textContent = '无法连接本机服务。请先保存草稿，重新打开工作台后核对原单。'
  retry.hidden = false
  if (checking) void action('failed')
}

async function boot() {
  checking = await action('ready')
  const current = await session()
  if (!current.duty || !current.token) throw Error('启动失败。')
  const tags = renderPage('<html><head></head></html>', current)
  const parsed = new DOMParser().parseFromString(tags, 'text/html')
  document.head.append(...parsed.head.querySelectorAll('meta'))
  installDesktopClient(client)
  await import('../../frontend/app/main')
  status.hidden = true
  if (checking) {
    const { verifyOffice } = await import('./verify')
    await verifyOffice()
    await action('passed')
  }
}

retry.onclick = () => location.reload()
window.addEventListener('consors-disconnected', failure)
void boot().catch(failure)
