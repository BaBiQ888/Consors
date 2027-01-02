import { sandboxItems } from '../../../../shared/contracts/sandbox'
import type { Company } from '../../../../shared/domain/office/model'
import { acceptedTaskSource, asText } from '../../../../shared/domain/projects/documents'
import { prepareDesktopFile } from '../../../../shared/domain/projects/desktopActions'
import { identity } from '../../platform/application/duty'
import { dynamicRequest } from '../../../infrastructure/transport/connectors'
import { runtime } from '../../tools/application/runtime'
import {
  appsRequest, calendarDraft, downloadDraft, downloadOffice, mailDraft, message, officeDraft, type Draft,
} from '../../tools/application/integrations'
import type { Effect } from '../../../../shared/application/autonomy'

type Args = Record<string, string | string[]>
type ResolveWork = (id: string, signal: AbortSignal) => Promise<Draft & { version: string }>
type OfficeResult = {
  observation: unknown
  preview?: string[]
  // Fixed per destination app below; missing means the owner is asked.
  effect?: Effect
  execute?: (signal: AbortSignal) => Promise<string>
}
const local = ['docx', 'xlsx', 'mail', 'calendar']
const online = ['outlook-mail', 'outlook-event', 'feishu', 'wecom', 'github']
const deliveries = online.filter(app => app !== 'github')
const invalid = '交付目标、资料或授权已变化，请重新核对。'
const uncertain = '应用回执未确认，请先核对发送记录，勿重复操作。'
function field(args: Args, key: string) {
  const value = args[key]
  if (value !== undefined && typeof value !== 'string') throw Error('请核对交付参数。')
  return value ?? ''
}

// The employee still chooses whether and how to use an allowed capability.
// Execution is protected by the existing per-call M96 approval and binding.
export function sandboxGrants(owner: string, tools: string[]) {
  if (!owner || new Set(tools).size !== tools.length) throw Error('请核对员工和沙箱工具。')
  return tools.map(tool => {
    const item = sandboxItems.find(x => x.tool === tool)
    if (!item) throw Error('沙箱工具不在受信目录内。')
    return { id: 'mcp:' + item.id, kind: 'mcp' as const, item, owners: [owner] }
  })
}

async function environment(company: string, signal: AbortSignal, requested = sandboxItems.map(x => x.tool)) {
  const status = await appsRequest({ action: 'catalog', company, client: identity() }, signal)
  if (!Array.isArray(status?.apps) || typeof status.sandbox !== 'boolean') throw Error('应用目录不可用。')
  const apps = online.filter(app => status.apps.includes(app))
  const sandbox: string[] = []
  if (status.sandbox) {
    if (requested.includes('desktop_text')) sandbox.push('desktop_text')
    if (requested.includes('browse_public')) {
      const browser = await dynamicRequest({ action: 'status' }, signal).catch(() => null)
      if (browser?.ready === true && Array.isArray(browser.origins) && browser.origins.length)
        sandbox.push('browse_public')
    }
    if (requested.includes('workspace_stats')) {
      const container = await runtime<{ ready: boolean }>({ action: 'status', language: 'javascript' }, signal)
        .catch(() => null)
      if (container?.ready === true) sandbox.push('workspace_stats')
    }
  }
  signal.throwIfAborted()
  return { apps, sandbox, reveal: sandbox.includes('desktop_text') && status.reveal === true }
}

export async function checkSandbox(company: string, tools: string[], signal: AbortSignal) {
  if (!tools.length) return
  const { sandbox } = await environment(company, signal, tools)
  if (!tools.every(name => sandbox.includes(name))) throw Error('服务所在机器未开启或无法使用指定的沙箱工具。')
}

