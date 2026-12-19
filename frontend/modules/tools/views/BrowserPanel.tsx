import { browserRequest } from '../../../infrastructure/transport/connectors'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Download,
  ExternalLink,
  Globe,
  Search,
  Table2,
} from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { uid } from '../../../../shared/domain/office/journal'
import { trace, type TraceEvent } from '../../quality/application/trace'
import {
  address,
  demo,
  demoGoal,
  extract,
  fair,
  inputs,
  inspect,
  next,
  submission,
  type View,
  type Output,
  type Link,
} from '../application/browser'

type Visit = { kind: 'read' | 'submit' | 'attachment'; url: string; visited?: string[] }
type Review = Visit | { kind: 'save'; output: Output }
type Busy = { abort: AbortController; step: string; start: number; id: string }
const demoHome = () => inspect(demo(), [fair])
const message = (e: unknown) => (e instanceof Error ? e.message : '操作未完成，请重新核对。')

export default function M45Panel(props: ModuleProps) {
  return <Browser key={props.c.id} {...props} />
}
function Browser({ c, duty, share, canWrite }: ModuleProps) {
  const [page, setPage] = useState<View | undefined>(demoHome)
  const [remote, switchSite] = useState(false)
  const [origins, list] = useState<string[]>([])
  const [url, type] = useState('')
  const [goal, editGoal] = useState(demoGoal)
  const [history, remember] = useState<View[]>([])
  const [values, fill] = useState<string[][]>([[]])
  const [table, selectTable] = useState(-1)
  const [selection, mark] = useState<number[]>([])
  const [pending, review] = useState<Review>()
  const [error, warn] = useState('')
  const [notice, note] = useState('')
  const [busy, wait] = useState(false)
  const [steps, record] = useState<string[]>([])
  const running = useRef<Busy | null>(null)
  const run = useRef('')
  const lock = useRef<Review | undefined>(undefined)
  const consent = useRef<HTMLElement>(null)
  function log(
    step: string,
    status: TraceEvent['status'] = 'done',
    start = Date.now(),
    code?: string,
    id?: string,
  ) {
    run.current ||= uid()
    const key = trace(c.id, {
      module: 45,
      run: run.current,
      step,
      status,
      start,
      code,
      id,
      ...(status === 'running' ? {} : { end: Math.max(start, Date.now()) }),
    })
    if (status !== 'running')
      record((previous) =>
        [...previous, step + (status === 'done' ? '' : ' · ' + (code || '停止'))].slice(-12),
      )
    return key
  }
  useLayoutEffect(
    () => () => {
      const work = running.current
      if (work) {
        running.current = null
        work.abort.abort()
        trace(c.id, {
          id: work.id,
          run: run.current,
          module: 45,
          step: work.step,
          start: work.start,
          end: Math.max(work.start, Date.now()),
          status: 'stopped',
          code: '离开页面',
        })
      }
    },
    [c.id],
  )
  useLayoutEffect(() => {
    if (pending) consent.current?.scrollIntoView?.({ block: 'nearest' })
  }, [pending])

  function reset() {
    lock.current = undefined
    review(undefined)
    warn('')
    note('')
  }
  function ask(item: Review) {
    lock.current = item
    review(item)
    warn('')
    note('')
  }
  function fresh() {
    if (!canWrite || canWrite()) return true
    warn('本页存档已过期，请刷新后再操作。')
    return false
  }
  function show(p: View | undefined, previous: View[]) {
    reset()
    setPage(p)
    remember(previous.slice(-6))
    fill(p?.forms.map(() => []) || [])
    type(p && new URL(p.url).origin !== fair ? p.url : '')
    selectTable(p?.tables.length ? 0 : -1)
    mark([])
  }
  function restart(web: boolean) {
    if (running.current) return
    run.current = uid()
    record([])
    switchSite(web)
    editGoal(web ? '' : demoGoal)
    list([])
    show(web ? undefined : demoHome(), [])
  }
  function preview(p: View, index: number, selected: number[]) {
    try {
      const output = extract(p, index, selected)
      selectTable(index)
      mark(selected)
      log(index === -2 ? '预览附件' : index === -1 ? '提取正文' : '提取表格')
      ask({ kind: 'save', output })
    } catch (e) {
      warn(message(e))
    }
  }
  function loadDemo(target: string, file: boolean) {
    return inspect(demo(target), [fair], file)
  }
  // Only in-memory demo links may advance without an additional gate.
  // Every remote request and every GET form, download or handoff pauses here.
  function drive(p: View, seen: string[], previous: View[]) {
    const action = next(p, goal, seen)
    if (action.kind === 'stop') {
      log('选择下一步', 'blocked', Date.now(), '需要人工选择')
      note(action.reason)
    } else if (action.kind === 'search') {
      fill((old) => p.forms.map((_, i) => (i === action.index ? action.values : old[i] || [])))
      log('按目标填写查询')
      ask({ kind: 'submit', url: action.url, visited: seen })
    } else if (action.kind === 'link') {
      const { link } = action
      log('选择匹配链接')
      if (remote) ask({ kind: link.file ? 'attachment' : 'read', url: link.url, visited: seen })
      else {
        const opened = loadDemo(link.url, link.file)
        const past = [...previous, p]
        show(opened, past)
        log('打开示例链接')
        drive(opened, [...seen, link.url], past)
      }
    } else if (action.kind === 'file') preview(p, -2, [])
    else preview(p, action.table, action.selected)
  }
  function plan() {
    if (!page || running.current || pending || !fresh()) return
    reset()
    run.current = uid()
    record([])
    log('识别目标')
    try {
      drive(page, [page.url], history)
    } catch (e) {
      warn(message(e))
      log('规划浏览步骤', 'failed', Date.now(), '页面无法处理')
    }
  }
  function manual(link: Link) {
    reset()
    if (remote) return ask({ kind: link.file ? 'attachment' : 'read', url: link.url })
    try {
      const p = loadDemo(link.url, link.file)
      show(p, page ? [...history, page] : [])
      log('打开示例链接')
      if (link.file) preview(p, -2, [])
    } catch (e) {
      warn(message(e))
    }
  }
  function cancel() {
    const work = running.current
    if (work) {
      running.current = null
      work.abort.abort()
      wait(false)
      log(work.step, 'stopped', work.start, '停止等待', work.id)
    } else if (pending) log('取消确认', 'stopped')
    reset()
    note(work ? '已停止等待，已发出的请求可能到达站点。未自动重试。' : '已取消，可修改后重新预览。')
  }
  async function loadRemote(visit?: Visit) {
    if (!remote || running.current || !duty || !fresh()) return
    if (visit && (!visit.url || address(visit.url, origins) !== visit.url))
      return warn('只可读取服务许可的安全地址。')
    const step = !visit
      ? '读取站点配置'
      : visit.kind === 'submit'
        ? '提交公开查询'
        : visit.kind === 'read'
          ? '读取公开页面'
          : '读取文本附件'
    const start = Date.now()
    const work: Busy = {
      start,
      step,
      abort: new AbortController(),
      id: log(step, 'running', start),
    }
    running.current = work
    wait(true)
    const timer = window.setTimeout(() => work.abort.abort(), 17000)
    try {
      const result = await browserRequest(
        visit ? { action: 'read', url: visit.url, confirmed: true } : { action: 'origins' },
        work.abort.signal,
      )
      if (running.current !== work) return
      if (work.abort.signal.aborted) throw Error('读取超时，未自动重试。')
      if (canWrite && !canWrite()) throw Error('公司状态已更改，已丢弃响应。')
      if (!visit) {
        const sites = result.origins
        if (
          !Array.isArray(sites) ||
          sites.length > 16 ||
          !sites.every((x) => typeof x === 'string' && x !== fair && address(x, [x]) === x + '/')
        )
          throw Error('允许站点配置无效。')
        list(sites)
        type(sites[0] ? sites[0] + '/' : '')
        if (!sites.length)
          note('尚未配置站点，请在 .env.local 设置 CONSORS_BROWSER_ORIGINS 并重启本机服务。')
        log(step, 'done', start, undefined, work.id)
      } else {
        if (result.url !== visit.url) throw Error('页面回执地址不匹配，已丢弃。')
        const p = inspect(result, origins, visit.kind === 'attachment')
        const past = page ? [...history, page] : []
        show(p, past)
        log(step, 'done', start, undefined, work.id)
        if (visit.visited) drive(p, [...visit.visited, p.url], past)
        else if (visit.kind === 'attachment') preview(p, -2, [])
      }
    } catch (e) {
      if (running.current !== work) return
      warn(work.abort.signal.aborted ? '访问超时，未自动重试。' : message(e))
      log(step, 'failed', start, work.abort.signal.aborted ? '超时' : '读取失败', work.id)
    } finally {
      window.clearTimeout(timer)
      if (running.current === work) {
        running.current = null
        wait(false)
      }
    }
  }
  function confirm(item: Review, target?: 43 | 44) {
    if (lock.current !== item || running.current) return
    reset()
    if (!fresh()) return
    try {
      if (item.kind === 'save') {
        if (!page) return
        const { name, body, csv } = item.output
        if (target) {
          const payload = target === 43 && item.output.summary ? item.output.summary : body
          if (payload.length > 12000) throw Error('转交限 12,000 字符，请减少选行后再试。')
          log(target === 43 ? '转交自主规划' : '转交代码运行')
          const instruction =
            target === 43
              ? csv
                ? '提取要点和关键数字，保留每行出处。'
                : '提取资料要点并核对出处。'
              : csv
                ? '汇总表格中的数值并核对原文。'
                : '整理所选资料并核对出处。'
          return share(
            target,
            target === 43 && csv ? '网页表格摘录.txt' : name,
            payload,
            instruction,
            undefined,
            run.current,
          )
        }
        const a = document.createElement('a')
        const href = URL.createObjectURL(
          new Blob([csv ? '\ufeff' : '', body], {
            type: csv ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8',
          }),
        )
        a.href = href
        a.download = name
        a.click()
        window.setTimeout(() => URL.revokeObjectURL(href), 1000)
        note('已请求下载 ' + name + '，请在浏览器中核对文件。')
        log('请求下载')
      } else if (remote) void loadRemote(item)
      else {
        const p = loadDemo(item.url, item.kind === 'attachment')
        const past = page ? [...history, page] : []
        show(p, past)
        log('提交示例查询')
        if (item.visited) drive(p, [...item.visited, p.url], past)
      }
    } catch (e) {
      warn(message(e))
      log('执行已确认操作', 'failed', Date.now(), '无法完成')
    }
  }

  const rows = table >= 0 ? page?.tables[table]?.rows : page?.rows
  const blocked = busy || !!pending
  const selectedTable = page?.tables[table]
  function checkbox(i: number) {
    return (
      <input
        type="checkbox"
        aria-label={'选取第 ' + (i + 1) + ' 行'}
        disabled={blocked}
        checked={selection.includes(i)}
        onChange={(e) => {
          reset()
          mark(e.target.checked ? [...selection, i] : selection.filter((n) => n !== i))
        }}
      />
    )
  }
  return (
    <div className="m45 ws-stack" aria-busy={busy}>
      <section className="ws-card ws-stack m45-goal">
        <div className="ws-row">
          <Bot size={21} />
          <strong>按目标浏览</strong>
          <div className="ws-row m45-modes">
            <button
              className="ws-btn"
              aria-pressed={!remote}
              disabled={busy}
              onClick={() => restart(false)}
            >
              会展演练
            </button>
            <button
              className="ws-btn"
              aria-pressed={remote}
              disabled={busy || remote}
              onClick={() => restart(true)}
            >
              公开站点
            </button>
          </div>
        </div>
        <div className="ws-row">
          <input
            aria-label="浏览目标"
            maxLength={240}
            value={goal}
            disabled={busy}
            placeholder="例如，搜索「展览」，提取场次表"
            onChange={(e) => {
              reset()
              editGoal(e.target.value)
              fill(page?.forms.map(() => []) || [])
              mark([])
            }}
          />
          <button className="ws-primary" disabled={blocked || !page || !goal.trim()} onClick={plan}>
            按目标执行 <ArrowRight size={15} />
          </button>
        </div>
        <p className="ws-muted">
          本地规则按目标填表、选择链接和提取内容。每次提交、对外访问和下载前暂停。页面副本仅本次保留。
        </p>
        {remote &&
          (!duty ? (
            <p className="m45-hint">
              请在本机服务版配置 CONSORS_BROWSER_ORIGINS 后打开。当前可用会展演练。
            </p>
          ) : (
            <>
              <div className="ws-row">
                {!origins.length ? (
                  <button
                    className="ws-btn"
                    disabled={blocked}
                    onClick={() => {
                      reset()
                      void loadRemote()
                    }}
                  >
                    读取允许的站点
                  </button>
                ) : (
                  <>
                    <select
                      aria-label="站点"
                      value={origins.find((x) => url === x || url.startsWith(x + '/')) || ''}
                      onChange={(e) => {
                        reset()
                        type(e.target.value + '/')
                      }}
                      disabled={busy}
                    >
                      <option disabled value="">
                        选择站点
                      </option>
                      {origins.map((item) => (
                        <option value={item} key={item}>
                          {new URL(item).hostname}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="访问地址"
                      value={url}
                      type="url"
                      autoComplete="off"
                      maxLength={2048}
                      disabled={busy}
                      onChange={(e) => {
                        reset()
                        type(e.target.value)
                      }}
                    />
                    <button
                      className="ws-btn"
                      disabled={blocked}
                      onClick={() => {
                        reset()
                        const target = address(url.trim(), origins)
                        if (target) ask({ kind: 'read', url: target })
                        else warn('请填写允许的 HTTPS 站点地址，移除敏感字段或无关参数。')
                      }}
                    >
                      预览访问
                    </button>
                  </>
                )}
              </div>
              <small className="ws-muted">
                只读静态 HTML 和 UTF-8 纯文本。表单限同站公开 GET
                查询，不执行脚本、登录、付款或写入操作。
              </small>
            </>
          ))}
      </section>
      {pending && (
        <section className="m45-review ws-card ws-stack" aria-label="浏览操作预览" ref={consent}>
          {pending.kind === 'save' ? (
            <>
              <div className="ws-row">
                <Download size={17} />
                <strong>核对下载内容</strong>
                <small>
                  {pending.output.name} · {pending.output.body.length} 字符
                </small>
              </div>
              <code>{page?.url}</code>
              <pre>{pending.output.body}</pre>
              {pending.output.summary && (
                <details>
                  <summary>核对转给自主规划的逐行摘录</summary>
                  <pre>{pending.output.summary}</pre>
                </details>
              )}
              <p className="ws-muted">
                {pending.output.csv
                  ? 'CSV 将添加 UTF-8 标记，疑似公式的单元格已加前导单引号。自主规划会附带页面标题与地址。'
                  : '文件只作为纯文本保存。'}{' '}
                转交仅带入编辑区，仍须单独授权执行。
              </p>
              <div className="ws-row">
                <button className="ws-primary" onClick={() => confirm(pending)}>
                  确认下载 {pending.output.csv ? 'CSV' : 'TXT'}
                </button>
                <button
                  className="ws-btn"
                  disabled={(pending.output.summary || pending.output.body).length > 12000}
                  onClick={() => confirm(pending, 43)}
                >
                  转交自主规划
                </button>
                <button
                  className="ws-btn"
                  disabled={pending.output.body.length > 12000}
                  onClick={() => confirm(pending, 44)}
                >
                  转交代码运行
                </button>
                <button className="ws-btn" onClick={cancel}>
                  取消预览
                </button>
              </div>
            </>
          ) : (
            <>
              <strong>
                {pending.kind === 'submit'
                  ? '核对表单提交'
                  : pending.kind === 'attachment'
                    ? '核对附件来源'
                    : '核对本次访问'}{' '}
                · {remote ? '公开站点' : '虚构演练'}
              </strong>
              <code>GET {pending.url}</code>
              {new URL(pending.url).search && (
                <div className="ws-row">
                  {Array.from(new URL(pending.url).searchParams).map(([k, v]) => (
                    <span className="m45-param" key={k}>
                      {k} = {v}
                    </span>
                  ))}
                </div>
              )}
              <p>
                {remote
                  ? '站点可看到地址、查询参数和来源 IP。请勿发送公司内部资料、凭证或个人信息。'
                  : '只读取内置虚构页面，不访问网络。'}
                {pending.visited ? '确认后按原目标继续，在下一次授权前暂停。' : ''}
              </p>
              <div className="ws-row">
                <button className="ws-primary" onClick={() => confirm(pending)}>
                  {pending.kind === 'submit' ? '确认提交一次' : '确认读取一次'}
                </button>
                <button className="ws-btn" onClick={cancel}>
                  取消预览
                </button>
              </div>
            </>
          )}
        </section>
      )}
      {busy && (
        <div className="ws-row" role="status">
          正在读取…{' '}
          <button className="ws-btn" onClick={cancel}>
            停止等待
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="ws-alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="m45-hint">
          {notice}
        </p>
      )}
      {!!steps.length && (
        <div className="m45-path ws-row">
          <span>{steps.slice(-4).join(' → ')}</span>
          <button
            className="link"
            disabled={busy}
            onClick={() => share(47, '执行链路', run.current)}
          >
            查看执行观测
            <ExternalLink size={13} />
          </button>
        </div>
      )}
      {page && (
        <section className="ws-card ws-stack m45-browser" aria-label="静态页面副本">
          <div className="ws-row m45-address">
            <button
              className="ws-btn"
              aria-label="返回上页副本"
              disabled={blocked || !history.length}
              onClick={() => show(history[history.length - 1], history.slice(0, -1))}
            >
              <ArrowLeft size={16} />
            </button>
            <Globe size={16} />
            <code>{page.url}</code>
            <small>{remote ? '公开页面' : '虚构演练'}</small>
          </div>
          <h3>{page.title}</h3>
          {(page.rejected > 0 || page.limited) && (
            <p className="ws-muted">
              {page.rejected > 0 ? '已忽略 ' + page.rejected + ' 个不受支持的表单。' : ''}
              {page.limited ? '仅显示可处理的部分，请核对原站。' : ''}
            </p>
          )}
          {page.forms.map((form, i) => (
            <div key={i} className="m45-form ws-stack">
              <b>
                <Search size={15} /> 查询表单 {page.forms.length > 1 ? i + 1 : ''}
              </b>
              <div className="ws-row">
                {form.fields.map((f, j) => {
                  const set = (value: string) => {
                    reset()
                    fill(
                      values.map((r, k) =>
                        k === i ? form.fields.map((_, n) => (n === j ? value : r[n] || '')) : r,
                      ),
                    )
                  }
                  return (
                    <label key={f.key} className="ws-field">
                      {f.label} · {f.key}
                      {f.options ? (
                        <select
                          disabled={busy}
                          aria-label={f.label}
                          value={values[i]?.[j] || ''}
                          onChange={(e) => set(e.target.value)}
                        >
                          <option value="">请选择</option>
                          {f.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          autoComplete="off"
                          disabled={busy}
                          maxLength={120}
                          aria-label={f.label}
                          value={values[i]?.[j] || ''}
                          onChange={(e) => set(e.target.value)}
                        />
                      )}
                    </label>
                  )
                })}
              </div>
              <div className="ws-row">
                <button
                  className="ws-btn"
                  disabled={blocked}
                  onClick={() => {
                    reset()
                    const v = inputs(form, goal)
                    fill(values.map((r, k) => (k === i ? v : r)))
                    note('已预填 ' + v.filter(Boolean).length + ' 项，请核对其余字段。')
                    log('按目标填写查询')
                  }}
                >
                  按目标填表
                </button>
                <button
                  className="ws-btn"
                  disabled={blocked}
                  onClick={() => {
                    reset()
                    try {
                      ask({
                        kind: 'submit',
                        url: submission(
                          form,
                          form.fields.map((_, k) => values[i]?.[k] || ''),
                          page.url,
                        ),
                      })
                    } catch (e) {
                      warn(message(e))
                    }
                  }}
                >
                  预览提交
                </button>
              </div>
            </div>
          ))}
          {!!page.links.length && (
            <div className="ws-row m45-links">
              {page.links.map((link) => (
                <button
                  key={link.url}
                  className="ws-btn"
                  title={link.url}
                  disabled={blocked}
                  onClick={() => manual(link)}
                >
                  {link.file ? <Download size={14} /> : <ArrowRight size={14} />}
                  {link.label}
                </button>
              ))}
            </div>
          )}
          {(!!page.tables.length || !!page.rows.length) && (
            <div className="ws-stack m45-capture">
              <div className="ws-row">
                {page.tables.map((t, i) => (
                  <button
                    key={i}
                    aria-pressed={table === i}
                    disabled={blocked}
                    className="ws-btn"
                    onClick={() => {
                      reset()
                      selectTable(i)
                      mark([])
                    }}
                  >
                    <Table2 size={15} />
                    {t.name}
                  </button>
                ))}
                {!!page.rows.length && (
                  <button
                    className="ws-btn"
                    aria-pressed={table === -1}
                    disabled={blocked}
                    onClick={() => {
                      reset()
                      selectTable(-1)
                      mark([])
                    }}
                  >
                    正文 · {page.rows.length} 行
                  </button>
                )}
                {page.file && (
                  <button
                    className="ws-btn"
                    disabled={blocked}
                    onClick={() => preview(page, -2, [])}
                  >
                    预览完整附件
                  </button>
                )}
              </div>
              {rows && (
                <>
                  <div className="m45-scroll">
                    {selectedTable ? (
                      <table>
                        <thead>
                          <tr>
                            <th>选择</th>
                            {selectedTable.head.map((h, i) => (
                              <th key={i}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {selectedTable.rows.map((row, i) => (
                            <tr key={i}>
                              <td>{checkbox(i)}</td>
                              {row.map((v, j) => (
                                <td key={j}>{v}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      page.rows.map((r, i) => (
                        <label className="m45-line" key={i}>
                          {checkbox(i)}
                          <small>{i + 1}</small>
                          <span>{r}</span>
                        </label>
                      ))
                    )}
                  </div>
                  <div className="ws-row">
                    <button
                      className="ws-btn"
                      disabled={blocked}
                      onClick={() => {
                        reset()
                        mark(selection.length === rows.length ? [] : rows.map((_, i) => i))
                      }}
                    >
                      {selection.length === rows.length ? '取消全选' : '全选本页'}
                    </button>
                    <button
                      className="ws-btn"
                      disabled={blocked || !selection.length}
                      onClick={() => preview(page, table, selection)}
                    >
                      预览所选 {selection.length} 行
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
