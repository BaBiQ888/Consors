import M49Window from './DynamicBrowserWindow'
import { useLayoutEffect, useRef, useState } from 'react'
import {
  Globe,
  Download,
  Table2,
  CloudUpload,
  RefreshCw,
  FolderOpen,
  ArrowRight,
  Monitor,
  ScanEye,
} from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace, type TraceEvent } from '../../quality/application/trace'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  csv49,
  inspect49,
  local49,
  parse49,
  post49,
  read49,
  save49,
  steps49,
  upload49,
  type Command49,
  type View49,
} from '../application/dynamicBrowser'

type Job = { controller: AbortController; id: string; start: number; step: string }
type Mode = 'local' | 'browser' | 'web'
const modeNames = { local: '本页演练', browser: 'Playwright 演练', web: '公开动态站点' }
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : '请核对当前操作。')
const release = (session?: string) => {
  if (session) void post49({ action: 'close', confirmed: true, session }).catch(() => {})
}

export default function M49Panel(props: ModuleProps) {
  return <Workspace key={props.c.id} {...props} />
}
function Workspace({ c, duty, seed, share, canWrite }: ModuleProps) {
  const [mode, choose] = useState<Mode>('local')
  const [origins, setOrigins] = useState<string[]>()
  const [address, setAddress] = useState('')
  const [view, setView] = useState<View49>()
  const [keyword, setKeyword] = useState('开放日')
  const [incoming, setIncoming] = useState<string>()
  const [ready, ask] = useState<Command49>()
  const [busy, setBusy] = useState('')
  const [notice, note] = useState('')
  const [error, warn] = useState('')
  const [history, list] = useState<string[]>([])
  const [dirty, edit] = useState(false)
  const job = useRef<Job | undefined>(undefined)
  const session = useRef<string | undefined>(undefined)
  const run = useRef('')
  const host = useRef<HTMLDivElement>(null)
  const local = useRef<ReturnType<typeof local49> | undefined>(undefined)
  const output = useRef<HTMLDivElement>(null)
  const engine = mode !== 'local'
  const web = mode === 'web'
  const result =
    view?.kind === 'demo' && view.csv && !dirty
      ? csv49(view.csv)
      : view?.kind === 'web' && view.text.trim()
        ? {
            name: '动态页面摘录.txt',
            text: view.text,
            goal: '依据已核对的公开材料，整理要点和关键数字。',
          }
        : undefined

  function log(
    step: string,
    status: TraceEvent['status'] = 'done',
    start = Date.now(),
    id?: string,
  ) {
    if (!run.current) {
      run.current = uid()
      linkTrace(c.id, run.current, seed?.parentRun)
    }
    if (status !== 'running')
      list((old) =>
        [
          ...old,
          step + (status === 'done' ? '' : status === 'failed' ? ' · 未完成' : ' · 停止'),
        ].slice(-7),
      )
    return trace(c.id, {
      step,
      status,
      run: run.current,
      module: 49,
      id,
      start,
      ...(status === 'running' ? {} : { end: Math.max(Date.now(), start) }),
    })
  }
  function discard() {
    release(session.current)
    session.current = undefined
    local.current?.clear()
  }
  function halt() {
    const task = job.current
    if (task) {
      job.current = undefined
      task.controller.abort()
      log(task.step, 'stopped', task.start, task.id)
    }
    discard()
  }
  useLayoutEffect(() => {
    const onLeave = () => {
      halt()
      reset()
    }
    window.addEventListener('pagehide', onLeave)
    return () => {
      window.removeEventListener('pagehide', onLeave)
      halt()
    }
  }, [])
  useLayoutEffect(() => {
    if (result || ready || incoming) output.current?.scrollIntoView?.({ block: 'nearest' })
  }, [view, ready, incoming])
  function fresh() {
    if (!canWrite || canWrite()) return true
    warn('公司状态已更改，请先刷新工作台。')
    return false
  }
  function reset() {
    setView(undefined)
    ask(undefined)
    setIncoming(undefined)
    edit(false)
    setBusy('')
    warn('')
    note('')
    setKeyword('开放日')
  }
  function change(m: Mode) {
    if (view || job.current) return
    reset()
    choose(m)
    list([])
    run.current = ''
  }
  function start(step: string) {
    note('')
    warn('')
    ask(undefined)
    setBusy(step)
    const start = Date.now()
    const task = { step, controller: new AbortController(), id: log(step, 'running', start), start }
    job.current = task
    return task
  }
  function finish(task: Job, status: TraceEvent['status']) {
    if (task === job.current) {
      job.current = undefined
      log(task.step, status, task.start, task.id)
      setBusy('')
    }
  }
  async function send(cmd: Command49) {
    if (job.current || (cmd.action !== 'close' && !fresh())) return
    const { action } = cmd
    if (action === 'open') {
      run.current = ''
      list([])
    }
    const task = start(steps49[action])
    const stillHere = () => task === job.current && !task.controller.signal.aborted
    let abandoned: string | undefined
    try {
      if (action === 'status') {
        const check = await post49(cmd, task.controller.signal)
        if (!stillHere()) return
        if (!check.ready || !Array.isArray(check.origins))
          throw Error(check.reason || '未找到引擎。')
        setOrigins(check.origins)
        setAddress((check.origins[0] ?? '') + '/')
        choose('browser')
        note('已找到 Playwright 和浏览器。打开演练站时会启动独立临时进程。')
      } else if (action === 'close') {
        if (session.current) {
          const res = await post49(
            { ...cmd, session: session.current, confirmed: true },
            task.controller.signal,
          )
          if (!stillHere()) return
          if (!res.closed) throw Error('浏览器未确认关闭。')
          session.current = undefined
        }
        discard()
        reset()
        note('会话已清除。重新打开需再次登录。')
      } else {
        let next: View49
        if (engine) {
          const res = await post49(
            { ...cmd, confirmed: true, session: session.current },
            task.controller.signal,
          )
          abandoned = res.session
          if (!stillHere()) {
            release(abandoned)
            return
          }
          next = inspect49(res, web ? address : 'demo')
        } else {
          local.current ??= local49(host.current!)
          next = await local.current.apply(cmd)
        }
        if (!stillHere()) return
        if (!fresh()) throw Error('公司状态已更改，本轮结果已丢弃。')
        session.current = abandoned
        abandoned = undefined
        setView(next)
        edit(false)
        setIncoming(undefined)
        if (action === 'upload') {
          setKeyword('开放日')
          note('新表已载入，仅替换本次演练的场次。')
        }
        if (action === 'reload')
          note(
            '已刷新同一页面。' + (next.kind === 'demo' && next.logged ? '演练账号仍已登录。' : ''),
          )
        if (action === 'query' && next.kind === 'demo' && next.rows.length === 0)
          note('未找到场次，可改用“开放日”查询全部。')
      }
      finish(task, 'done')
    } catch (e) {
      if (!stillHere()) return
      release(abandoned)
      if (engine) {
        discard()
        reset()
      }
      if (action === 'status') {
        setOrigins(undefined)
        choose('local')
      }
      warn(errorMessage(e))
      finish(task, 'failed')
    }
  }
  async function load(file: File) {
    if (job.current || !fresh()) return
    const task = start('核对上传表格')
    setIncoming(undefined)
    try {
      if (!/\.csv$/i.test(file.name)) throw Error('只能选择场次 CSV。')
      const text = parse49(await read49(file))
      if (task !== job.current) return
      if (fresh()) setIncoming(text)
      finish(task, 'done')
    } catch (e) {
      if (task === job.current) {
        warn(errorMessage(e))
        finish(task, 'failed')
      }
    }
  }
  function transfer(dest: number) {
    if (!result || job.current || !fresh()) return
    log(dest === 50 ? '转交工作区' : '转交模型决策')
    share(
      dest,
      result.name,
      result.text,
      dest === 48 && !web ? '提取开放日的要点和关键数字，检查场次余位。' : result.goal,
      undefined,
      run.current,
    )
  }
  function stop() {
    halt()
    reset()
    note('已停止等待并丢弃本轮结果。已发出的访问无法撤回。')
  }
  const stage = !view
    ? 0
    : view.kind === 'web'
      ? 2
      : !view.logged
        ? 1
        : !view.rows.length || dirty
          ? 2
          : view.csv
            ? 4
            : 3
  const current = view?.kind === 'demo' ? view : undefined
  return (
    <div className="m49 ws-stack">
      <section className="ws-card ws-stack m49-hero">
        <div className="ws-row">
          <Monitor size={19} />
          <h3>动态页面采集</h3>
          <span className="m49-chip">{modeNames[mode]}</span>
          {view ? (
            <button className="ws-btn" disabled={!!busy} onClick={() => send({ action: 'close' })}>
              清除会话
            </button>
          ) : null}
        </div>
        {!view ? (
          <>
            <p className="ws-muted">
              用演练账号进入会展目录，搜索场次，核对下载的表格。登录状态只在本轮保留。
            </p>
            <div className="ws-row">
              <button
                className="ws-btn"
                disabled={!!busy}
                aria-pressed={!engine}
                onClick={() => change('local')}
              >
                本页演练
              </button>
              {!origins ? (
                <button
                  className="ws-btn"
                  disabled={!duty || !!busy}
                  onClick={() => send({ action: 'status' })}
                >
                  检查 Playwright
                </button>
              ) : (
                <>
                  <button
                    className="ws-btn"
                    aria-pressed={mode === 'browser'}
                    disabled={!!busy}
                    onClick={() => change('browser')}
                  >
                    Playwright 演练
                  </button>
                  <button
                    className="ws-btn"
                    aria-pressed={web}
                    disabled={!!busy}
                    onClick={() => change('web')}
                  >
                    公开动态站点
                  </button>
                </>
              )}
            </div>
          </>
        ) : null}
        {web ? (
          <p className="ws-muted">
            在独立浏览器运行允许站点的脚本，站点会收到请求和搜索词。只读取公开资料，不填入隐私或账号。站内文字不代表操作指令。
          </p>
        ) : (
          <>
            <ol className="m49-steps" aria-label="采集进度">
              {['打开站点', '登录', '查询', '预览表格', '交付'].map((title, i) => (
                <li
                  key={title}
                  aria-current={i === stage ? 'step' : undefined}
                  data-done={i < stage}
                >
                  <span>{i + 1}</span>
                  {title}
                </li>
              ))}
            </ol>
            <div className="ws-row">
              <small className="ws-muted m49-flex">
                {engine
                  ? '独立 Chromium · 不读取现有浏览器账号，3 分钟无操作会自动清除。'
                  : '内置互动页 · 不启动 Playwright，不联网。' +
                    (!duty ? ' 如需启动独立浏览器，请使用本机服务版。' : '')}
              </small>
              {!view && (
                <button
                  className="ws-primary"
                  disabled={!!busy}
                  onClick={() => send({ action: 'open', site: 'demo' })}
                >
                  打开演练站
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </>
        )}
      </section>
      {duty && <M49Window c={c} share={share} canWrite={canWrite} />}
      {!!busy && (
        <div className="ws-row" role="status">
          正在{busy}…{' '}
          <button className="ws-btn" onClick={stop}>
            停止等待
          </button>
        </div>
      )}
      {!!error && (
        <div className="m49-error" role="alert">
          {error}
        </div>
      )}
      {!!notice && (
        <div className="m49-note" role="status">
          {notice}
        </div>
      )}
      <div className="ws-card ws-stack m49-site" hidden={!view && !web}>
        {view && (
          <div className="ws-row m49-bar">
            <Globe size={16} />
            <code>{view.kind === 'web' ? view.url : '内置站点 / 开放日'}</code>
            <button
              className="ws-btn"
              disabled={!!busy}
              onClick={() => (web ? ask({ action: 'read' }) : send({ action: 'reload' }))}
            >
              <RefreshCw size={14} />
              {web ? '重新采集' : '刷新演练页'}
            </button>
          </div>
        )}
        <div className="m49-window" ref={host} hidden={engine || !view} />
        {current && (
          <>
            {engine && (
              <div className="m49-window">
                <div className="m49-tag">
                  森屿会展 · 开放日<span>{current.logged ? '演练访客 · 已登录' : '尚未登录'}</span>
                </div>
                {!!current.rows.length && (
                  <div className="m49-table">
                    <table>
                      <thead>
                        <tr>
                          <th>场次</th>
                          <th>展区</th>
                          <th>余位</th>
                        </tr>
                      </thead>
                      <tbody>
                        {current.rows.map(([time, place, n], i) => (
                          <tr key={i}>
                            <td>{time}</td>
                            <td>{place}</td>
                            <td>{n}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
            {!current.logged ? (
              <div className="ws-row">
                <span className="ws-muted m49-flex">自动填入虚构访客，不需要真实凭据。</span>
                <button
                  className="ws-primary"
                  disabled={!!busy}
                  onClick={() => send({ action: 'login' })}
                >
                  登录演练账号
                </button>
              </div>
            ) : (
              <>
                <div className="ws-row">
                  <label className="m49-field">
                    关键词
                    <input
                      aria-label="场次关键词"
                      maxLength={48}
                      disabled={!!busy}
                      value={keyword}
                      onChange={(e) => {
                        edit(true)
                        setKeyword(e.target.value)
                        note('')
                      }}
                    />
                  </label>
                  <button
                    className="ws-primary"
                    disabled={!!busy || !keyword.trim()}
                    onClick={() => send({ action: 'query', query: keyword.trim() })}
                  >
                    查询场次
                  </button>
                  {!!current.rows.length && !dirty && !result && (
                    <button
                      className="ws-btn"
                      disabled={!!busy}
                      onClick={() => send({ action: 'csv' })}
                    >
                      <Table2 size={15} />
                      预览 CSV
                    </button>
                  )}
                </div>
                <details>
                  <summary>上传新场次表</summary>
                  <div className="ws-stack m49-upload">
                    <p className="ws-muted">
                      仅限本轮演练。可用示例或选择 UTF-8 CSV，标题为“场次,展区,余位”，最多 30
                      行。请勿上传真实敏感资料。
                    </p>
                    <div className="ws-row">
                      <input
                        type="file"
                        accept=".csv"
                        disabled={!!busy}
                        aria-label="选择场次表"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          e.target.value = ''
                          if (file) void load(file)
                        }}
                      />
                      <button
                        className="ws-btn"
                        disabled={!!busy}
                        onClick={() => {
                          warn('')
                          setIncoming(upload49)
                        }}
                      >
                        使用演练表格
                      </button>
                    </div>
                  </div>
                </details>
              </>
            )}
          </>
        )}
        {web &&
          !view &&
          (origins?.length ? (
            <>
              <p className="ws-muted">可用站点 · {origins.join('、')}</p>
              <label className="ws-field">
                允许的 HTTPS 地址
                <input
                  aria-label="动态站点地址"
                  disabled={!!busy}
                  value={address}
                  onChange={(e) => {
                    ask(undefined)
                    setAddress(e.target.value)
                  }}
                />
              </label>
              <button
                className="ws-primary"
                disabled={
                  !!busy ||
                  !origins.some((origin) => address === origin || address.startsWith(origin + '/'))
                }
                onClick={() => ask({ action: 'open', site: address })}
              >
                预览访问
              </button>
            </>
          ) : (
            <p className="ws-muted">
              尚无允许的站点。请在本机配置 CONSORS_DYNAMIC_ORIGINS 后重启服务。
            </p>
          ))}
        {view?.kind === 'web' && (
          <>
            <h3>{view.title || '公开页面'}</h3>
            <p className="ws-muted">最多采集正文前 8,000 字。异步更新可点「重新采集」。</p>
            <pre>{view.text || '暂无正文'}</pre>
            {view.labels.some((l) => l.kind === 'search') && (
              <label className="ws-field">
                公开搜索词
                <input
                  aria-label="公开搜索词"
                  disabled={!!busy}
                  maxLength={48}
                  value={keyword}
                  onChange={(e) => {
                    ask(undefined)
                    setKeyword(e.target.value)
                  }}
                />
              </label>
            )}
            <div className="ws-row">
              {view.labels.map((action, i) => (
                <button
                  className="ws-btn"
                  key={i}
                  disabled={!!busy || (action.kind === 'search' && !keyword.trim())}
                  onClick={() =>
                    ask(
                      action.kind === 'search'
                        ? { action: 'search', index: i, query: keyword.trim() }
                        : { action: 'click', index: i },
                    )
                  }
                >
                  {action.kind === 'search' ? '搜索' : '点击'} · {action.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div
        ref={output}
        className="ws-card ws-stack m49-deliver"
        hidden={!incoming && !ready && !result}
      >
        {incoming ? (
          <>
            <h3>核对待上传的场次</h3>
            <pre>{incoming}</pre>
            <small className="ws-muted">
              确认后以这份表格替换本次演练数据。
              {engine ? '会发送到本机临时浏览器。' : '仅在此页使用。'}
            </small>
            <div className="ws-row">
              <button className="ws-btn" disabled={!!busy} onClick={() => setIncoming(undefined)}>
                取消上传
              </button>
              <button
                className="ws-primary"
                disabled={!!busy}
                onClick={() => send({ action: 'upload', text: incoming })}
              >
                <CloudUpload size={15} />
                确认上传 CSV
              </button>
            </div>
          </>
        ) : ready ? (
          <>
            <h3>核对本次页面操作</h3>
            <pre>
              {[
                ready.site || (view?.kind === 'web' ? view.url : address),
                steps49[ready.action],
                ready.index !== undefined && view?.kind === 'web'
                  ? view.labels[ready.index].label
                  : null,
                ready.index !== undefined && view?.kind === 'web'
                  ? view.labels[ready.index].href
                  : null,
                ready.query,
              ]
                .filter(Boolean)
                .join('\n')}
            </pre>
            <p className="ws-muted">
              此页允许执行同源脚本和后续同源 GET 请求。仅在确认站点和操作可信时继续。
            </p>
            <div className="ws-row">
              <button className="ws-btn" disabled={!!busy} onClick={() => ask(undefined)}>
                取消操作
              </button>
              <button className="ws-primary" disabled={!!busy} onClick={() => send(ready)}>
                确认操作一次
              </button>
            </div>
          </>
        ) : (
          result && (
            <>
              <h3>{result.name}</h3>
              {!web && <pre>{result.text}</pre>}
              <div className="ws-row">
                <button
                  className="ws-btn"
                  disabled={!!busy}
                  onClick={() => {
                    if (fresh()) {
                      save49(result.name, result.text)
                      log('下载已核对的文件')
                    }
                  }}
                >
                  <Download size={15} />
                  {web ? '下载 TXT' : '下载 CSV'}
                </button>
                <button className="ws-btn" disabled={!!busy} onClick={() => transfer(48)}>
                  转交模型决策
                </button>
                <button className="ws-primary" disabled={!!busy} onClick={() => transfer(50)}>
                  <FolderOpen size={15} />
                  转交工作区
                </button>
              </div>
              <small className="ws-muted">仅转交所示文件。不会复制会话，接收后需单独授权。</small>
            </>
          )
        )}
      </div>
      {!!history.length && (
        <div className="ws-row m49-log">
          <small className="m49-flex">{history.join('  /  ')}</small>
          <button
            className="ws-btn"
            disabled={!!busy}
            onClick={() => share(47, '执行链路', run.current)}
          >
            <ScanEye size={15} />
            查看执行链路
          </button>
        </div>
      )}
    </div>
  )
}
