import { uid } from '../../../../../shared/domain/office/journal'
import { saveRevision } from '../../../../../shared/domain/projects/documents'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { byName } from '../companyTools'
import { gateway } from '../pi'
import { trace } from '../../../quality/application/trace'
import { authored, execute, inspect, language, limits, summaryCode, type VirtualFile } from '../../../tools/application/sandbox'
import { runtime as request, issue, artifacts, type Environment, type Preview, type Outcome } from '../../../tools/application/runtime'
import { json, list, object, text } from './projectSupport'
import { split } from './resourceSupport'

async function files(ctx: BusinessContext, input: Record<string, string>) {
  const items: VirtualFile[] = []
  if (input.files) {
    for (const item of list(json(input.files))) {
      object(item, 'name text')
      items.push({ name: text(item.name), text: text(item.text) })
    }
  }
  if (input.attachment) {
    const file = ctx.ports.attachment
    if (!file || file.size > 64000) throw Error('请在本轮附上不超过 64,000 字节的 UTF-8 文件。')
    items.push({ name: input.attachment, text: new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) })
  }
  return items
}
function display(rows: VirtualFile[]) {
  return rows.map(row => row.name + '\n' + row.text).join('\n\n')
}
function output(ctx: BusinessContext, result: VirtualFile[], title?: string) {
  if (!ctx.ports.current()) throw Error('公司已变化，未保存输出。')
  const body = display(result)
  if (!title || !body) return body
  if (!ctx.ports.write(c => saveRevision(c, { title, source: '经授权的隔离运行输出', content: { kind: 'docx', text: body } })))
    throw Error('输出尚未保存，请核对存档。')
  return '已另存办公文档 · ' + title + '\n' + body
}
const options = '使用本轮附件时，attachment 必须是程序读取的虚拟文件名（含扩展名），由本机读取，不能猜内容。另有用户明确给出的文本时 files 可填 JSON 数组，每项含 name、text。用户要求保存输出时，title 填指定的公司文档标题，省略则仅展示。'
function engine(value: string): 'javascript' | 'python' {
  if (value !== 'javascript' && value !== 'python') throw Error('请选择 python 或 javascript。')
  return value
}
// Generated source is private to this conversation. The assistant may
// reference it by employee, but never receives the text as model history.
type Program = { company: string; owner: string; code: string }
const programs = new WeakMap<object, Program>()
const virtual: BusinessModule = { id: 39, name: '代码沙箱', scope: '本地虚拟文件的受限语言，不执行 Python 或 JavaScript，隔离容器另见代码运行。syntax 语言与步数，draft 请员工起草程序（name、goal），run 运行草稿（name、draft=yes，附件用 attachment，保存输出用 title）', actions: {
  syntax: action('查看本地受限语言、文件和步数限制。', '', () => ({ observation: { language, limits, summaryCode } })),
  draft: action('按员工姓名 name 和明确的任务描述 goal 起草本地虚拟文件程序。调用该员工模型，不执行。本人核对源码后可在本对话引用。', 'name goal', ({ c, ports }, a) => {
    const person = byName(c, a.name)
    const route = gateway(person, 'draft_markdown')
    if (!route) throw Error('该员工未获写稿模型权限。')
    return { observation: { staged: true }, preview: ['起草程序 · ' + a.name + ' · ' + route.model + ' · ' + route.destination,
      '调用一次，可能计费', language, a.goal], effect: 'spend', spend: { route: route.model, turns: 1 }, execute: async signal => {
      const code = authored(await ports.decide(person.id, language, a.goal, signal, 'private'))
      signal.throwIfAborted()
      if (!ports.current() || ports.lifetime?.aborted) throw Error('对话已变化，未保留程序。')
      if (ports.session) programs.set(ports.session, { company: c.id, owner: person.id, code })
      return code
    } }
  }),
  run: action('用本地受限语言处理虚拟文件，不访问系统。运行本对话该员工刚起草的程序时填 draft=yes，省略 code。另行提供源码则只填 code。' + options,
    'name code? draft? files? attachment? title?', async (ctx, a) => {
    const { c, ports } = ctx
    const owner = byName(c, a.name).id
    if (a.draft !== undefined && (a.draft !== 'yes' || a.code))
      throw Error('请选择当前草稿或独立源码，不能同时指定。')
    // A dialogue draft must not silently replace a supplied file with
    // inline model text. The virtual name comes from the caller.
    if (a.draft && ports.attachment && !a.attachment)
      throw Error('本轮已附文件，请用 attachment 指明原稿读取的虚拟文件名，不要用 files 代替附件。')
    const saved = ports.session && !ports.lifetime?.aborted ? programs.get(ports.session) : undefined
    const code = a.draft === 'yes' && saved?.company === c.id && saved.owner === owner ? saved.code : a.code
    if (!code) throw Error('请提供源码或先在本对话请该员工起草。')
    const job = { company: c.id, owner, code, inputs: await files(ctx, a) }
    const review = inspect(c, job)
    return { observation: { staged: true, usesAttachment: !!a.attachment, savesDocument: !!a.title },
      preview: ['本地虚拟文件 · ' + a.name, code, display(job.inputs), a.title ?? '仅本次显示'],
      // Restricted local language over virtual files, no system access.
      effect: 'local',
      execute: async signal => {
        const result = await execute(ctx.ports.read(), job, review, true, signal)
        signal.throwIfAborted()
        return '已运行 ' + result.steps + ' 步\n' + output(ctx, result.files, a.title)
      } }
  }),
} }
const container: BusinessModule = { id: 44, name: '代码运行',
  scope: '本机禁网隔离容器，执行 Python 或 JavaScript。environment 查就绪状态和离线包，run 必填 language（python 或 javascript）和 code 源码。输出可打印到标准输出，按要求提供 title 另存办公文档。无需员工起草。持久工作区保存的程序由工作区执行',
  actions: {
  environment: action('检查已配置隔离容器和离线包，language 为 python 或 javascript。', 'language', async ({ signal }, a) => {
    const env = await request<Environment>({ action: 'status', language: engine(a.language) }, AbortSignal.any([signal, AbortSignal.timeout(10000)]))
    if (typeof env.ready !== 'boolean' || !Array.isArray(env.packages)) throw Error('无法核对隔离环境。')
    return { observation: { ready: env.ready, packages: env.packages.map(p => ({ name: p.name, version: p.version })) } }
  }),
  run: action('在本机配置的隔离容器执行 python 或 javascript，packages 可填逗号分隔的已安装包名。' + options,
    'language code packages? files? attachment? title?', async (ctx, a) => {
      const job = { language: engine(a.language), code: a.code, packages: a.packages ? split(a.packages) : [], files: await files(ctx, a) }
      const error = issue(job)
      if (error) throw Error(error)
      const plan = await request<Preview>({ action: 'preview', job }, AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]))
      if (!/^[0-9a-f]{48}$/.test(plan.token) || !/^sha256:[0-9a-f]{64}$/.test(plan.imageId) ||
        !Number.isSafeInteger(plan.expires) || plan.expires <= Date.now() || !Array.isArray(plan.packages)) throw Error('预览无效。')
      return { observation: { staged: true }, preview: ['隔离运行 · ' + job.language, plan.image + ' · ' + plan.imageId,
        JSON.stringify(plan.packages), job.code, display(job.files), a.title ? '另存公司文档 · ' + a.title : '输出仅本次显示'],
        // The container runs with --network=none.
        effect: 'local',
        execute: async signal => {
          if (Date.now() >= plan.expires) throw Error('预览已过期。')
          const start = Date.now(), run = uid()
          let done = false
          try {
            const result = await request<Outcome>({ action: 'run', job, token: plan.token, confirmed: true },
              AbortSignal.any([signal, AbortSignal.timeout(31000)]))
            signal.throwIfAborted()
            const items = artifacts(result)
            done = result.ok
            if (!done) throw Error('隔离运行异常，未保存文档。' + display(items).slice(0, 1200))
            return '运行成功 · ' + result.duration + ' ms\n' + output(ctx, items, a.title)
          } finally {
            trace(ctx.c.id, { run, module: 44, step: job.language + ' 隔离运行', start, end: Math.max(start, Date.now()),
              status: done ? 'done' : signal.aborted ? 'stopped' : 'failed' })
          }
        } }
    }),
} }
export const runtime = [virtual, container]
