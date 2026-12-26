import { useEffect, useRef, useState } from 'react'
import { ExternalLink, FolderOpen } from 'lucide-react'
import { dynamicRequest } from '../application/dynamicBrowser'
import { uid } from '../../../../shared/domain/office/journal'
import { trace } from '../../quality/application/trace'
import type { ModuleProps } from '../../platform/application/workspace'

function closeWindow(ticket: string) {
  return dynamicRequest(
    { action: 'window', op: 'close', confirmed: true, ticket },
    AbortSignal.timeout(6000),
  ).then((result) => result.closed === true, () => false)
}

export default function M49Window({
  c,
  share,
  canWrite,
}: Pick<ModuleProps, 'c' | 'share' | 'canWrite'>) {
  const [sites, setSites] = useState<string[]>()
  const [origin, choose] = useState('')
  const [active, show] = useState(false)
  const [csv, preview] = useState('')
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const ticket = useRef('')
  const run = useRef('')
  const current = useRef<AbortController | null>(null)
  const valid = useRef(canWrite)
  valid.current = canWrite
  useEffect(() => {
    function dispose() {
      current.current?.abort()
      current.current = null
      if (ticket.current) void closeWindow(ticket.current)
      ticket.current = ''
    }
    function leave() {
      // A page suspended in the back/forward cache keeps its React tree.
      dispose()
      preview('')
      show(false)
      wait(false)
      warn('')
    }
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      dispose()
    }
  }, [])
  function record(step: string, status: 'done' | 'failed' = 'done') {
    if (!run.current) return
    const now = Date.now()
    trace(c.id, { run: run.current, module: 49, start: now, end: now, status, step })
  }
  async function request(op: 'list' | 'open' | 'receive' | 'close') {
    if (current.current) return
    warn('')
    const ctl = (current.current = new AbortController())
    wait(true)
    try {
      if (op === 'close') {
        const closed = await closeWindow(ticket.current)
        if (ctl.signal.aborted) return
        ticket.current = ''
        preview('')
        show(false)
        if (!closed) throw Error('无法确认专用窗口已关闭，请本人核对。')
        record('结束专用窗口')
        return
      }
      if (valid.current?.() === false) throw Error('工作区已过期，请重新打开。')
      const args =
        op === 'open'
          ? { origin, confirmed: true }
          : op === 'receive'
            ? { ticket: ticket.current, confirmed: true }
            : {}
      if (op === 'open') run.current = uid()
      if (op === 'receive') preview('')
      const result = await dynamicRequest(
        { action: 'window', op, ...args },
        AbortSignal.any([ctl.signal, AbortSignal.timeout(40000)]),
      )
      if (ctl.signal.aborted || valid.current?.() === false) {
        if (result.ticket) void closeWindow(result.ticket)
        throw Error('授权已失效。')
      }
      if (op === 'list') {
        setSites(result.sites)
        choose(result.sites[0] ?? '')
      } else if (op === 'open') {
        ticket.current = result.ticket
        show(true)
        record('开启专用窗口')
      } else {
        preview(result.text)
        record('预览本人下载的表格')
      }
    } catch (e) {
      if (!ctl.signal.aborted) {
        warn(e instanceof Error ? e.message : '未完成操作。')
        if (op !== 'list') record('专用窗口操作未完成', 'failed')
      }
    } finally {
      if (current.current === ctl) current.current = null
      if (!ctl.signal.aborted) wait(false)
    }
  }
  return (
    <details className="ws-card m49-assisted">
      <summary>专用窗口 · 登录业务站点与接收 CSV</summary>
      <div className="ws-stack">
        <p>
          在独立 Chrome
          窗口中亲自登录、选择上传文件、提交或下载。操作会作用于真实站点。仅使用已获授权的站点和资料，勿上传私密文件。
        </p>
        <p className="ws-muted">
          仅支持同源站点。账号凭据留在临时浏览器，关闭后清除会话。只接收最近下载的 UTF-8 CSV，最多
          64 KiB 和 30,000 字。窗口最长保留 10 分钟。
        </p>
        {!active && (
          <div className="ws-row">
            <button className="ws-btn" disabled={busy} onClick={() => request('list')}>
              读取可信站点
            </button>
            {sites?.length === 0 && (
              <small>尚未配置。请在本机设置 CONSORS_WINDOW_ORIGINS 后重启服务。</small>
            )}
            {!!sites?.length && (
              <>
                <select
                  aria-label="可信业务站点"
                  value={origin}
                  onChange={(e) => choose(e.target.value)}
                  disabled={busy}
                >
                  {sites.map((site) => (
                    <option key={site}>{site}</option>
                  ))}
                </select>
                <button
                  className="ws-primary"
                  disabled={!origin || busy}
                  onClick={() => request('open')}
                >
                  确认访问并打开窗口 <ExternalLink size={15} />
                </button>
              </>
            )}
          </div>
        )}
        {active && (
          <div className="ws-row">
            <b>{origin}</b>
            <button className="ws-btn" disabled={busy} onClick={() => request('receive')}>
              读取最近下载的 CSV
            </button>
            <button className="ws-btn" disabled={busy} onClick={() => request('close')}>
              结束并清除会话
            </button>
          </div>
        )}
        {busy && <small role="status">正在连接本机浏览器…</small>}
        {error && (
          <p role="alert" className="m49-error">
            {error}
          </p>
        )}
        {csv && (
          <>
            <pre>{csv}</pre>
            <p>核对上方完整表格。转交后将结束浏览器会话，仅把预览文本带到当前公司的工作区。</p>
            <button
              className="ws-primary"
              disabled={busy}
              onClick={() => {
                if (valid.current?.() === false) return warn('工作区已过期，请重新打开。')
                record('转交已选表格')
                share(50, 'download.csv', csv, '核对所选表格并汇总数字。', undefined, run.current)
              }}
            >
              <FolderOpen size={16} />
              转交已核对的 CSV
            </button>
          </>
        )}
      </div>
    </details>
  )
}
