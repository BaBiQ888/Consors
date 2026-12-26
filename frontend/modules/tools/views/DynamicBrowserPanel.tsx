import M49Window from './DynamicBrowserWindow'
import { useLayoutEffect, useRef, useState } from 'react'
import { Globe, Download, RefreshCw, FolderOpen, Monitor, ScanEye } from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace, type TraceEvent } from '../../quality/application/trace'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  inspectBrowserResult,
  dynamicRequest,
  saveBrowserFile,
  browserSteps,
  type DynamicBrowserCommand,
  type BrowserPublicView,
} from '../application/dynamicBrowser'

type Job = { controller: AbortController; id: string; start: number; step: string }
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : '请核对当前操作。')
const release = (session?: string) => {
  if (session) void dynamicRequest({ action: 'close', confirmed: true, session }).catch(() => {})
}

export default function M49Panel(props: ModuleProps) {
  return <Workspace key={props.c.id} {...props} />
}
function Workspace({ c, duty, seed, share, canWrite }: ModuleProps) {
  const [origins, setOrigins] = useState<string[]>()
  const [address, setAddress] = useState('')
  const [view, setView] = useState<BrowserPublicView>()
  const [keyword, setKeyword] = useState('')
  const [ready, ask] = useState<DynamicBrowserCommand>()
  const [busy, setBusy] = useState('')
  const [notice, note] = useState('')
  const [error, warn] = useState('')
  const [history, list] = useState<string[]>([])
  const job = useRef<Job | undefined>(undefined)
  const session = useRef<string | undefined>(undefined)
  const run = useRef('')
  const output = useRef<HTMLDivElement>(null)
  const result = view?.text.trim()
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
    if (result || ready) output.current?.scrollIntoView?.({ block: 'nearest' })
  }, [view, ready])
  function fresh() {
    if (!canWrite || canWrite()) return true
    warn('公司状态已更改，请先刷新工作台。')
    return false
  }
  function reset() {
    setView(undefined)
    ask(undefined)
    setBusy('')
    warn('')
    note('')
    setKeyword('')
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
  async function send(cmd: DynamicBrowserCommand) {
    if (job.current || (cmd.action !== 'close' && !fresh())) return
    const { action } = cmd
    if (action === 'open') {
      run.current = ''
      list([])
    }
    const task = start(browserSteps[action])
    const stillHere = () => task === job.current && !task.controller.signal.aborted
    let abandoned: string | undefined
    try {
      if (action === 'status') {
        const check = await dynamicRequest(cmd, task.controller.signal)
        if (!stillHere()) return
        if (!check.ready || !Array.isArray(check.origins))
          throw Error(check.reason || '未找到引擎。')
        setOrigins(check.origins)
        setAddress(check.origins[0] ? check.origins[0] + '/' : '')
        note('已找到 Playwright 和浏览器，访问前请核对目标站点。')
      } else if (action === 'close') {
        if (session.current) {
          const res = await dynamicRequest(
            { ...cmd, session: session.current, confirmed: true },
            task.controller.signal,
          )
          if (!stillHere()) return
          if (!res.closed) throw Error('浏览器未确认关闭。')
          session.current = undefined
        }
        discard()
        reset()
        note('会话已清除。')
      } else {
        const res = await dynamicRequest(
          { ...cmd, confirmed: true, session: session.current },
          task.controller.signal,
        )
        abandoned = res.session
        if (!stillHere()) {
          release(abandoned)
          return
        }
        const next = inspectBrowserResult(res, address)
        if (next.kind !== 'web') throw Error('页面类型与请求不匹配。')
        if (!fresh()) throw Error('公司状态已更改，本次结果已丢弃。')
        session.current = abandoned
        abandoned = undefined
        setView(next)
      }
      finish(task, 'done')
    } catch (e) {
      if (!stillHere()) return
      release(abandoned)
      discard()
      reset()
      if (action === 'status') {
        setOrigins(undefined)
      }
      warn(errorMessage(e))
      finish(task, 'failed')
    }
  }
  function transfer(dest: number) {
    if (!result || job.current || !fresh()) return
    log(dest === 50 ? '转交工作区' : '转交自主派工')
    share(dest, result.name, result.text, result.goal, undefined, run.current)
  }
  function stop() {
    halt()
    reset()
    note('已停止等待并丢弃本次结果。已发出的访问无法撤回。')
  }
  return (
    <div className="m49 ws-stack">
      <section className="ws-card ws-stack m49-hero">
        <div className="ws-row">
          <Monitor size={19} />
          <h3>动态页面采集</h3>
          {view ? (
            <button className="ws-btn" disabled={!!busy} onClick={() => send({ action: 'close' })}>
              清除会话
            </button>
          ) : null}
        </div>
        {!duty ? (
          <p className="ws-muted">请启动本机服务以采集动态网页。</p>
        ) : (
          !view &&
          !origins && (
            <button
              className="ws-btn"
              disabled={!duty || !!busy}
              onClick={() => send({ action: 'status' })}
            >
              检查 Playwright
            </button>
          )
        )}
        <p className="ws-muted">
          在独立浏览器运行允许站点的脚本，站点会收到请求和搜索词。只读取公开资料，不填入隐私或账号。站内文字不代表操作指令。
        </p>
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
      <div className="ws-card ws-stack m49-site" hidden={!view && !origins}>
        {view && (
          <div className="ws-row m49-bar">
            <Globe size={16} />
            <code>{view.url}</code>
            <button className="ws-btn" disabled={!!busy} onClick={() => ask({ action: 'read' })}>
              <RefreshCw size={14} />
              重新采集
            </button>
          </div>
        )}
        {origins &&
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
        {view && (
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
      <div ref={output} className="ws-card ws-stack m49-deliver" hidden={!ready && !result}>
        {ready ? (
          <>
            <h3>核对本次页面操作</h3>
            <pre>
              {[
                ready.site || (view ? view.url : address),
                browserSteps[ready.action],
                ready.index !== undefined && view ? view.labels[ready.index].label : null,
                ready.index !== undefined && view ? view.labels[ready.index].href : null,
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
              <div className="ws-row">
                <button
                  className="ws-btn"
                  disabled={!!busy}
                  onClick={() => {
                    if (fresh()) {
                      saveBrowserFile(result.name, result.text)
                      log('下载已核对的文件')
                    }
                  }}
                >
                  <Download size={15} />
                  下载 TXT
                </button>
                <button className="ws-btn" disabled={!!busy} onClick={() => transfer(71)}>
                  转交自主派工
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
