import { hasLocalService } from '../../../infrastructure/transport/http'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CodeXml,
  Download,
  FilePlus2,
  FileText,
  FolderOpen,
  History,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Table2,
  Trash2,
} from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace } from '../../quality/application/trace'
import { recipeExample, columns } from '../../../../shared/domain/tools/recipe'
import {
  artifacts,
  builtIn,
  bytes,
  importName,
  languages,
  runtime,
  type Environment,
  type Language,
  type Preview,
  type Outcome,
  type TextFile,
} from '../../tools/application/runtime'
import {
  matchVersions,
  quota,
  sampleNote,
  summaryName,
  task,
  type Command,
  type Edit,
  type Item,
  type Script,
  type View,
} from '../../../../shared/domain/platform/persistentWorkspace-store'
import { request, download, seedFile, starter, handoffGoal } from '../application/persistentWorkspace'
import type { ModuleProps } from '../application/workspace'

const example = { name: 'seats.csv', text: recipeExample }
const notes: Record<Edit['action'], string> = {
  save: '保存文件',
  summarize: '汇总数字列',
  restore: '恢复工作区版本',
  program: '保存运行配置',
  capture: '保存运行结果',
  remove: '移除工作区文件',
  erase: '清空工作区',
}
type Draft = TextFile & { run?: string; kind?: Item['kind'] }
export default function M50Panel(props: ModuleProps) {
  return <Workspace key={props.c.id} {...props} />
}

