import { uid } from '../../../../../shared/domain/office/journal'
import { matchVersions, summarize, task, type Command, type Edit, type Script, type View } from '../../../../../shared/domain/platform/persistentWorkspace-store'
import { columns } from '../../../../../shared/domain/tools/recipe'
import { artifacts, bytes, importName, runtime, type Environment, type Outcome, type Preview } from '../../../tools/application/runtime'
import { request } from '../../../platform/application/persistentWorkspace'
import { trace } from '../../../quality/application/trace'
import { byName } from '../companyTools'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { approval } from './orgSupport'
import { download, json, list, object, positive, text } from './projectSupport'

type Args = Record<string, string>
function seq(raw: string) {
  return raw === '0' ? 0 : positive(raw)
}
function language(value: string) {
  if (value === 'python' || value === 'javascript') return value
  throw Error('请选择 python 或 javascript。')
}
const names = (raw?: string) => raw ? raw.split(',').map(name => name.trim()) : []
function script(a: Args): Script {
  return { language: language(a.language), code: a.code, inputs: names(a.inputs),
    packages: a.packages ? list(json(a.packages)).map(item => {
      object(item, 'name version')
      return { name: text(item.name), version: text(item.version) }
    }) : [] }
}
function selected(view: View, name: string) {
  const f = view.page.files.find(f => f.name === name)
  if (!f) throw Error('找不到所选版本中的文件。')
  return { name: f.name, text: f.text }
}
function describe(view: View) {
  const { program, version, files } = view.page
  return { spaces: view.spaces, id: view.id, head: view.head, version, history: view.versions,
    files: files.map(f => ({ name: f.name, kind: f.kind, size: bytes(f.text), run: f.run })),
    program: program && { language: program.language, inputs: program.inputs, packages: program.packages } }
}

