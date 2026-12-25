// Only the native --self-test process enables this isolated local extraction.
import { post } from '../../frontend/infrastructure/transport/http'
import { action } from './client'
import { repair, status } from './workspace'
import { desktopClient } from '../../frontend/infrastructure/transport/desktop'
import { prepareSnapshot } from '../../frontend/modules/platform/application/cloud'
import { identity } from '../../frontend/infrastructure/transport/client'
import { storeKey } from '../../shared/domain/office/model'
import { readWorkspace } from '../../frontend/modules/platform/application/storage'

async function pauseReload(): Promise<never> {
  await new Promise(resolve => setTimeout(resolve, 10000))
  throw Error('未能重新打开工作区。')
}

const pause = () => new Promise(resolve => setTimeout(resolve, 100))

export async function verifyOffice() {
  for (let i = 0; i < 120 && !document.querySelector('#root canvas'); i++) await pause()
  const canvas = document.querySelector<HTMLCanvasElement>('#root canvas')
  if (!canvas?.getContext('webgl2') || !canvas.width) throw Error('办公室未就绪。')
  const current = () => readWorkspace(localStorage.getItem(storeKey)!)
  const archive = desktopClient!.workspace
  const stageKey = 'consors:probe:workspace'
  const step = sessionStorage.getItem(stageKey)
  if (step) {
    const [stage, company, originalClient] = step.split('|')
    if (current().companies.length !== 2 || current().active !== company || identity() !== originalClient)
      throw Error('工作区未按原编号恢复。')
    const sets = await archive.list()
    if (stage === 'backup' && sets.length === 1) {
      sessionStorage.setItem(stageKey, 'restore|' + company + '|' + originalClient)
      await archive.maintain('restore', sets[0].slot)
    } else if (stage === 'restore' && sets.length === 2) {
      sessionStorage.setItem(stageKey, 'repair|' + company + '|' + originalClient)
      await archive.flush()
      localStorage.removeItem('consors:duty:v1')
      localStorage.removeItem(storeKey)
      let refused = false
      try { identity() } catch { refused = true }
      if (!refused) throw Error('身份缺失时不应继续写入。')
      await repair(await status())
    } else if (stage === 'repair' && sets.length === 2) {
      await action('hide')
      return
    } else throw Error('工作区备份未就绪。')
    // Navigation replaces this document. Never report success from a stale page.
    await pauseReload()
    return
  }
  const original = current().companies[0]
  const { raw } = prepareSnapshot(original)
  const find = (selector: string) => document.querySelector<HTMLElement>(selector)
  find('button.brand')!.click()
  await pause()
  const field = find('input[aria-label="选择存档"]') as HTMLInputElement
  const transfer = new DataTransfer()
  transfer.items.add(new File([raw], 'sample.json', { type: 'application/json' }))
  field.files = transfer.files
  field.dispatchEvent(new Event('change', { bubbles: true }))
  const dialog = 'dialog[aria-label="核对公司存档"]'
  for (let i = 0; i < 50 && !find(dialog); i++) await pause()
  if (current().companies.length !== 1 || !find(dialog)?.textContent?.includes('副本')) throw Error('预览失败。')
  find(dialog + ' .primary')!.click()
  for (let i = 0; i < 50 && current().companies.length !== 2; i++) await pause()
  await desktopClient!.workspace.flush()
  const company = current().active, target = 'taskone'
  if (company === original.id || current().companies.length !== 2) throw Error('副本未写入。')
  const request = async (payload: object) => {
    const response = await post('duty', { company, client: identity(), ...payload }, undefined, '未连接')
    if (!response.ok) throw Error('服务自检失败。')
    return response.json()
  }
  const queued = await request({ action: 'submit', ticket: {
    id: 'one', kind: 'private', engine: 'extract', name: '本地摘录',
    target, role: '秘书', prompt: '整理主要信息',
    source: { id: 'doc', name: '记录.md', text: '书店开放日最终确认名额为二十八人。' },
    scope: { company, owner: 'secretary', source: 'doc', task: target },
  } })
  if (queued.jobs[0]?.status !== 'queued') throw Error('未接单。')
  await action('hide')
  for (let i = 0; i < 80; i++) {
    await pause()
    const { jobs } = await request({ action: 'sync', pending: ['one'] })
    if (jobs.length === 1 && jobs[0].status === 'done' && jobs[0].result.output.body.includes('二十八人')) {
      sessionStorage.setItem(stageKey, 'backup|' + company + '|' + identity())
      await action('show')
      await archive.maintain('backup')
      return pauseReload()
    }
  }
  throw Error('未收到交稿。')
}
