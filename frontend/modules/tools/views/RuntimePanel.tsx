import { hasLocalService } from '../../../infrastructure/transport/http'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CircleAlert,
  CheckCircle2,
  Download,
  FilePlus,
  PackageOpen,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import { trace, linkTrace } from '../../quality/application/trace'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  artifacts,
  builtIn,
  bytes,
  example,
  firstFile,
  fromSeed,
  importName,
  initial,
  issue,
  languages,
  runtime,
  type Environment,
  type Job,
  type Language,
  type Outcome,
  type Preview,
  type Program,
  type TextFile,
} from '../application/runtime'

function download(file: TextFile) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([file.text], { type: 'text/plain;charset=utf-8' }))
  link.href = url
  link.download = file.name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
type Action = 'status' | 'preview' | 'run' | 'import'
const progress = {
  status: '检查本机环境',
  preview: '核对镜像与程序',
  run: '隔离运行',
  import: '读取文本副本',
}
const store = { python: example('python'), javascript: example('javascript') }

export default function M44Panel(props: ModuleProps) {
  return <Runtime key={props.c.id} {...props} />
}

function Runtime({ c, canWrite, seed, share, navigate }: ModuleProps) {
  const [language, choose] = useState<Language>('python')
  const [drafts, edit] = useState(() => ({
    python: fromSeed('python', seed),
    javascript: fromSeed('javascript', seed),
  }))
  const [files, setFiles] = useState<TextFile[]>(() => [firstFile(seed)])
  const [source, origin] = useState(seed)
  const [index, pick] = useState(0)
  const [env, status] = useState<Environment>()
  const [ticket, show] = useState<Preview>()
  const [consent, allow] = useState(false)
  const [output, finish] = useState<{ ok: boolean; files: TextFile[]; duration: number }>()
  const [selected, view] = useState(0)
  const [problem, warn] = useState('')
  const [info, note] = useState('')
  const [busy, wait] = useState<Action>()
  const [reset, confirm] = useState(false)
  const [runId, selectRun] = useState('')
  const active = useRef<AbortController | null>(null)
  const footer = useRef<HTMLElement>(null)
  const current = useRef(canWrite)
  useLayoutEffect(() => {
    current.current = canWrite
  })
  useLayoutEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [],
  )
  useLayoutEffect(() => {
    if (!ticket) return
    const timer = window.setTimeout(
      () => {
        show(undefined)
        allow(false)
        warn('预览已过期，请再次核对。')
      },
      Math.max(0, ticket.expires - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [ticket])
  useLayoutEffect(() => {
    if (ticket || output || problem) footer.current?.scrollIntoView?.({ block: 'nearest' })
  }, [ticket, output, problem])

  const online = hasLocalService()
  const locked = !!busy || !!ticket
  const draft = drafts[language]
  const job: Job = { ...draft, files, language }
  const packages = env?.packages ?? [{ name: builtIn(language), version: '1.0.0' }]
  const file = files[index]
  const result = output?.files[selected]
  const error = issue(job)
  function fresh() {
    if (current.current && !current.current()) throw Error('本机存档已变化，请核对公司后再试。')
  }
  function clear() {
    allow(false)
    show(undefined)
    finish(undefined)
    view(0)
    warn('')
    note('')
    confirm(false)
    selectRun('')
  }
  function change(fields: Partial<Program>) {
    clear()
    edit({ ...drafts, [language]: { ...draft, ...fields } })
  }
  function changeFile(fields: Partial<TextFile>) {
    clear()
    setFiles(files.map((f, i) => (i === index ? { ...f, ...fields } : f)))
  }
  function reload() {
    if (!reset) {
      confirm(true)
      return
    }
    clear()
    origin(undefined)
    edit(store)
    setFiles([initial])
    pick(0)
  }
  function stop() {
    active.current?.abort()
    active.current = null
    wait(undefined)
    show(undefined)
    allow(false)
    note('已停止等待并丢弃本次结果。运行中的容器将被清理或由时限终止。')
  }

  async function start(action: Action, upload?: File) {
    if (active.current || (action === 'run' && (!ticket || !consent))) return
    const ctrl = (active.current = new AbortController())
    const running = action === 'run'
    if (action === 'status') {
      warn('')
      note('')
      confirm(false)
    } else clear()
    wait(action)
    const run = uid()
    const step = language === 'python' ? 'Python 隔离运行' : 'JavaScript 隔离运行'
    const begin = Date.now()
    let successful = false,
      id = ''
    let timedOut = false
    const timeout = window.setTimeout(
      () => {
        timedOut = true
        ctrl.abort()
      },
      running ? 31000 : 10000,
    )
    try {
      fresh()
      if (action === 'import' && upload) {
        const name = importName(upload.name, files)
        if (files.length >= 4 || upload.size > 64000)
          throw Error('输入最多 4 份、合计 64000 字节。')
        const data = await upload.arrayBuffer()
        ctrl.signal.throwIfAborted()
        fresh()
        let text
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(data)
        } catch {
          throw Error('无法读取 UTF-8 文本。')
        }
        const updated = [...files, { name, text }]
        const invalid = issue({ ...job, code: 'x', packages: [], files: updated })
        if (invalid) throw Error(invalid)
        setFiles(updated)
        pick(files.length)
        note('已读入副本 input/' + name + '，请在程序中使用此名称。')
      } else if (action === 'status') {
        const result = await runtime<Environment>({ action, language }, ctrl.signal)
        if (!Array.isArray(result.packages) || typeof result.ready !== 'boolean')
          throw Error('环境信息不完整。')
        status(result)
      } else if (action === 'preview') {
        if (error) throw Error(error)
        const p = await runtime<Preview>({ action, job }, ctrl.signal)
        fresh()
        if (
          !/^[0-9a-f]{48}$/.test(p.token) ||
          !/^sha256:[0-9a-f]{64}$/.test(p.imageId) ||
          !Number.isSafeInteger(p.expires) ||
          p.expires <= Date.now() ||
          !Array.isArray(p.packages)
        )
          throw Error('预览已过期或不完整，请重新核对。')
        if (env && env.imageId !== p.imageId) status(undefined)
        show(p)
      } else if (running && ticket && consent) {
        if (ticket.expires <= Date.now()) throw Error('预览已过期，请重新核对。')
        if (source && job.files.some((f) => f.text === source.text))
          linkTrace(c.id, run, source.parentRun)
        selectRun(run)
        id = trace(c.id, { run, module: 44, step, start: begin, status: 'running' })
        const value = await runtime<Outcome>(
          { action, job, token: ticket.token, confirmed: true },
          ctrl.signal,
        )
        fresh()
        const items = artifacts(value)
        successful = value.ok
        finish({ ok: value.ok, files: items, duration: value.duration })
        if (!value.ok) {
          view(
            Math.max(
              0,
              items.findIndex((f) => f.name === 'stderr.txt'),
            ),
          )
          warn('程序退出异常。请查看错误输出，修改后重新授权。')
        }
      }
    } catch (e) {
      if (active.current === ctrl) {
        if (action === 'status' || action === 'preview') status(undefined)
        warn(timedOut ? '本次请求已超时，请检查本机服务。' : (e as Error).message)
      }
    } finally {
      window.clearTimeout(timeout)
      if (id) {
        const stopped = ctrl.signal.aborted && !timedOut
        trace(c.id, {
          id,
          run,
          module: 44,
          step,
          start: begin,
          end: Math.max(Date.now(), begin),
          status: stopped ? 'stopped' : successful ? 'done' : 'failed',
          code: stopped ? '主动停止' : successful ? undefined : timedOut ? '运行超时' : '执行失败',
        })
      }
      if (active.current === ctrl) {
        active.current = null
        wait(undefined)
      }
    }
  }
  function send(target?: number) {
    if (!result) return
    try {
      fresh()
      if (!target) download(result)
      else if (output?.ok && result.text.trim())
        share(
          target,
          result.name,
          result.text,
          '核对运行结果，整理可复查的结论。',
          undefined,
          runId,
        )
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <div className="m44 ws-stack" aria-busy={!!busy}>
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <ShieldCheck size={20} />
          <h3>自定义程序</h3>
          <span className={'m44-tag' + (env?.ready ? ' m44-ok' : '')}>
            {!online ? '离线编辑' : env?.ready ? '镜像已就绪' : env ? '环境未就绪' : '本机 Docker'}
          </span>
          <button
            className="ws-btn m44-right"
            disabled={locked || !online}
            onClick={() => void start('status')}
          >
            <RefreshCw size={15} />
            检查本机环境
          </button>
        </div>
        <p className="ws-muted">
          仅在本机服务的临时 Docker 容器中运行。禁用网络，不挂载主机目录。每次最多 6 秒、192 MiB
          内存，容器退出后清空。离开页面前请下载结果。
        </p>
        {!online && (
          <p className="m44-notice">
            请在运行包目录执行 make start 或 make tools。自定义代码需要
            Docker，也可在本页用内置程序验证数据。
          </p>
        )}
        {env && (
          <p className={env.ready ? 'm44-ready' : 'm44-notice'}>
            {env.image} · {env.ready ? '已找到本机镜像，运行前仍须逐次确认。' : env.reason}
          </p>
        )}
        <div className="ws-row">
          {(['python', 'javascript'] as const).map((l) => (
            <button
              type="button"
              className="ws-btn"
              key={l}
              aria-pressed={language === l}
              disabled={locked}
              onClick={() => {
                if (language !== l) {
                  clear()
                  status(undefined)
                  choose(l)
                }
              }}
            >
              {languages[l]}
            </button>
          ))}
          <button className="ws-btn m44-right" disabled={locked} onClick={reload}>
            {reset ? '确认覆盖两种程序和输入' : '载入费用示例'}
          </button>
          {reset && (
            <button className="ws-btn" onClick={() => confirm(false)}>
              取消
            </button>
          )}
        </div>
      </section>
      <div className="m44-editors">
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>输入文件</h3>
            <small>
              {files.length}/4 · {files.reduce((n, f) => n + bytes(f.text), 0)} B
            </small>
          </div>
          {source && <small>转交来源 · {source.name}</small>}
          <div className="ws-row m44-files">
            {files.map((f, i) => (
              <button
                type="button"
                key={i}
                className="ws-btn"
                onClick={() => pick(i)}
                aria-pressed={index === i}
              >
                {f.name || '文件 ' + (i + 1)}
              </button>
            ))}
          </div>
          {file ? (
            <>
              <div className="ws-row m44-file">
                <span>input/</span>
                <input
                  aria-label="输入文件名"
                  value={file.name}
                  disabled={locked}
                  maxLength={50}
                  onChange={(e) => changeFile({ name: e.target.value })}
                />
                <button
                  className="icon"
                  aria-label="删除输入副本"
                  disabled={locked}
                  onClick={() => {
                    clear()
                    setFiles(files.filter((_, i) => i !== index))
                    pick(Math.max(0, index - 1))
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <textarea
                rows={9}
                aria-label="输入文件内容"
                disabled={locked}
                spellCheck={false}
                value={file.text}
                onChange={(e) => changeFile({ text: e.target.value })}
              />
            </>
          ) : (
            <p className="ws-muted">无需文件时可直接使用程序里的常量。</p>
          )}
          <div className="ws-row">
            <button
              className="ws-btn"
              disabled={locked || files.length >= 4}
              onClick={() => {
                clear()
                pick(files.length)
                setFiles([...files, { name: importName('input.txt', files), text: '' }])
              }}
            >
              <FilePlus size={15} />
              新建
            </button>
            <label className="m44-picker">
              导入文本
              <input
                type="file"
                accept=".txt,.md,.csv,.json,.tsv,.ndjson"
                aria-label="导入文本副本"
                disabled={locked || files.length >= 4}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void start('import', f)
                }}
              />
            </label>
          </div>
        </section>
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>{languages[language]} 程序</h3>
            <small>{draft.code.length}/10000</small>
          </div>
          <textarea
            aria-label="自定义程序源码"
            className="m44-code"
            rows={14}
            spellCheck={false}
            disabled={locked}
            value={draft.code}
            onChange={(e) => change({ code: e.target.value })}
          />
          <p className="ws-muted">
            从 input/ 读取副本，结果写入 output/。限 4 个纯文本文件，含标准输出和错误合计最多 64000
            字节。
          </p>
        </section>
      </div>
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <PackageOpen size={18} />
          <h3>本次安装的离线依赖</h3>
        </div>
        <div className="ws-row">
          {packages.map((p) => (
            <label className="m44-lib" key={p.name}>
              <input
                type="checkbox"
                disabled={locked}
                checked={draft.packages.includes(p.name)}
                onChange={(e) =>
                  change({
                    packages: e.target.checked
                      ? [...draft.packages, p.name]
                      : draft.packages.filter((n) => n !== p.name),
                  })
                }
              />
              {p.name} · {p.version}
            </label>
          ))}
          {draft.packages.some((name) => !packages.some((p) => p.name === name)) && (
            <button className="ws-btn" disabled={locked} onClick={() => change({ packages: [] })}>
              清除依赖选择
            </button>
          )}
        </div>
        <small>
          统计库提供
          summary，计算数量、合计和中位数。检查本机环境可读取管理员审核的依赖清单。不从互联网安装。
        </small>
      </section>
      <section ref={footer} className="ws-card ws-stack">
        {busy ? (
          <div className="ws-row" role="status">
            <span>{progress[busy]}中…</span>
            <button className="ws-btn" onClick={stop}>
              <Square size={14} />
              停止
            </button>
          </div>
        ) : ticket ? (
          <div className="m44-consent ws-stack">
            <h3>核对这次运行</h3>
            <p>
              {c.name} · {languages[language]} · {ticket.image}
            </p>
            <small>镜像摘要 {ticket.imageId}</small>
            <p>
              读入 {files.map((f) => f.name).join('、') || '无文件'} · 依赖{' '}
              {ticket.packages.map((p) => p.name + ' ' + p.version).join('、') || '无'}
            </p>
            <label>
              <input
                type="checkbox"
                aria-label="仅授权当前容器一次"
                checked={consent}
                onChange={(e) => allow(e.target.checked)}
              />
              已核对上方锁定的程序与文件，仅授权当前容器一次。预览 2 分钟内有效。
            </label>
            <div className="ws-row">
              <button className="ws-primary" disabled={!consent} onClick={() => void start('run')}>
                <Play size={15} />
                运行自定义程序
              </button>
              <button className="ws-btn" onClick={clear}>
                返回编辑
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="ws-muted">
              预览时仅向本机服务发送本页程序与输入副本来核对内容，确认后才启动容器。请先移除隐私和密钥。
            </p>
            <div className="ws-row">
              <button
                className="ws-primary"
                disabled={!online || !!error}
                onClick={() => void start('preview')}
              >
                预览隔离运行
              </button>
              {navigate && (
                <button className="ws-btn" onClick={() => navigate(39)}>
                  使用离线代码沙箱
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          </>
        )}
        {!busy && error && <p role="alert">{error}</p>}
        {problem && (
          <p role="alert" className="m44-error">
            {problem}
          </p>
        )}
        {info && <p role="status">{info}</p>}
        {!busy && runId && (
          <button className="link" onClick={() => share(47, '执行链路', runId)}>
            查看执行链路
            <ArrowRight size={14} />
          </button>
        )}
      </section>
      {output && (
        <section className="ws-card ws-stack m44-result">
          <div className="ws-row">
            {output.ok ? <CheckCircle2 size={18} /> : <CircleAlert size={18} />}
            <h3>{output.ok ? '运行结果' : '程序诊断'}</h3>
            <small>{output.duration} ms · 含启动和安装</small>
          </div>
          <div className="ws-row m44-files">
            {output.files.map((f, i) => (
              <button
                key={f.name}
                className="ws-btn"
                aria-pressed={selected === i}
                onClick={() => view(i)}
              >
                {f.name}
              </button>
            ))}
          </div>
          {result ? (
            <>
              <pre>{result.text}</pre>
              <div className="ws-row">
                <button className="ws-btn" onClick={() => send()}>
                  <Download size={14} />
                  下载当前结果
                </button>
                {output.ok && (
                  <button
                    className="ws-primary"
                    disabled={!result.text.trim() || result.text.length > 12000}
                    onClick={() => send(43)}
                  >
                    交给自主规划
                    <ArrowRight size={14} />
                  </button>
                )}
                {output.ok && (
                  <button
                    className="ws-btn"
                    disabled={!result.text.trim() || result.text.length > 30000}
                    onClick={() => send(39)}
                  >
                    交给代码沙箱
                  </button>
                )}
              </div>
              {result.name.endsWith('.csv') && (
                <small>包含外部内容的 CSV 请先用文本编辑器核对，防止表格软件自动执行公式。</small>
              )}
            </>
          ) : (
            <p>本次程序没有文本输出。</p>
          )}
        </section>
      )}
    </div>
  )
}
