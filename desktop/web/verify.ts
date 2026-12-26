// Only the native --self-test process enables this isolated local extraction.
import { callHarness } from '../../frontend/infrastructure/transport/employees'
import { post } from '../../frontend/infrastructure/transport/http'
import { action } from './client'
import { repair, status } from './workspace'
import { desktopClient } from '../../frontend/infrastructure/transport/desktop'
import { prepareSnapshot } from '../../frontend/modules/platform/application/cloud'
import { identity } from '../../frontend/infrastructure/transport/client'
import { storeKey } from '../../shared/domain/office/model'
import { readWorkspace } from '../../frontend/modules/platform/application/storage'

async function verifyAttachment() {
  if ((await desktopClient?.updates('status'))?.phase !== 'unavailable') throw Error('自检不应联网更新。')
  await action('settings')
  const select = () => document.querySelector<HTMLSelectElement>('select[aria-label="切换经营模块"]')
  for (let i = 0; i < 50 && !select(); i++) await pause()
  const menu = select()
  if (!menu || menu.value !== '62') throw Error('无法从桌面设置返回工作台。')
  menu.value = '71'
  menu.dispatchEvent(new Event('change', { bubbles: true }))
  await pause()
  const picker = document.querySelector<HTMLInputElement>('input[aria-label="选择本单资料"]')
  const target = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="授权资料"]')
  if (!picker || !target) throw Error('无法选择资料。')
  const material = '最终确认名额为 28 人。'
  const files = new DataTransfer()
  files.items.add(new File([material], '最终确认.md', { type: 'text/markdown' }))
  picker.files = files.files
  picker.dispatchEvent(new Event('change', { bubbles: true }))
  const button = () => Array.from(document.querySelectorAll('button')).find(b => b.textContent === '放入本单草稿')
  for (let i = 0; i < 50 && !button(); i++) await pause()
  if (!button() || target.value || !picker.closest('.hr-capability')?.textContent?.includes('最终确认.md'))
    throw Error('选中文件时不应自动授权。')
  button()!.click()
  await pause()
  if (target.value !== material || document.querySelector<HTMLInputElement>('input[aria-label="授权本工作单"]')?.checked !== false)
    throw Error('资料草稿与授权应分开。')
}

async function pauseReload(): Promise<never> {
  await new Promise(resolve => setTimeout(resolve, 10000))
  throw Error('未能重新打开工作区。')
}

const pause = () => new Promise(resolve => setTimeout(resolve, 100))