// The model only sees source selectors. Full text goes to the human preview
// and, after confirmation, the selected destination. No credential is in args.
function sources(c: Company) {
  return [
    ...c.tasks.flatMap(task => task.state === 'done' && task.work?.body ? [{
      source: acceptedTaskSource(task), title: task.title, body: () => task.work!.body!,
    }] : []),
    ...(c.m18?.files ?? []).flatMap(file => {
      const last = file.versions.at(-1)
      return last ? [{
        id: file.id, version: String(file.versions.length),
        source: 'file/' + file.id + '/' + file.versions.length,
        title: last.title, body: () => asText(last.content, true),
      }] : []
    }),
  ]
}

async function material(c: Company, args: Args, signal: AbortSignal, resolveWork?: ResolveWork) {
  const source = field(args, 'source')
  const id = field(args, 'workId')
  const title = field(args, 'title')
  const body = field(args, 'body')
  if ([!!id, !!source, !!(title || body)].filter(Boolean).length !== 1)
    throw Error('请只选择一份原稿、工单或自拟内容。')
  if (id) {
    if (!resolveWork) throw Error('当前无法核对工单，请先检查工作状态。')
    return { ...await resolveWork(id, signal) }
  }
  if (source) {
    const row = sources(c).find(r => r.source === source)
    if (!row) throw Error('指定资料已变化，请重新查询目录。')
    return { title: row.title, body: row.body(), version: row.source }
  }
  if (!title || !body) throw Error('请同时提供标题和正文。')
  return { title, body, version: '' }
}

async function prepareDelivery(c: Company, args: Args, signal: AbortSignal, resolveWork?: ResolveWork): Promise<OfficeResult> {
  const app = field(args, 'app')
  const github = app === 'github'
  const day = field(args, 'day')
  const to = field(args, 'to')
  const calendar = app === 'calendar' || app === 'outlook-event'
  const company = c.id
  const client = identity()
  const binding = JSON.stringify(args)
  if ((!local.includes(app) && !online.includes(app)) || (github && Object.keys(args).length !== 1) ||
      (app !== 'mail' && to) || calendar !== !!day) throw Error('请核对应用、草稿收件人或日程日期。')
  const draft = github ? undefined : await material(c, args, signal, resolveWork)
  const text = draft ? message(draft) : ''
  if (draft && (!draft.title.trim() || /[\r\n\t]/.test(draft.title) ||
      !draft.body.trim() || draft.body.length > 80000)) throw Error('请核对标题与正文长度。')
  const context = { company, client, app, text, ...(day ? { day } : {}) }
  const preview: string[] = []
  let expires = Date.now() + 120000
  let issue: (approval: AbortSignal) => Promise<string>
  // Local files and drafts are downloads. GitHub only reads issues. Outlook,
  // Feishu and WeCom submit to an outside service.
  const effect: Effect = local.includes(app) ? 'local' : github ? 'read' : 'external'
  if (app === 'docx' || app === 'xlsx') {
    const file = officeDraft(draft!, app)
    preview.push('下载到本机 · ' + file.name, text)
    issue = async () => {
      downloadOffice(file)
      return '已请求下载 ' + file.name + '，请在浏览器中核对。'
    }
  } else if (app === 'mail' || app === 'calendar') {
    if (app === 'mail') mailDraft(draft!, to)
    else calendarDraft(draft!, day)
    preview.push(app === 'mail' ? '下载邮件草稿 · ' + (to || '未指定收件人') : '下载日历文件 · ' + day, text)
    issue = async () => {
      downloadDraft(draft!, app, to, day)
      return '已请求下载草稿，未外发或写入日历。'
    }
  } else {
    const ticket = await appsRequest({ action: 'preview', ...context }, signal)
    if (ticket?.app !== app || typeof ticket.nonce !== 'string' || !/^[a-f0-9]{48}$/.test(ticket.nonce) ||
        typeof ticket.label !== 'string' || !ticket.label || !Number.isSafeInteger(ticket.expires) ||
        ticket.expires <= Date.now() || ticket.expires > expires + 20000) throw Error(invalid)
    expires = ticket.expires
    const nonce: string = ticket.nonce
    preview.push((github ? '读取公开或授权仓库的议题并下载 · ' : '提交到 ') + app + ' · ' + ticket.label)
    if (text) preview.push(text)
    issue = async approval => {
      const result = await appsRequest({ ...context, action: 'run', nonce, confirmed: true }, approval)
      if (github) {
        if (!Array.isArray(result?.issues) || result.issues.length > 20) throw Error('仓库读取未确认。')
        const rows = result.issues.map((row: { number: number; title: string }) => {
          if (!Number.isSafeInteger(row?.number) || typeof row.title !== 'string' || row.title.length > 512)
            throw Error('仓库议题格式异常。')
          return '#' + row.number + ' ' + row.title
        })
        if (rows.length) downloadOffice(prepareDesktopFile({ name: '仓库议题', text: rows.join('\n') }, 'txt'))
        return '已读取 ' + rows.length + ' 个议题' + (rows.length ? '，已请求下载。' : '。')
      }
      if (result?.accepted !== true || typeof result.receipt !== 'string' ||
          !/^[0-9a-f]{12}$/.test(result.receipt)) throw Error(uncertain)
      return app + ' 已受理，记录号 ' + result.receipt + '。请另行核对送达情况。'
    }
  }
  let used = false
  const check = (approval: AbortSignal) => {
    signal.throwIfAborted()
    approval.throwIfAborted()
    if (expires <= Date.now() || client !== identity() || company !== c.id || binding !== JSON.stringify(args))
      throw Error(invalid)
  }
  return {
    observation: { app, staged: true, confirmationRequired: effect !== 'local' && effect !== 'read' },
    preview,
    effect,
    async execute(approval) {
      if (used) throw Error('本次交付已处理，请先核对记录。')
      used = true
      check(approval)
      if (draft) {
        const fresh = await material(c, args, approval, resolveWork)
        if (fresh.version !== draft.version || fresh.title !== draft.title || fresh.body !== draft.body)
          throw Error(invalid)
      }
      check(approval)
      return issue(AbortSignal.any([signal, approval, AbortSignal.timeout(20000)]))
    },
  }
}