function Workspace({ c, seed, share, canWrite }: ModuleProps) {
  const [view, display] = useState<View>()
  const [session, resetSession] = useState(0)
  const [working, wait] = useState(false)
  const [runtimeBusy, lock] = useState(false)
  const [error, warn] = useState('')
  const [info, note] = useState('')
  const [newTitle, title] = useState('')
  const [creating, create] = useState(false)
  const [erase, confirmErase] = useState(false)
  const [draft, edit] = useState<Draft>(example)
  const [incoming, origin] = useState(false)
  const [index, pick] = useState(-1)
  const [extra, add] = useState('')
  const [dirty, changed] = useState(false)
  const [pending, confirm] = useState<{ label: string; exec: () => void }>()
  const [codeDirty, codeChanged] = useState(false)
  const feedback = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (pending || error) feedback.current?.scrollIntoView?.({ block: 'nearest' })
  }, [pending, error])
  const current = useRef<AbortController | null>(null)
  const hosted = hasLocalService()
  const access = useRef(canWrite)
  useLayoutEffect(() => {
    access.current = canWrite
  })
  const active = view?.page
  const old = !!view && view.head !== view.page.version
  const chosen = active?.files.find(
    (f) => f.name === draft.name && f.text === draft.text && !dirty && !incoming,
  )
  const link = draft.run ?? chosen?.run
  const { choices, problem } = useMemo(() => {
    if (!draft.name.endsWith('.csv')) return {}
    try {
      return { choices: columns(draft.text) }
    } catch (e) {
      return { problem: (e as Error).message }
    }
  }, [draft.text, draft.name])
  const column = choices?.find((col) => col.index === index) ?? choices?.at(-1)
  const select = (file: Draft, from = false) => {
    edit(file)
    origin(from)
    changed(false)
    pick(-1)
    add('')
    confirmErase(false)
    confirm(undefined)
    warn('')
  }
  const transfer = () => seed && select({ ...seedFile(seed), run: seed.parentRun }, true)
  function guard(label: string, exec: () => void, includingCode = true) {
    if (dirty || extra || (includingCode && codeDirty)) confirm({ label, exec })
    else exec()
  }
  const ensure = () => {
    if (access.current && !access.current()) throw Error('公司存档已变化，请刷新后再试。')
  }
  async function perform(cmd: Command, initial = false, parent?: string) {
    if (current.current) return
    const ctl = new AbortController()
    current.current = ctl
    wait(true)
    warn('')
    note('')
    confirm(undefined)
    const run = 'run' in cmd ? cmd.run : undefined
    const start = Date.now()
    if (run) linkTrace(c.id, run, parent)
    const step = 'run' in cmd ? notes[cmd.action] : '切换工作区'
    try {
      if (cmd.action !== 'open') ensure()
      const next = await request(c.id, cmd, ctl.signal)
      ctl.signal.throwIfAborted()
      display(next)
      resetSession((n) => n + 1)
      create(false)
      title('')
      codeChanged(false)
      if (initial && seed) transfer()
      else select(next.page.files[0] ?? (initial ? example : { name: 'input.csv', text: '' }))
      if (run) {
        trace(c.id, { run, module: 50, step, start, end: Date.now(), status: 'done' })
        note(
          cmd.action === 'erase'
            ? '已清除指定工作区及其历史。'
            : next.page.action + '完成 · V' + next.head,
        )
      }
    } catch (e) {
      if (run)
        trace(c.id, {
          run,
          module: 50,
          step,
          start,
          end: Date.now(),
          status: ctl.signal.aborted ? 'stopped' : 'failed',
        })
      if (!ctl.signal.aborted) warn((e as Error).message)
    } finally {
      if (ctl === current.current) {
        current.current = null
        wait(false)
      }
    }
  }
  useLayoutEffect(() => {
    void perform({ action: 'open', id: 'main' }, true)
    return () => {
      current.current?.abort()
      current.current = null
    }
  }, [])
  const open = (id: string, at?: number) =>
    guard('重新读取', () => perform({ action: 'open', id, ...(at === undefined ? {} : { at }) }))
  function commit(edit: Edit, parent?: string) {
    if (!view || current.current || (old && edit.action !== 'restore')) return
    const send = () =>
      perform({ ...edit, id: view.id, version: view.head, run: uid() }, false, parent)
    if (edit.action === 'program' || edit.action === 'capture') {
      if (dirty || extra) {
        confirm({ label: '保存运行配置', exec: send })
        return
      }
    } else if (codeDirty) {
      confirm({ label: notes[edit.action], exec: send })
      return
    }
    send()
  }
  function modify(value: TextFile) {
    edit({ ...value, kind: draft.kind })
    origin(false)
    changed(true)
    pick(-1)
    add('')
    confirm(undefined)
  }
  function send() {
    try {
      ensure()
      const text = [draft.text, extra.trim()].filter(Boolean).join('\n')
      if (!text.trim() || text.length > 12000 || text.split(/\r\n|\r|\n/).length > 300)
        throw Error('请转交 1 至 12000 字、300 行以内的材料。')
      share(48, draft.name, text, handoffGoal(draft, extra), undefined, link)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  async function upload(file: File) {
    if (!view || current.current) return
    const ctl = new AbortController()
    current.current = ctl
    wait(true)
    warn('')
    try {
      if (file.size > 64000) throw Error('请选择 64 KB 以内的文本文件。')
      const name = importName(file.name, view.page.files)
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (!ctl.signal.aborted) guard('载入文件', () => select({ name, text }), false)
    } catch (e) {
      if (!ctl.signal.aborted) warn((e as Error).message)
    } finally {
      if (current.current === ctl) {
        wait(false)
        current.current = null
      }
    }
  }
  if (!view || !active)
    return (
      <div className="ws-card ws-stack">
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              className="ws-btn"
              onClick={() => perform({ action: 'open', id: 'main' }, true)}
            >
              重新读取
            </button>
          </>
        ) : (
          <p>正在读取工作区…</p>
        )}
      </div>
    )
  const files = active.files
  const titleText = view.spaces.find((s) => s.id === view.id)?.name
  const file = { name: draft.name, text: draft.text }
  return (
    <div className="m50 ws-stack" data-unsaved={dirty || codeDirty || !!extra}>
      <fieldset className="ws-stack" disabled={working || runtimeBusy}>
        <div className="m50-bar ws-row">
          <FolderOpen size={20} />
          <select aria-label="选择工作区" value={view.id} onChange={(e) => open(e.target.value)}>
            {view.spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button className="ws-btn" onClick={() => create(!creating)}>
            <Plus size={15} />
            新建工作区
          </button>
          <button className="ws-btn" onClick={() => open(view.id)}>
            <RefreshCw size={14} />
            重新读取
          </button>
          <span>
            {hosted ? '本机服务 · SQLite' : '仅此浏览器'} · {c.name}
          </span>
          {creating && (
            <div className="m50-wide ws-row">
              <input
                aria-label="新工作区名称"
                maxLength={36}
                placeholder="工作区名称"
                value={newTitle}
                onChange={(e) => title(e.target.value)}
              />
              <button
                className="ws-primary"
                disabled={!newTitle.trim()}
                onClick={() =>
                  guard('创建并切换', () =>
                    perform({ action: 'create', id: uid(), name: newTitle.trim() }),
                  )
                }
              >
                创建并切换
              </button>
              <button className="ws-btn" onClick={() => create(false)}>
                取消
              </button>
            </div>
          )}
        </div>
        <div ref={feedback} hidden={!pending && !error}>
          {error && (
            <p role="alert" className="m50-status">
              {error}
            </p>
          )}
          {pending && (
            <div role="alert" className="m50-confirm ws-row">
              <span>「{pending.label}」会丢弃未保存的修改或补充说明。</span>
              <button
                className="ws-btn"
                onClick={() => {
                  confirm(undefined)
                  pending.exec()
                }}
              >
                放弃修改并继续
              </button>
              <button className="ws-btn" onClick={() => confirm(undefined)}>
                保留修改
              </button>
            </div>
          )}
        </div>
        <div className="m50-layout">
          <div className="ws-card m50-dir">
            <div className="ws-row">
              <strong>工作目录</strong>
              <small>
                {files.length} / {quota.files}
              </small>
            </div>
            {files.map((f) => (
              <button
                key={f.name}
                aria-pressed={chosen === f}
                className="m50-file"
                onClick={() => guard('打开文件', () => select(f), false)}
              >
                {f.name.endsWith('.csv') ? <Table2 size={16} /> : <FileText size={16} />}
                <span>
                  {f.name}
                  <small>
                    {f.kind === 'output' ? '产物' : '资料'} · {bytes(f.text)} B
                  </small>
                </span>
              </button>
            ))}
            {!files.length && <p className="ws-muted">暂无文件。保存后可在下次任务中继续使用。</p>}
            {!old && (
              <>
                <button
                  className="ws-btn"
                  onClick={() =>
                    guard(
                      '新建文件',
                      () => select({ name: importName('notes.txt', files), text: '' }),
                      false,
                    )
                  }
                >
                  <FilePlus2 size={14} />
                  新建文本
                </button>
                <label className="ws-btn m50-upload">
                  导入文本
                  <input
                    aria-label="导入文本"
                    type="file"
                    accept=".txt,.md,.csv,.tsv,.json,.ndjson"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) void upload(f)
                    }}
                  />
                </label>
              </>
            )}
            <hr />
            <label className="ws-field">
              <span className="ws-row">
                <History size={15} />
                版本记录
              </span>
              <select
                aria-label="工作区版本"
                value={active.version}
                onChange={(e) => open(view.id, Number(e.target.value))}
              >
                {view.versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    V{v.version} · {v.action}
                  </option>
                ))}
              </select>
            </label>
            {active.time > 0 && <small>{new Date(active.time).toLocaleString()}</small>}
            {old ? (
              <>
                <span>历史版本，只读</span>
                <button
                  className="ws-primary"
                  onClick={() => commit({ action: 'restore', at: active.version })}
                >
                  恢复为 V{view.head + 1}
                </button>
                <button className="ws-btn" onClick={() => open(view.id)}>
                  返回最新版本
                </button>
              </>
            ) : (
              <small>保留最近 {quota.versions} 版，恢复会新建一版。</small>
            )}
          </div>
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <strong>
                {old
                  ? '版本预览'
                  : incoming
                    ? '待存入的材料'
                    : chosen
                      ? '文件内容'
                      : draft === example
                        ? '开放日示例 · 未保存'
                        : '编辑材料'}
              </strong>
              <span className="ws-muted">
                V{active.version} {dirty ? '· 有修改' : ''}
              </span>
              {!old && (
                <button
                  className="ws-btn m50-end"
                  onClick={() => guard('载入示例', () => select(example), false)}
                >
                  载入开放日表格
                </button>
              )}
              {!old && seed && !incoming && (
                <button className="ws-btn" onClick={() => guard('取回材料', transfer, false)}>
                  取回转交材料
                </button>
              )}
            </div>
            {incoming && <p className="ws-muted">来自「{seed?.name}」，请核对名称和内容后保存。</p>}
            <input
              aria-label="工作文件名"
              value={draft.name}
              readOnly={old}
              maxLength={54}
              onChange={(e) => modify({ ...file, name: e.target.value })}
            />
            <textarea
              rows={4}
              aria-label="工作文件内容"
              placeholder="粘贴带标题行的 CSV 或其他文本"
              value={draft.text}
              readOnly={old}
              onChange={(e) => modify({ ...file, text: e.target.value })}
            />
            {!old && column && (
              <div className="ws-row m50-col">
                <span>汇总列</span>
                <select
                  aria-label="工作区汇总列"
                  value={column.index}
                  onChange={(e) => pick(Number(e.target.value))}
                >
                  {choices?.map((x) => (
                    <option value={x.index} key={x.index}>
                      {x.index + 1} · {x.name}
                    </option>
                  ))}
                </select>
                <small>{column.values.length} 条 → report.md</small>
              </div>
            )}
            {!old && problem && draft.text && <p className="ws-muted">{problem}</p>}
            {!old &&
              (files.some((f) => f.name === draft.name && f.text !== draft.text) ||
                (column && files.some((f) => f.name === summaryName))) && (
                <p className="ws-muted">保存将更新同名文件，旧内容可在版本记录中找回。</p>
              )}
            <div className="ws-row">
              {!old && column && (
                <button
                  className="ws-primary"
                  onClick={() => commit({ action: 'summarize', file, index: column.index }, link)}
                >
                  <Table2 size={15} />
                  保存并汇总
                </button>
              )}
              {!old && (
                <button
                  disabled={!!chosen}
                  className="ws-btn"
                  onClick={() =>
                    commit({ action: 'save', file, kind: draft.kind ?? 'input' }, link)
                  }
                >
                  <Save size={15} />
                  保存文件
                </button>
              )}
              {chosen && (
                <button className="ws-btn" onClick={() => download(chosen)}>
                  <Download size={14} />
                  下载
                </button>
              )}
              {chosen && !old && (
                <button
                  className="ws-btn"
                  onClick={() =>
                    guard(
                      '移除文件',
                      () => commit({ action: 'remove', name: chosen.name }, link),
                      false,
                    )
                  }
                >
                  <Trash2 size={14} />
                  移除文件
                </button>
              )}
            </div>
            {chosen && !old && (
              <div className="ws-stack m50-transfer">
                <div className="ws-row">
                  <strong>交给下一单</strong>
                  {chosen.name === summaryName && (
                    <button
                      className="ws-btn m50-end"
                      disabled={!!extra}
                      onClick={() => add(sampleNote)}
                    >
                      补入示例说明
                    </button>
                  )}
                </div>
                <textarea
                  aria-label="补充交接说明"
                  rows={3}
                  value={extra}
                  maxLength={4000}
                  placeholder="可补充人员、日期与风险，仅随本次转交发送。"
                  onChange={(e) => {
                    add(e.target.value)
                    confirm(undefined)
                  }}
                />
                <small className="ws-muted">交接目标 · {handoffGoal(chosen, extra)}</small>
                <div className="ws-row">
                  <button className="ws-primary" disabled={!chosen.text.trim()} onClick={send}>
                    转交模型决策
                    <ArrowRight size={15} />
                  </button>
                  <button className="ws-btn" onClick={() => share(47, '执行链路', chosen.run)}>
                    查看工作区链路
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </fieldset>
      {info && !error && (
        <p role="status" className="m50-status">
          {info}
        </p>
      )}
      {!old && (
        <Program
          key={session}
          {...{ view, hosted, ensure, commit, lock, company: c.id }}
          blocked={working || !!pending}
          mark={codeChanged}
        />
      )}
      {old && active.program && (
        <details className="ws-card">
          <summary>查看历史运行配置</summary>
          <pre>{JSON.stringify(active.program, null, 2)}</pre>
        </details>
      )}
      <details className="ws-card">
        <summary>保存范围与清理</summary>
        <p>
          文件与运行配置按当前浏览器和公司隔离，服务版写在本机，离线版使用浏览器存储，两者独立。清除浏览器存储可能失去访问权。工作区不随公司快照复制，敏感信息请勿存入。
        </p>
        <p>
          最多 8 个工作区。每个版本合计 128 KB，单个 UTF-8 文件最多 64
          KB。仅使用英文字母、数字、短横线或下划线和 txt、md、json、csv、tsv、ndjson 扩展名。
        </p>
        {!old && (
          <fieldset className="ws-row" disabled={runtimeBusy || working}>
            {erase ? (
              <>
                <span>确认永久删除「{titleText}」全部文件、配置及历史？</span>
                <button
                  className="ws-btn"
                  onClick={() => commit({ action: 'erase', confirmed: true })}
                >
                  确认永久清除
                </button>
                <button className="ws-btn" onClick={() => confirmErase(false)}>
                  取消清除
                </button>
              </>
            ) : (
              <button className="ws-btn" onClick={() => confirmErase(true)}>
                {view.id === 'main' ? '清空默认工作区' : '删除此工作区'}
              </button>
            )}
          </fieldset>
        )}
      </details>
    </div>
  )
}