// Report only a bounded stage number, never an error string or workspace data.
export async function verifyOffice(mark: (step: number) => void) {
  mark(13)
  for (let i = 0; i < 120 && !document.querySelector('#root canvas'); i++) await pause()
  const canvas = document.querySelector<HTMLCanvasElement>('#root canvas')
  if (!canvas?.getContext('webgl2') || !canvas.width) throw Error('办公室未就绪。')
  const current = () => readWorkspace(localStorage.getItem(storeKey)!)
  const archive = desktopClient!.workspace
  const stageKey = 'consors:probe:workspace'
  const step = sessionStorage.getItem(stageKey)
  if (step) {
    mark(24)
    const [stage, company, originalClient] = step.split('|')
    if (current().companies.length !== 2 || current().active !== company || identity() !== originalClient)
      throw Error('工作区未按原编号恢复。')
    const sets = await archive.list()
    if (stage === 'backup' && sets.length === 1) {
      sessionStorage.setItem(stageKey, 'restore|' + company + '|' + originalClient)
      mark(25)
      await archive.maintain('restore', sets[0].slot)
    } else if (stage === 'restore' && sets.length === 2) {
      sessionStorage.setItem(stageKey, 'repair|' + company + '|' + originalClient)
      await archive.flush()
      localStorage.removeItem('consors:duty:v1')
      localStorage.removeItem(storeKey)
      let refused = false
      try { identity() } catch { refused = true }
      if (!refused) throw Error('身份缺失时不应继续写入。')
      mark(26)
      await repair(await status())
    } else if (stage === 'repair' && sets.length === 2) {
      mark(27)
      await verifyAttachment()
      await action('hide')
      return
    } else throw Error('工作区备份未就绪。')
    // Navigation replaces this document. Never report success from a stale page.
    await pauseReload()
    return
  }
  mark(14)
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
  mark(15)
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
  mark(16)
  if (await desktopClient!.alerts() !== 'off') throw Error('自检不允许系统通知。')
  mark(28)
  // The first activity read can overlap the imported company's initial
  // receipt sync. Only retry this read while the same company is active.
  let baseline = false
  for (let i = 0; i < 10; i++) {
    if (current().active !== company) throw Error('自检期间公司已切换。')
    try {
      await desktopClient!.resolve(company, 'latest')
      baseline = true
      break
    } catch { await pause() }
  }
  if (!baseline) throw Error('无法读取当前公司的初始待办。')
  mark(29)
  await callHarness(company, {
    op: 'submit', id: 'review', approved: true, owner: 'lin', engine: 'local',
    goal: '请核对人数。', source: '书店开放日最终确认名额为 28 人。', grants: [], limit: 6,
    employees: [{ id: 'lin', name: '林夏', role: '主编',
      profile: { model: '', system: '', tools: ['draft_markdown', 'build_brief'] } }],
  }).catch(error => {
    if (typeof error === 'string') mark(31)
    else if (error instanceof TypeError) mark(32)
    else if (error instanceof Error) {
      const known = [
        '页面授权已失效，请刷新页面重新连接。',
        '本机服务缺少员工后台，请从新版运行包重新启动服务。',
        '员工服务回执不匹配，操作结果未知，请先核对记录。',
        '请先启动本机服务，在服务版工作台中使用此功能。',
        '请检查参与人的模型与摘录权限。',
        '本机服务请求未确认，请先核对原单。',
        '本机服务未完成请求。',
      ].indexOf(error.message)
      if (known >= 0) mark(33 + known)
    }
    throw error
  })
  mark(17)
  const queued = await request({ action: 'submit', ticket: {
    id: 'one', kind: 'private', engine: 'extract', name: '本地摘录',
    target, role: '秘书', prompt: '整理主要信息',
    source: { id: 'doc', name: '记录.md', text: '书店开放日最终确认名额为二十八人。' },
    scope: { company, owner: 'secretary', source: 'doc', task: target },
  } })
  if (queued.jobs[0]?.status !== 'queued') throw Error('未接单。')
  mark(18)
  await action('hide')
  for (let i = 0; i < 80; i++) {
    await pause()
    const { jobs } = await request({ action: 'sync', pending: ['one'] })
    if (jobs.length === 1 && jobs[0].status === 'done' && jobs[0].result.output.body.includes('二十八人')) {
      sessionStorage.setItem(stageKey, 'backup|' + company + '|' + identity())
      mark(19)
      await action('wake')
      let opened = false
      for (let i = 0; i < 50 && !opened; i++) {
        await pause()
        opened = await action('inbox')
      }
      if (!opened) throw Error('后台待办未到达菜单。')
      mark(20)
      const selected = () => document.querySelector<HTMLSelectElement>('select[aria-label="选择后台工作单"]')
      for (let i = 0; i < 50 && selected()?.value !== 'review'; i++) await pause()
      if (selected()?.value !== 'review') throw Error('未返回原单。')
      mark(21)
      const save = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('另存 Markdown'))
      if (!save) throw Error('未找到另存入口。')
      save.click()
      for (let i = 0; i < 50 && !find('.desktop-receipt'); i++) await pause()
      if (!find('.desktop-receipt')?.textContent?.includes('已保存')) throw Error('写入失败。')
      mark(22)
      const after = await desktopClient!.resolve(company, 'latest')
      if (after.source !== 'harness' || after.root !== 'review') throw Error('保存不应签收。')
      mark(23)
      await archive.maintain('backup')
      return pauseReload()
    }
  }
  throw Error('未收到交稿。')
}