export async function officeTool(c: Company, name: string, args: Args, signal: AbortSignal,
  resolveWork?: ResolveWork): Promise<OfficeResult> {
  signal.throwIfAborted()
  if (name === 'office_catalog') {
    const query = field(args, 'query').toLowerCase()
    const cursor = field(args, 'offset') || '0'
    if (!/^\d{1,5}$/.test(cursor)) throw Error('资料分页起点无效。')
    const offset = Number(cursor)
    const rows = sources(c).filter(row => row.title.toLowerCase().includes(query))
    const status = await environment(c.id, signal)
    return { observation: { ...status, local, count: rows.length,
      workId: '仅限本公司已验收的工单交付版本。未经本人明确要求，不得代为验收。',
      nextOffset: offset + 32 < rows.length ? String(offset + 32) : undefined,
      sources: rows.slice(offset, offset + 32).map(row => ({ source: row.source, title: row.title.slice(0, 100),
        ...('id' in row ? { id: row.id, version: row.version } : {}) })) } }
  }
  if (name === 'office_receipts') {
    const res = await appsRequest({ action: 'receipts', client: identity(), company: c.id }, signal)
    if (!Array.isArray(res?.receipts) || res.receipts.length > 20) throw Error('回执查询失败。')
    const receipts = res.receipts.map((row: { app: string; created: number; receipt: string; state: string }) => {
      if (!deliveries.includes(row?.app) || !Number.isSafeInteger(row.created) ||
          typeof row.receipt !== 'string' || !/^[a-f0-9]{12}$/.test(row.receipt) || !['unknown', 'sent'].includes(row.state))
        throw Error('回执查询失败。')
      return { app: row.app, state: row.state, created: row.created, receipt: row.receipt }
    })
    return { observation: { receipts } }
  }
  if (name === 'office_deliver') return prepareDelivery(c, args, signal, resolveWork)
  throw Error('未知办公操作。')
}
