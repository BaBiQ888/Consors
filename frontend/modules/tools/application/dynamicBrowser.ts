// This ESM module is also loaded directly by Node from the portable release.
import * as site from '../../../../shared/fixtures/browser-site.mjs'
import { downloadFile } from '../../../infrastructure/files'

export const browserCsvHeader: string = site.head
const standard: string = site.initial
const table: (text: string) => string[][] = site.table
export const browserUploadSample = browserCsvHeader + '\n09:00,路演厅,16\n13:00,体验区,9'
export const browserSteps = {
  status: '检查浏览器',
  open: '打开站点',
  login: '登录演练账号',
  query: '查询场次',
  csv: '读取下载文件',
  upload: '上传场次表',
  close: '清除会话',
  reload: '刷新页面',
  read: '采集当前页面',
  click: '点击页面控件',
  search: '提交站内搜索',
}
export type DynamicBrowserCommand = {
  action: keyof typeof browserSteps
  query?: string
  text?: string
  index?: number
  site?: string
}
export type BrowserDemoView = { kind: 'demo'; logged: boolean; rows: string[][]; csv?: string }
export type BrowserPublicView = {
  kind: 'web'
  title: string
  origin: string
  url: string
  text: string
  labels: { label: string; kind: 'click' | 'search'; href?: string }[]
}
export type BrowserView = BrowserDemoView | BrowserPublicView
export function parseBrowserCsv(text: string) {
  const canonical = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n$/, '')
  table(canonical)
  return canonical
}
export function browserCsvFile(text: string) {
  return {
    name: '开放日场次.csv',
    text: parseBrowserCsv(text),
    goal: '汇总余位并把已核对的结果交给团队协商。',
  }
}
export function browserDemoFile() {
  return browserCsvFile(standard)
}
export function readBrowserUpload(file: Blob): Promise<string> {
  if (file.size > 16384) throw Error('请选择 16 KiB 以内的 UTF-8 表格。')
  if (file.text) return file.text()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('无法读取该表格。'))
    reader.onload = () => resolve(String(reader.result))
    reader.readAsText(file, 'UTF-8')
  })
}
export function saveBrowserFile(name: string, text: string) {
  downloadFile(name, text, name.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8')
}

// The page shown in the offline window runs the same DOM event handlers as
// the Playwright fixture. Only literal markup is installed in the shadow tree.
export function mountLocalSite(host: HTMLElement) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  const session: { member?: string; sheet?: string } = {}
  let blob: Blob | undefined
  let upload: (file: { text: () => Promise<string> }) => Promise<void>
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    root.querySelector<T>(selector)!
  function mount() {
    blob = undefined
    root.innerHTML = site.markup
    // Keep one set of accessible controls in the workspace. The miniature
    // website displays the live result, driven from that shared toolbar.
    const style = document.createElement('style')
    style.textContent = 'form, input, #download{display:none}'
    root.appendChild(style)
    upload = site.install(root, session, standard, (file: Blob) => {
      blob = file
    })
  }
  function fill(selector: string, value: string) {
    const field = find<HTMLInputElement>(selector)
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  function clear() {
    delete session.member
    delete session.sheet
    blob = undefined
    root.replaceChildren()
  }
  async function apply(cmd: DynamicBrowserCommand): Promise<BrowserDemoView> {
    let csv: string | undefined
    if (cmd.action === 'open') {
      clear()
      mount()
    } else if (cmd.action === 'reload') mount()
    else if (cmd.action === 'login') {
      fill('#guest', 'guest')
      find('#signin button').click()
    } else {
      if (!session.member) throw Error('请先登录演练账号。')
      if (cmd.action === 'query') {
        if (!cmd.query?.trim()) throw Error('请先填写关键词。')
        fill('#keyword', cmd.query)
        find('#search button').click()
      } else if (cmd.action === 'upload' && cmd.text) {
        const file = new Blob([parseBrowserCsv(cmd.text)], { type: 'text/csv' })
        await upload({ text: () => readBrowserUpload(file) })
      } else if (cmd.action === 'csv') {
        if (!root.querySelector('tbody tr')) throw Error('当前没有可下载的场次。')
        find('#download').click()
        if (!blob) throw Error('站点没有返回表格。')
        csv = parseBrowserCsv(await readBrowserUpload(blob))
      } else throw Error('本页演练不支持此操作。')
    }
    const rows = Array.from(root.querySelectorAll<HTMLTableRowElement>('tbody tr'), (r) =>
      Array.from(r.cells, (c) => c.textContent || ''),
    )
    if (csv && JSON.stringify(table(csv)) !== JSON.stringify(rows))
      throw Error('下载内容与显示结果不一致。')
    return { kind: 'demo', logged: !find('section').hidden, rows, csv }
  }
  return { apply, clear }
}

export function inspectBrowserResult(result: any, siteURL: string): BrowserView {
  if (typeof result?.session === 'string' && /^[a-f0-9]{48}$/.test(result.session)) {
    if (
      siteURL === 'demo' &&
      result.kind === 'demo' &&
      typeof result.logged === 'boolean' &&
      Array.isArray(result.rows) &&
      result.rows.length <= 30
    ) {
      const rows: string[][] = result.rows
      if (!rows.length && !result.csv) return { kind: 'demo', logged: result.logged, rows: [] }
      const body = [browserCsvHeader, ...rows.map((row) => row.join(','))].join('\n')
      if (
        result.logged &&
        JSON.stringify(table(body)) === JSON.stringify(rows) &&
        (result.csv === undefined || body === result.csv)
      )
        return { kind: 'demo', logged: result.logged, rows, csv: result.csv }
    }
    if (
      siteURL !== 'demo' &&
      result.kind === 'web' &&
      result.origin === new URL(siteURL).origin &&
      typeof result.url === 'string' &&
      new URL(result.url).origin === result.origin &&
      typeof result.title === 'string' &&
      typeof result.text === 'string' &&
      result.text.length <= 8000 &&
      Array.isArray(result.labels) &&
      result.labels.length <= 12 &&
      result.labels.every(
        (field: any) =>
          ['search', 'click'].includes(field.kind) &&
          (field.href === undefined ||
            (typeof field.href === 'string' && new URL(field.href).origin === result.origin)) &&
          typeof field.label === 'string' &&
          field.label.length <= 100,
      )
    )
      return {
        kind: 'web',
        origin: result.origin,
        url: result.url,
        title: result.title,
        labels: result.labels,
        text: result.text,
      }
  }
  throw Error('站点回执与本次访问不一致，已停止。')
}

export { dynamicRequest } from '../../../infrastructure/transport/connectors'
