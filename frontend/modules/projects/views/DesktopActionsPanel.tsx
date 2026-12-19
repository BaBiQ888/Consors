import { hasLocalService } from '../../../infrastructure/transport/http'
import { desktopRequest } from '../../../infrastructure/transport/execution'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Download, FileText, FolderOpen, Monitor, Sheet, Upload } from 'lucide-react'
import { limits } from '../../../../shared/domain/projects/deliveryProject'
import { uid } from '../../../../shared/domain/office/journal'
import { launchInput } from '../../../../shared/domain/projects/launch'
import {
  formats58,
  import58,
  maxFile58,
  prepare58,
  type Format58,
  type Input58,
  type Prepared58,
} from '../application/desktopActions'
import { linkTrace, trace } from '../../quality/application/trace'
import type { ModuleProps } from '../../platform/application/workspace'

type File58 = { name: string; size: number; modified: number }
type List58 = { folder: string; files: File58[] }
type Permit = {
  name: string
  nonce: string
  expires: number
  size: number
  folder: string
  digest: string
  mac?: boolean
}
type Output = Prepared58 & { run: string }
function Preview({ output }: { output: Output }) {
  if (output.rows)
    return (
      <div className="m58-grid" tabIndex={0} aria-label="Excel 预览">
        <table>
          <thead>
            <tr>
              {output.rows[0].map((s, i) => (
                <th key={i}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {output.rows.slice(1).map((row, i) => (
              <tr key={i}>
                {row.map((s, j) => (
                  <td key={j}>{s}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  if (output.format === 'txt') return <pre className="m58-page">{output.text}</pre>
  return (
    <div className="m58-page">
      {output.text.split('\n').map((line, i) => {
        const heading = /^(#{1,3}) /.exec(line)
        return (
          <p key={i} data-level={heading?.[1].length}>
            {heading ? line.slice(heading[0].length) : line || ' '}
          </p>
        )
      })}
    </div>
  )
}

export default function M58Panel(props: ModuleProps) {
  return (
    <Desktop
      key={JSON.stringify([
        props.c.id,
        props.seed?.parentRun,
        props.seed?.text,
        props.seed?.name,
        props.seed?.goal,
      ])}
      {...props}
    />
  )
}
function Desktop({ c, seed, share, canWrite }: ModuleProps) {
  const [input, edit] = useState<Input58>({
    name: seed?.name ?? '交接单.txt',
    text: seed?.text ?? '',
    goal: seed?.goal ?? '',
  })
  const [parent, setParent] = useState(seed?.parentRun)
  const [format, choose] = useState<Format58>('docx')
  const [output, show] = useState<Output>()
  const [plan, offer] = useState<Permit>()
  const [written, save] = useState<Permit>()
  const [files, display] = useState<List58>()
  const [grant, allow] = useState(false)
  const [launch, approve] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [message, tell] = useState('')
  const running = useRef<AbortController | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const last = useRef<HTMLElement>(null)
  const local = hasLocalService()
  const pending = plan ?? written
  const title = output?.name.replace(/\.[^.]+$/, '') ?? ''
  const exceedsPlan =
    !!output &&
    (title.length > limits.title ||
      output.text.length > limits.source ||
      output.goal.length > limits.goal)
  const tooLong = output && (output.text.length > 12000 || output.goal.length > 500)
  const spent = useRef<string>('')
  function release(nonce: string) {
    return desktopRequest(c.id, { action: 'revoke', nonce }).catch(() => undefined)
  }
  useLayoutEffect(
    () => () => {
      running.current?.abort()
    },
    [],
  )
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(
      () => {
        offer(undefined)
        save(undefined)
        allow(false)
        approve(false)
        tell(
          plan ? '写入预览已过期，请重新预览写入。' : '打开期限已过。写入的文件仍保存在交付目录。',
        )
      },
      Math.max(0, Math.min(120000, pending.expires - Date.now())),
    )
    return () => {
      window.clearTimeout(timer)
      if (spent.current !== pending.nonce && pending.expires > Date.now())
        void release(pending.nonce)
    }
  }, [pending])
  useLayoutEffect(() => {
    if (output) last.current?.scrollIntoView?.({ block: 'nearest' })
  }, [output, plan, written])
  function current() {
    if (canWrite && !canWrite()) throw Error('当前公司存档已变化，请先刷新。')
  }
  function reset() {
    offer(undefined)
    save(undefined)
    allow(false)
    approve(false)
    show(undefined)
    warn('')
    tell('')
  }
  function change(next: Input58) {
    reset()
    edit(next)
    setParent(undefined)
  }
  function log(run: string, step: string, status: 'done' | 'failed' = 'done', start = Date.now()) {
    trace(c.id, { module: 58, run, step, start, end: Date.now(), status })
  }
  function preview() {
    reset()
    const run = uid()
    try {
      const result = prepare58(input, format)
      linkTrace(c.id, run, parent)
      log(run, '预览文件')
      show({ ...result, run })
    } catch (e) {
      warn((e as Error).message)
    }
  }
  async function act(
    step: string,
    work: (signal: AbortSignal) => Promise<void>,
    run = output?.run,
  ) {
    if (running.current) return
    const controller = new AbortController(),
      start = Date.now()
    running.current = controller
    wait(true)
    warn('')
    tell('')
    try {
      current()
      await work(controller.signal)
      if (!controller.signal.aborted && run) log(run, step, 'done', start)
    } catch (e) {
      if (!controller.signal.aborted) {
        if (run) log(run, step, 'failed', start)
        warn(e instanceof Error ? e.message : '操作未完成，请重新核对。')
      }
    } finally {
      if (!controller.signal.aborted) {
        running.current = null
        wait(false)
      }
    }
  }
  function load(name: string, bytes: Uint8Array) {
    const draft = import58(name, bytes)
    change(draft)
    choose(/\.(csv|tsv|xlsx)$/i.test(name) ? 'xlsx' : /\.txt$/i.test(name) ? 'txt' : 'docx')
    tell('已读入副本，保留文字，未修改原文件。请核对格式和内容。')
  }
  function download() {
    if (!output) return
    void act('下载文件', async () => {
      const a = document.createElement('a')
      const blob = new Blob([new Uint8Array(output.bytes)], { type: formats58[format].mime })
      a.href = URL.createObjectURL(blob)
      a.download = output.name
      try {
        a.click()
        tell('已请求浏览器下载，请检查下载列表。')
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      }
    })
  }
  function transfer(target: 60 | 63) {
    if (!output || (target === 60 ? tooLong : exceedsPlan)) return
    try {
      current()
      if (target === 63) {
        log(output.run, '转交项目排期')
        share(63, title, output.text, output.goal, undefined, output.run)
        return
      }
      log(output.run, '转交调度材料')
      share(60, output.name, output.text, output.goal, undefined, output.run)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  function requestWrite() {
    if (!output) return
    void act('预览本机写入', async (signal) => {
      const next = await desktopRequest<Permit>(
        c.id,
        { action: 'preview', name: input.name, text: output.text, format },
        signal,
      )
      if (signal.aborted) return
      if (next.name !== output.name) throw Error('本机服务版本不同，请刷新后重试。')
      allow(false)
      offer(next)
    })
  }
  function commit() {
    if (!plan || !grant) return
    void act('写入交付目录', async (signal) => {
      try {
        spent.current = plan.nonce
        const receipt = await desktopRequest<Permit>(
          c.id,
          { action: 'commit', nonce: plan.nonce, approved: true },
          signal,
        )
        if (signal.aborted) return
        display(undefined)
        save(receipt)
        tell('写入成功，已保留在本机交付目录。')
      } finally {
        offer(undefined)
        allow(false)
      }
    })
  }
  function open(mode: 'open' | 'reveal') {
    if (!written || !launch) return
    void act(mode === 'open' ? '打开本机应用' : '在访达中显示', async (signal) => {
      try {
        spent.current = written.nonce
        await desktopRequest(
          c.id,
          { action: 'launch', nonce: written.nonce, approved: true, mode },
          signal,
        )
        if (!signal.aborted) tell('已向 macOS 发出请求，请查看本机窗口。')
      } finally {
        save(undefined)
        approve(false)
      }
    })
  }
  function list() {
    void act(
      '读取交付目录',
      async (signal) => {
        const result = await desktopRequest<List58>(
          c.id,
          { action: 'list', approved: true },
          signal,
        )
        if (!signal.aborted) display(result)
      },
      uid(),
    )
  }
  function read(item: File58) {
    void act(
      '读入已交付文件',
      async (signal) => {
        const result = await desktopRequest<{ name: string; base64: string }>(
          c.id,
          { action: 'read', ...item, approved: true },
          signal,
        )
        if (!signal.aborted)
          load(
            result.name,
            Uint8Array.from(atob(result.base64), (s) => s.charCodeAt(0)),
          )
      },
      uid(),
    )
  }
  return (
    <div className="m58 ws-stack">
      <section className="ws-stack ws-card">
        <div className="ws-row m58-head">
          <h3>
            <Monitor size={18} />
            准备桌面交付
          </h3>
          <button
            className="ws-btn"
            disabled={busy}
            onClick={() => {
              change(launchInput)
              choose('docx')
            }}
          >
            载入市集示例
          </button>
          <button className="ws-btn" disabled={busy} onClick={() => file.current?.click()}>
            <Upload size={15} />
            选择本机文件
          </button>
          <input
            type="file"
            ref={file}
            hidden
            aria-label="选择交付来源"
            accept=".txt,.md,.csv,.tsv,.docx,.xlsx,.pptx"
            onChange={(e) => {
              const selected = e.target.files?.[0]
              e.target.value = ''
              if (!selected) return
              void act(
                '读入所选文件',
                async (signal) => {
                  if (selected.size > maxFile58) throw Error('请选择不超过 1 MB 的文件。')
                  const bytes = new Uint8Array(await selected.arrayBuffer())
                  if (!signal.aborted) load(selected.name, bytes)
                },
                uid(),
              )
            }}
          />
        </div>
        <p className="ws-muted">
          可从 Word、Excel、PPT、TXT、MD、CSV 或 TSV 提取文字，单文件不超过 1
          MB。请另存新稿，原文件不会被修改。
        </p>
        <div className="ws-row">
          <label className="ws-field">
            交付文件名
            <input
              value={input.name}
              disabled={busy}
              onChange={(e) => change({ ...input, name: e.target.value })}
            />
          </label>
          <label className="ws-field">
            输出格式
            <select
              aria-label="输出格式"
              value={format}
              disabled={busy}
              onChange={(e) => {
                reset()
                choose(e.target.value as Format58)
              }}
            >
              {Object.entries(formats58).map(([kind, f]) => (
                <option key={kind} value={kind}>
                  {f.label} · .{kind}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="ws-field">
          交付正文 · {input.text.length} / 30,000
          <textarea
            aria-label="交付正文"
            rows={6}
            disabled={busy}
            value={input.text}
            onChange={(e) => change({ ...input, text: e.target.value })}
            placeholder="可直接粘贴原文或以制表符分列的表格。"
          />
        </label>
        <label className="ws-field">
          调度目标（仅随转交发送）
          <input
            aria-label="调度目标"
            disabled={busy}
            value={input.goal ?? ''}
            onChange={(e) => change({ ...input, goal: e.target.value })}
          />
        </label>
        <div className="ws-row">
          <button className="ws-primary" disabled={busy || !input.text.trim()} onClick={preview}>
            预览交付
          </button>
          <span className="ws-muted">
            {local
              ? '先在本页预览，再单独确认写入或打开。'
              : '当前可离线下载。写入交付目录与打开应用需本机服务。'}
          </span>
        </div>
      </section>
      {output && (
        <section className="ws-card ws-stack" ref={last}>
          <div className="ws-row m58-head">
            <h3>
              {format === 'xlsx' ? <Sheet size={18} /> : <FileText size={18} />}
              {output.name}
            </h3>
            <span className="ws-muted">{output.bytes.length.toLocaleString()} 字节</span>
          </div>
          <Preview output={output} />
          <p className="ws-muted">
            {output.rows
              ? 'Excel 按换行和制表符分列，额外添加行号。可计算的公式会加单引号作为文本。'
              : '预览显示文字结构，实际分页取决于阅读应用。'}
            转交只传文件名、正文和目标，调度前需重新确认。
          </p>
          <div className="ws-row">
            <button className="ws-primary" disabled={busy} onClick={download}>
              <Download size={15} />
              下载文件
            </button>
            {local && !pending && (
              <button className="ws-btn" disabled={busy} onClick={requestWrite}>
                预览写入
              </button>
            )}
            <button className="ws-btn" disabled={busy || tooLong} onClick={() => transfer(60)}>
              转交分布式调度
              <ArrowRight size={14} />
            </button>
            <button className="ws-btn" disabled={busy || exceedsPlan} onClick={() => transfer(63)}>
              转交项目排期
              <ArrowRight size={14} />
            </button>
            <button
              className="ws-btn"
              disabled={busy || output.text.length > 12000 || output.goal.length > 1200}
              onClick={() => {
                try {
                  current()
                  share(71, title, output.text, output.goal)
                } catch (err) {
                  warn((err as Error).message)
                }
              }}
            >
              交给自主员工 <ArrowRight size={14} />
            </button>
            <button
              className="ws-btn"
              disabled={busy}
              onClick={() => share(47, '执行链路', output.run)}
            >
              查看执行链路
            </button>
          </div>
          {exceedsPlan && (
            <p className="ws-alert">
              转交项目排期前，请将文件名缩至 60 字以内（不含扩展名），正文不超过 12,000
              字，目标不超过 400 字。
            </p>
          )}
          {tooLong && (
            <p role="alert" className="ws-alert">
              可下载或写入原稿。转交调度前请将正文缩至 12,000 字以内，目标不超过 500 字。
            </p>
          )}
          {pending && (
            <div className="m58-confirm ws-stack">
              <b>
                {plan ? '将新建文件 · 不覆盖已有文件' : '已写入本机'} ·{' '}
                {pending.size.toLocaleString()} 字节
              </b>
              <code>
                {pending.folder}
                {pending.name}
              </code>
              <small>SHA-256 · {pending.digest}</small>
              {plan && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      disabled={busy}
                      aria-label="授权本次写入"
                      checked={grant}
                      onChange={(e) => allow(e.target.checked)}
                    />
                    仅允许这次写入上方文件，2 分钟内有效
                  </label>
                  <div className="ws-row">
                    <button className="ws-primary" disabled={busy || !grant} onClick={commit}>
                      确认写入
                    </button>
                    <button
                      className="ws-btn"
                      disabled={busy}
                      onClick={() => {
                        offer(undefined)
                        allow(false)
                        tell('已取消写入。')
                      }}
                    >
                      取消写入
                    </button>
                  </div>
                </>
              )}
              {written && written.mac && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      disabled={busy}
                      aria-label="授权本次打开"
                      checked={launch}
                      onChange={(e) => approve(e.target.checked)}
                    />
                    允许 2 分钟内用所选应用打开或定位一次
                  </label>
                  <div className="ws-row">
                    <button
                      className="ws-primary"
                      disabled={busy || !launch}
                      onClick={() => open('open')}
                    >
                      用 {formats58[format].app} 打开
                    </button>
                    <button
                      className="ws-btn"
                      disabled={busy || !launch}
                      onClick={() => open('reveal')}
                    >
                      在访达中显示
                    </button>
                    <button
                      className="ws-btn"
                      disabled={busy}
                      onClick={() => {
                        save(undefined)
                        approve(false)
                        tell('已取消打开，文件仍在交付目录。')
                      }}
                    >
                      取消打开
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}
      {error && (
        <p role="alert" className="ws-alert">
          {error}
        </p>
      )}
      {message && (
        <p className="ws-muted" role="status">
          {message}
        </p>
      )}
      {local && (
        <section className="ws-card ws-stack">
          <div className="m58-head ws-row">
            <h3>
              <FolderOpen size={18} />
              本机交付目录
            </h3>
            <button className="ws-btn" disabled={busy} onClick={list}>
              读取交付目录
            </button>
            {files && (
              <button className="ws-btn" disabled={busy} onClick={() => display(undefined)}>
                收起目录
              </button>
            )}
          </div>
          <p className="ws-muted">
            只读取当前浏览器和公司在本机服务目录中的交付文件。读入副本会替换上方编辑内容，写入前请改用新文件名。
          </p>
          {files && (
            <>
              <code>{files.folder}</code>
              {!files.files.length && <span className="ws-muted">还没有可读的交付文件。</span>}
              {files.files.map((f) => (
                <div className="ws-row m58-file" key={f.name}>
                  <span>{f.name}</span>
                  <small>
                    {f.size.toLocaleString()} 字节 · {new Date(f.modified).toLocaleString()}
                  </small>
                  <button
                    className="ws-btn"
                    disabled={busy}
                    aria-label={'读入副本 ' + f.name}
                    onClick={() => read(f)}
                  >
                    读入副本
                  </button>
                </div>
              ))}
            </>
          )}
        </section>
      )}
    </div>
  )
}