export function workspaceTools(send = request, sandbox = runtime): BusinessModule {
  async function open(ctx: BusinessContext, a: Args, signal = ctx.signal) {
    const cmd: Command = { action: 'open', id: a.id ?? 'main', ...(a.at ? { at: seq(a.at) } : {}) }
    const view = await send(ctx.c.id, cmd, signal)
    signal.throwIfAborted()
    if (view.id !== cmd.id || (a.version && seq(a.version) !== view.head) ||
      view.page.version !== (cmd.at ?? view.head)) throw Error('工作区版本变化，请重新核对。')
    return view
  }
  function recheck(ctx: BusinessContext, a: Args, view: View) {
    return async (signal: AbortSignal) => {
      const current = await open(ctx, a, signal)
      if (!ctx.ports.current() || JSON.stringify(current.page) !== JSON.stringify(view.page))
        throw Error('工作区、文件或授权已变化。')
    }
  }
  // Writes append a version. Removing a file or erasing the workspace deletes.
  function edit(ctx: BusinessContext, a: Args, view: View, operation: Edit, preview: string[]) {
    const verify = recheck(ctx, a, view)
    return approval([view.id + ' V' + view.head, ...preview], async signal => {
      await verify(signal)
      const run = uid()
      const start = Date.now()
      const result = await send(ctx.c.id, { id: view.id, version: view.head, run, ...operation }, signal)
      signal.throwIfAborted()
      if (operation.action === 'erase' && view.id !== 'main') {
        if (result.spaces.some(s => s.id === view.id) || result.id !== 'main') throw Error('删除回执未确认。')
        return '已删除工作区 · ' + view.id
      }
      if (result.id !== view.id || result.head !== view.head + 1) throw Error('工作区写入回执不符。')
      trace(ctx.c.id, { module: 50, step: result.page.action, run, start, end: Date.now(), status: 'done' })
      return result.page.action + ' · ' + result.id + ' V' + result.head
    }, operation.action === 'erase' || operation.action === 'remove' ? 'delete' : 'local')
  }
  return { id: 50, name: '持久工作区',
    scope: '跨任务保存的独立文件和历史版本。先用 list 查默认或指定工作区的 id、head 当前版本、files 文件名和 history。读写都用 id、version 当前版本。把已有文件交给员工用 assign，另需 name 文件名、owner 员工姓名、goal 工作目标，原文由服务按授权读取。summarize 直接汇总 CSV 并写回报告，不需要派工。program 保存程序配置，run 执行已保存的程序。当前文件的移除用 remove，清空全部历史用 erase',
    actions: {
    list: action('查询公司工作区及历史文件元数据。默认 main，at 可指定历史版。写入时 version 须为当前 head。', 'id? at?', async (ctx, a) =>
      ({ observation: describe(await open(ctx, a)) })),
    read: action('按本人要求在对话显示所选版本的单份文件正文或运行配置，省略 name 则读程序，不发给模型。', 'id version name? at?', async (ctx, a) => {
      const view = await open(ctx, a)
      const file = a.name ? selected(view, a.name) : undefined
      if (!file && !view.page.program) throw Error('指定版本尚未保存程序。')
      const label = view.id + ' V' + view.page.version + ' · ' + (file?.name ?? '运行配置')
      return approval(['仅本人查看 · ' + label], async signal => {
        await recheck(ctx, a, view)(signal)
        return label + '\n' + (file ? file.text : JSON.stringify(view.page.program, null, 2))
      }, 'read')
    }),
    create: action('建立空白持久工作区。', 'name', ({ c, ports }, a) => {
      const id = uid()
      return approval(['建立工作区 · ' + a.name], async signal => {
        if (!ports.current()) throw Error('当前授权已变化。')
        const result = await send(c.id, { action: 'create', id, name: a.name }, signal)
        if (result.id !== id || result.head !== 0) throw Error('工作区创建回执未确认。')
        return '已创建 ' + a.name + ' · ' + id
      }, 'local')
    }),
    save: action('新增或覆盖文本。提供正文 body 和文件名 name，或省略 body 使用本次文本附件。kind 为 input 或 output。', 'id version name? body? kind?', async (ctx, a) => {
      const view = await open(ctx, a)
      const kind = a.kind ?? 'input'
      if (kind !== 'input' && kind !== 'output') throw Error('仅可保存输入或输出文件。')
      let body = a.body, name = a.name
      if (!body) {
        const item = ctx.ports.attachment
        if (!item || item.size > 64000) throw Error('请选择不超过 64 KB 的文本附件。')
        name = name || importName(item.name, view.page.files)
        body = new TextDecoder('utf-8', { fatal: true }).decode(await item.arrayBuffer())
      }
      if (!name || importName(name, []) !== name) throw Error('请填写不含路径的有效文本文件名。')
      const label = view.page.files.some(f => f.name === name) ? '覆盖' : '新增'
      return edit(ctx, a, view, { action: 'save', file: { name, text: body }, kind }, [label + '文件 · ' + name, body])
    }),
    remove: action('移除指定文件，旧版本有保留上限。', 'id version name', async (ctx, a) => {
      const view = await open(ctx, a)
      const f = selected(view, a.name)
      return edit(ctx, a, view, { action: 'remove', name: f.name }, ['移除文件 · ' + f.name])
    }),
    erase: action('仅按本人明确要求清空工作区所有历史及内容。非默认工作区同时删除。', 'id version', async (ctx, a) => {
      const view = await open(ctx, a)
      return edit(ctx, a, view, { action: 'erase', confirmed: true }, ['清除工作区及全部历史，无法撤销。',
        view.spaces.find(x => x.id === view.id)?.name ?? view.id, ...view.page.files.map(f => f.name)])
    }),
    restore: action('恢复指定历史版 at，追加新版。', 'id version at', async (ctx, a) => {
      const view = await open(ctx, a)
      if (view.head <= view.page.version) throw Error('请选择更早版本。')
      return edit(ctx, a, view, { action: 'restore', at: view.page.version }, ['恢复至 V' + a.at, ...view.page.files.map(f => f.name)])
    }),
    summarize: action('按整数列序号 column（从 1 开始）汇总当前 CSV，写入 report.md。', 'id version name column', async (ctx, a) => {
      const view = await open(ctx, a)
      const file = selected(view, a.name)
      const index = positive(a.column) - 1
      const column = columns(file.text).find(col => col.index === index)
      if (!column || !a.name.endsWith('.csv')) throw Error('找不到所选 CSV 整数列。')
      return edit(ctx, a, view, { action: 'summarize', file, index },
        [file.name + ' · ' + column.name + ' → report.md（替换同名文件）', summarize(file.text, index)])
    }),
    download: action('下载工作区指定文件，可选历史版 at。', 'id version name at?', async (ctx, a) => {
      const view = await open(ctx, a)
      const f = selected(view, a.name)
      return approval(['下载 ' + f.name + ' V' + view.page.version, f.text], async signal => {
        await recheck(ctx, a, view)(signal)
        return download(f.name, f.text)
      }, 'local')
    }),
    assign: action('将明确授权的单份当前文件和目标交给指定员工本人接单。', 'id version name owner goal', async (ctx, a) => {
      const view = await open(ctx, a)
      const file = selected(view, a.name)
      if (ctx.draft.assignment || a.goal.length > 1200 || !file.text.trim() ||
        file.text.length > 12000 || file.text.split(/\r\n?|\n/).length > 300) throw Error('请核对材料、目标及单次派工限制。')
      ctx.draft.assignment = { owner: byName(ctx.c, a.owner).id, goal: a.goal, material: file.text }
      return { observation: { staged: true }, preview: ['工作区文件 · ' + view.id + ' V' + view.head + ' · ' + file.name],
        verify: recheck(ctx, a, view) }
    }),
    environment: action('核对 python 或 javascript 隔离容器和离线包版本。', 'language', async ({ signal }, a) => {
      const { ready, packages } = await sandbox<Environment>({ action: 'status', language: language(a.language) }, signal)
      return { observation: { ready, packages } }
    }),
    program: action('保存运行配置，不执行。language 为 python/javascript，code 为源码。inputs 用逗号分隔已保存的文件名，不带路径。源码读 input/ 下的输入文件，写 output/ 下的产物。packages 为 JSON 数组 [{name,version}]。',
      'id version language code inputs? packages?', async (ctx, a) => {
        const view = await open(ctx, a)
        const value = script(a)
        task(view.page, value)
        return edit(ctx, a, view, { action: 'program', script: value }, ['保存运行配置', JSON.stringify(value)])
      }),
    run: action('预览并核准后隔离执行已保存程序。capture 仅保存指定输出名（逗号分隔），替换同名文件。download 可指定一份含 stdout.txt 的输出供下载。',
      'id version capture? download?', async (ctx, a) => {
        const view = await open(ctx, a)
        const value = view.page.program
        if (!value) throw Error('请先保存本次运行配置。')
        const job = task(view.page, value)
        const capture = names(a.capture)
        if (capture.length > 4 || new Set(capture).size !== capture.length ||
            capture.some(name => importName(name, []) !== name)) throw Error('请核对产物文件名。')
        const permit = await sandbox<Preview>({ action: 'preview', job }, ctx.signal)
        matchVersions(value, permit.packages)
        const verify = recheck(ctx, a, view)
        // The container runs with --network=none; outputs append a workspace version.
        return approval(['隔离执行 · ' + view.id + ' V' + view.head + ' · ' + value.language, permit.image,
          JSON.stringify(value.packages), value.code, ...job.files.map(f => f.name + '\n' + f.text),
          ...(capture.length ? ['保存并替换同名产物 · ' + capture.join('、')] : []),
          ...(a.download ? ['下载 · ' + a.download] : [])], async signal => {
          await verify(signal)
          if (!permit.token || !(permit.expires > Date.now())) throw Error('运行预览已过期。')
          const run = uid()
          const start = Date.now()
          const outcome = await sandbox<Outcome>({ action: 'run', job, token: permit.token, confirmed: true }, signal)
          const files = artifacts(outcome)
          signal.throwIfAborted()
          trace(ctx.c.id, { module: 50, run, step: '隔离运行', start, end: Date.now(), status: outcome.ok ? 'done' : 'failed' })
          await verify(signal)
          if (!outcome.ok) throw Error('程序执行失败，未保存产物。')
          const output = files.find(f => f.name === a.download)
          const keep = outcome.files.filter(f => capture.includes(f.name))
          if (keep.length !== capture.length || (a.download && !output))
            throw Error('程序已执行，指定产物不齐，未保存或下载。')
          let note = '已执行 · ' + files.map(f => f.name).join('、') + '\n' + outcome.stdout
          if (keep.length) {
            const saved = await send(ctx.c.id, { action: 'capture', id: view.id, version: view.head, run,
              script: value, files: keep }, signal)
            if (saved.id !== view.id || saved.head !== view.head + 1) throw Error('已执行，保存回执未确认。')
            note += ' · 已保存 V' + saved.head
          }
          signal.throwIfAborted()
          if (output && ctx.ports.current()) note += ' · ' + download(output.name, output.text)
          return note
        }, 'local')
      }),
  } }
}