type RunProps = {
  view: View
  hosted: boolean
  company: string
  blocked: boolean
  lock: (yes: boolean) => void
  mark: (dirty: boolean) => void
  ensure: () => void
  commit: (edit: Edit, parent?: string) => void
}
type Output = { run: string; response: Outcome; items: TextFile[] }
function Program({ view, hosted, company, blocked, lock, mark, ensure, commit }: RunProps) {
  const { page } = view
  const [script, setScript] = useState(
    () =>
      page.program ??
      starter(
        'python',
        page.files.slice(0, 1).map((f) => f.name),
      ),
  )
  const [ticket, preview] = useState<Preview>()
  const [env, status] = useState<Environment>()
  const [approved, allow] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [out, output] = useState<Output>()
  const pending = useRef<AbortController | null>(null)
  const alive = useRef(true)
  useLayoutEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      pending.current?.abort()
    }
  }, [])
  useLayoutEffect(() => {
    if (!ticket) return
    const t = window.setTimeout(
      () => {
        preview(undefined)
        allow(false)
        warn('授权已过期，请重新预览。')
      },
      Math.max(0, ticket.expires - Date.now()),
    )
    return () => window.clearTimeout(t)
  }, [ticket])
  const reset = () => {
    allow(false)
    preview(undefined)
    warn('')
    output(undefined)
  }
  function change(next: Script) {
    reset()
    if (next.language !== script.language) status(undefined)
    mark(JSON.stringify(next) !== JSON.stringify(page.program))
    setScript(next)
  }
  const defaultList = [{ name: builtIn(script.language), version: '1.0.0' }]
  const packages = [...(env?.packages ?? defaultList)]
  for (const pkg of script.packages)
    if (!packages.some((p) => p.name === pkg.name && p.version === pkg.version)) packages.push(pkg)
  async function run(action: 'status' | 'preview' | 'run') {
    if (pending.current || blocked || !hosted || (action === 'run' && (!approved || !ticket)))
      return
    const ctl = new AbortController()
    pending.current = ctl
    const signal = ctl.signal
    reset()
    wait(true)
    lock(true)
    const event = {
      run: uid(),
      start: Date.now(),
      module: 50 as const,
      step:
        action === 'status' ? '核对工作区环境' : action === 'preview' ? '核对运行配置' : '隔离运行',
    }
    const parent = page.files.find((f) => script.inputs.includes(f.name))?.run
    linkTrace(company, event.run, parent)
    const id = trace(company, { ...event, status: 'running' })
    let done = false
    try {
      ensure()
      if (action === 'status') {
        const state = await runtime<Environment>({ action, language: script.language }, signal)
        signal.throwIfAborted()
        status(state)
        done = state.ready
        return
      }
      const fresh = await request(company, { action: 'open', id: view.id }, signal)
      ensure()
      if (fresh.head !== page.version || JSON.stringify(fresh.page) !== JSON.stringify(page))
        throw Error('工作区已更新，请重新读取。')
      const job = task(page, script)
      if (action === 'preview') {
        const t = await runtime<Preview>({ action, job }, signal)
        matchVersions(script, t.packages)
        signal.throwIfAborted()
        ensure()
        preview(t)
        done = true
      } else {
        if (!ticket || Date.now() >= ticket.expires) throw Error('预览已过期，请重新核对。')
        matchVersions(script, ticket.packages)
        const response = await runtime<Outcome>(
          { action, job, token: ticket.token, confirmed: true },
          signal,
        )
        const items = artifacts(response)
        signal.throwIfAborted()
        ensure()
        output({ run: event.run, response, items })
        done = response.ok
      }
    } catch (e) {
      if (alive.current) warn(signal.aborted ? '已停止本次操作。' : (e as Error).message)
    } finally {
      trace(company, {
        ...event,
        id,
        status: signal.aborted ? 'stopped' : done ? 'done' : 'failed',
        end: Date.now(),
      })
      pending.current = null
      if (alive.current) {
        wait(false)
        lock(false)
      }
    }
  }
  return (
    <details className="ws-card m50-runtime">
      <summary>
        <CodeXml size={17} />
        隔离运行与依赖 <small>{hosted ? '本机 Docker' : '离线可保存配置'}</small>
      </summary>
      <div className="ws-stack">
        <p className="ws-muted">
          每次用独立的无网络容器执行。只带入勾选的文件和依赖，运行后手动保存产物。默认程序统计文件大小，可直接改写。当前工作区保存一份程序及其依赖版本。
        </p>
        <fieldset className="ws-stack" disabled={busy || blocked || !!ticket}>
          <div className="ws-row">
            <select
              aria-label="工作区语言"
              value={script.language}
              onChange={(e) => change(starter(e.target.value as Language, script.inputs))}
            >
              {Object.entries(languages).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <small>切换语言将载入对应示例。</small>
            {hosted && (
              <button className="ws-btn" onClick={() => run('status')}>
                检查工作区环境
              </button>
            )}
          </div>
          {env && (
            <p>
              {env.image} · {env.ready ? '已就绪' : env.reason}
            </p>
          )}
          <div className="ws-row">
            <strong>input/</strong>
            {!page.files.length && <small>先在上方保存文件，再选择输入。</small>}
            {page.files.map((f) => (
              <label key={f.name}>
                <input
                  type="checkbox"
                  checked={script.inputs.includes(f.name)}
                  onChange={(e) =>
                    change({
                      ...script,
                      inputs: e.target.checked
                        ? [...script.inputs, f.name]
                        : script.inputs.filter((x) => x !== f.name),
                    })
                  }
                />
                {f.name}
              </label>
            ))}
          </div>
          <div className="ws-row">
            <strong>离线依赖</strong>
            {packages.map((p) => (
              <label key={p.name + p.version}>
                <input
                  type="checkbox"
                  checked={script.packages.some(
                    (x) => x.name === p.name && x.version === p.version,
                  )}
                  onChange={(e) =>
                    change({
                      ...script,
                      packages: [
                        ...script.packages.filter((x) => x.name !== p.name),
                        ...(e.target.checked ? [p] : []),
                      ],
                    })
                  }
                />
                {p.name} {p.version}
              </label>
            ))}
          </div>
          <label className="ws-field">
            程序 · 文件结果写入 output/
            <textarea
              aria-label="工作区程序"
              value={script.code}
              maxLength={10000}
              rows={8}
              spellCheck={false}
              onChange={(e) => change({ ...script, code: e.target.value })}
            />
          </label>
          <div className="ws-row">
            <button className="ws-btn" onClick={() => commit({ action: 'program', script })}>
              保存运行配置
            </button>
            {hosted ? (
              <button className="ws-primary" onClick={() => run('preview')}>
                预览工作区运行
              </button>
            ) : (
              <small>运行自定义程序需启动本机服务和 Docker。</small>
            )}
          </div>
        </fieldset>
        {busy && (
          <button className="ws-btn" onClick={() => pending.current?.abort()}>
            停止本次操作
          </button>
        )}
        {ticket && (
          <div className="ws-stack m50-confirm">
            <strong>
              <ShieldCheck size={16} />
              核对本轮 · V{page.version}
            </strong>
            <span>
              {ticket.image} · {ticket.imageId}
            </span>
            <span>
              依赖 {ticket.packages.map((x) => x.name + ' ' + x.version).join('、') || '无'}
            </span>
            {page.files
              .filter((f) => script.inputs.includes(f.name))
              .map((f) => (
                <details key={f.name}>
                  <summary>{f.name}</summary>
                  <pre>{f.text}</pre>
                </details>
              ))}
            <label>
              <input
                type="checkbox"
                aria-label="确认本次工作区运行"
                checked={approved}
                onChange={(e) => allow(e.target.checked)}
              />
              确认上方程序、输入文件、镜像和依赖，授权运行一次
            </label>
            <div className="ws-row">
              <button
                className="ws-primary"
                disabled={!approved || blocked}
                onClick={() => run('run')}
              >
                运行工作区程序
              </button>
              <button className="ws-btn" onClick={reset}>
                取消运行预览
              </button>
            </div>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {out && (
          <>
            <strong>
              {out.response.ok ? '运行完成' : '程序未成功'} · {out.response.duration} ms
            </strong>
            {out.items.map((f) => (
              <div key={f.name}>
                <div className="ws-row">
                  <strong>{f.name}</strong>
                  <button className="ws-btn" onClick={() => download(f)}>
                    下载 {f.name}
                  </button>
                </div>
                <pre>{f.text}</pre>
              </div>
            ))}
            {out.response.files.length > 0 && (
              <>
                <small>保存将更新运行配置及同名文件。控制台输出仅供本次查看与下载。</small>
                <button
                  className="ws-primary"
                  disabled={blocked}
                  onClick={() =>
                    commit({ action: 'capture', script, files: out.response.files }, out.run)
                  }
                >
                  保存产物与配置
                </button>
              </>
            )}
          </>
        )}
      </div>
    </details>
  )
}
