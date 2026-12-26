import { desktopClient, type AlertState, type DesktopClient, type UpdateAction, type UpdateStatus } from '../../../infrastructure/transport/desktop'
import { useEffect, useRef, useState } from 'react'
import { Bell, ChevronRight, Monitor, Server, ShieldCheck } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'

type Operation = 'status' | 'notifications' | 'update' | 'service' | 'hide'
type Desktop = { version: string; notifications: boolean; updates: boolean }
type Bridge = { postMessage: (op: Operation) => Promise<Desktop> }

function localBridge(): Bridge | undefined {
  if (window.location.protocol !== 'file:' || window.self !== window.top) return
  const host = window as Window & { webkit?: { messageHandlers?: { consors?: Bridge } } }
  const bridge = host.webkit?.messageHandlers?.consors
  return typeof bridge?.postMessage === 'function' ? bridge : undefined
}

function DesktopUpdates({ client }: { client: DesktopClient }) {
  const [status, setStatus] = useState<UpdateStatus>()
  const [busy, setBusy] = useState<UpdateAction>()
  const [error, warn] = useState('')
  const pending = useRef(false)
  const sequence = useRef(0)
  async function run(action: UpdateAction) {
    if (pending.current) return
    const turn = ++sequence.current
    const change = action !== 'status'
    if (change) {
      pending.current = true
      setBusy(action)
      warn('')
    }
    try {
      const value = await client.updates(action)
      if (sequence.current === turn) setStatus(value)
    } catch (cause) {
      if (sequence.current === turn) warn(cause instanceof Error ? cause.message : '暂时无法读取更新状态，请稍后重试。')
    } finally {
      if (change) {
        pending.current = false
        setBusy(undefined)
      }
    }
  }
  useEffect(() => {
    void run('status')
    return () => { sequence.current++ }
  }, [client])
  const phase = status?.phase
  const transfer = phase === 'checking' || phase === 'downloading'
  useEffect(() => {
    if (!status || phase === 'unavailable' || phase === 'installing') return
    const timer = window.setInterval(() => void run('status'), transfer ? 700 : 5000)
    return () => window.clearInterval(timer)
  }, [client, phase, transfer])
  const installing = phase === 'installing' || busy === 'install'
  const disabled = Boolean(busy) || installing
  const percent = status?.size ? Math.floor(100 * (status.received || 0) / status.size) : 0
  return (
    <section className="ws-card ws-stack">
      <h4><ShieldCheck size={17} aria-hidden="true" />版本更新{status?.build && ' · 构建 ' + status.build}</h4>
      {phase === 'unavailable' ? <>
        <p>此版本未启用在线更新，不会联网检查。</p>
        <p className="ws-muted">手动升级前，请在「我的公司」创建并核对备份，完全退出后再安装可信来源的新版。保留原应用与备份。</p>
      </> : status ? <>
        {status.result && <p>{status.result === 'installed' ? '已升级到当前版本。' : '上次升级未完成，仍在使用当前版本。'}</p>}
        <p role="status">{installing ? '正在确认安装并准备工作区备份…'
          : phase === 'ready' ? '已下载 v' + status.version + '（构建 ' + status.nextBuild + '）。请保存草稿并暂停定时计划。'
          : phase === 'current' ? '已是最新版本。'
          : phase === 'checking' ? '正在检查签名清单…'
          : phase === 'downloading' ? '正在下载 v' + status.version + ' · ' + percent + '%'
          : phase === 'error' ? '更新未完成，请检查网络或磁盘空间。校验失败的新版不会安装。'
          : '检查时会下载可用的新版，安装前会请你确认。'}</p>
        <label className="ws-row">
          <input type="checkbox" checked={status.automatic} disabled={disabled}
            onChange={e => void run(e.currentTarget.checked ? 'enable' : 'disable')} />
          启动及每 12 小时自动检查并下载
        </label>
        {status.checked && <p className="ws-muted">上次检查 {new Date(status.checked).toLocaleString()}</p>}
        <div className="ws-row">
          {phase === 'ready' && <button className="ws-btn" disabled={disabled}
            onClick={() => void run('install')}>备份并重启更新…</button>}
          <button className="ws-btn" disabled={disabled}
            onClick={() => void run(transfer ? 'cancel' : 'check')}>{transfer ? '取消' : '检查并下载'}</button>
        </div>
      </> : <button className="ws-btn" onClick={() => void run('status')}>{error ? '重试' : '读取更新状态…'}</button>}
      {error && <p className="ws-alert" role="alert">{error}</p>}
    </section>
  )
}

function DesktopPanel({ client, version }: { client: DesktopClient; version?: string }) {
  const windows = client.platform === 'windows'
  const tray = windows ? '系统托盘' : '菜单栏'
  const [alerts, setAlerts] = useState<AlertState>()
  const [error, warn] = useState('')
  const sequence = useRef(0)
  async function refresh(change = false) {
    const turn = ++sequence.current
    try {
      const value = await client.alerts(change)
      if (turn === sequence.current) {
        setAlerts(value)
        warn('')
      }
    } catch {
      if (turn === sequence.current) warn('无法读取通知权限。' + tray + '待办仍可使用。')
    }
  }
  useEffect(() => {
    const onStatus = (event: Event) => {
      if (event.type === 'focus' || (event as CustomEvent).detail === 'preferences') void refresh()
    }
    void refresh()
    window.addEventListener('consors-desktop', onStatus)
    window.addEventListener('focus', onStatus)
    return () => {
      sequence.current++
      window.removeEventListener('consors-desktop', onStatus)
      window.removeEventListener('focus', onStatus)
    }
  }, [client])
  const on = alerts === 'on'
  return (
    <div className="m62 ws-stack">
      <section className="ws-card ws-stack">
        <div className="m62-title">
          <Monitor size={22} aria-hidden="true" />
          <h3>Consors 桌面版</h3>
          <span className="ws-kicker">v{version}</span>
        </div>
        <p>{windows ? '关窗后，点击任务栏通知区域的楼宇图标返回办公室。右键查看待办、运行数量或完全退出。图标可能在隐藏图标中。'
          : '关窗后，从菜单栏的楼宇图标查看当前公司的待办和运行数量，或从程序坞返回办公室。'}</p>
        <p className="ws-muted">{windows ? '电脑' : 'Mac '}保持唤醒时，已接单的工作可能继续计费。草稿和审批需要你亲自处理。完全退出会停止本应用的服务。</p>
        <div className="ws-row">
          <button className="ws-btn" onClick={() => void client.hide().catch(() => warn('无法收起窗口。'))}>
            收起到{tray}
          </button>
        </div>
      </section>
      <div className="m62-grid">
        <section className="ws-card ws-stack">
          <h4><Bell size={17} aria-hidden="true" />系统通知</h4>
          <p role="status">{!alerts ? '正在核对权限…' : alerts === 'asking' ? '等待系统确认…'
            : alerts === 'denied' || alerts === 'error' ? '系统通知不可用。请在系统设置的通知中核对 Consors 权限。'
            : on ? '已开启。点击通知回到原单。' : alerts === 'unsupported' ? '当前系统暂不支持通知。' : '已关闭。' + tray + '和应用内仍保留待办。'}</p>
          {windows && <p className="ws-muted">提醒受 Windows 通知设置和「请勿打扰」限制。未收到提醒时，仍可从托盘查看待办。</p>}
          <p className="ws-muted">求助、审批和交稿等变化只发送通用提醒，隐藏公司、员工、文件名和正文。</p>
          <div className="ws-row">
            <button className="ws-btn" disabled={!alerts || alerts === 'asking' || alerts === 'unsupported'}
              onClick={() => void refresh(true)}>{on ? '关闭系统通知' : '开启系统通知…'}</button>
          </div>
        </section>
        <DesktopUpdates client={client} />
      </div>
      {error && <p className="ws-alert" role="alert">{error}</p>}
    </div>
  )
}

export default function M62Panel({ navigate }: ModuleProps) {
  const bridge = localBridge()
  const [state, setState] = useState<Desktop>()
  const [busy, setBusy] = useState<Operation>()
  const [error, warn] = useState('')
  const [message, tell] = useState('')
  const lock = useRef(false)
  const active = useRef(true)
  const version = document.querySelector<HTMLMetaElement>('meta[name=consors-version]')?.content
  const service = !!document.querySelector('meta[name=consors-duty]')
  const station = navigator.userAgent.includes('ConsorsService/') && service

  async function invoke(op: Operation) {
    if (!bridge || lock.current) return
    lock.current = true
    setBusy(op)
    warn('')
    tell('')
    try {
      const next = await bridge.postMessage(op)
      if (
        !next ||
        next.version !== version ||
        typeof next.notifications !== 'boolean' ||
        typeof next.updates !== 'boolean'
      )
        throw Error()
      if (!active.current) return
      setState(next)
      if (op === 'notifications') tell(next.notifications ? '已开启未读提醒。' : '已关闭未读提醒。')
    } catch {
      if (active.current)
        warn(
          op === 'notifications'
            ? '提醒操作未完成，请在 Mac 的系统设置中核对 Consors 通知权限。'
            : '无法确认客户端状态，请从可信来源重新打开客户端。',
        )
    } finally {
      lock.current = false
      if (active.current) setBusy(undefined)
    }
  }

  useEffect(() => {
    active.current = true
    function refresh() {
      void invoke('status')
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active.current = false
      window.removeEventListener('focus', refresh)
    }
  }, [])

  if (desktopClient) return <DesktopPanel client={desktopClient} version={version} />
  return (
    <div className="m62 ws-stack">
      <section className="ws-card ws-stack">
        <div className="m62-title">
          <Monitor size={22} aria-hidden="true" />
          <h3>
            {state
              ? 'Mac 离线工作台'
              : station
                ? 'Mac 本机服务窗口'
                : service
                  ? '浏览器 · 本机服务'
                  : 'Mac 桌面版'}
          </h3>
          {version && <span className="ws-kicker">v{version}</span>}
        </div>
        {state ? (
          <>
            <p>
              关闭窗口后，Consors 会留在 Mac 菜单栏。点击楼宇图标可重新打开工作台，按 ⌘Q 完全退出。
            </p>
            <div className="ws-row">
              <button className="ws-primary" disabled={!!busy} onClick={() => invoke('service')}>
                连接本机服务
              </button>
              <button className="ws-btn" disabled={!!busy} onClick={() => invoke('hide')}>
                收起到菜单栏
              </button>
            </div>
          </>
        ) : station ? (
          <p>
            这是隔离的临时会话。退出应用前请导出公司存档。通知与更新请在菜单栏的「显示离线工作台」中设置。
          </p>
        ) : (
          <>
            <p>
              在 Mac 上打开解压后的
              Consors.app，即可离线办公。窗口关闭后从菜单栏的楼宇图标返回。当前页面没有原生客户端权限。
            </p>
            <details>
              <summary>从运行包构建 Mac 客户端</summary>
              <div className="ws-stack m62-help">
                <p>
                  需要 macOS 13 或更高版本、Xcode 命令行工具和 Node.js 22.13
                  或更高版本。在解压目录运行以下命令。
                </p>
                <pre>node scripts/build-mac.mjs --out ./Consors.app</pre>
                <p>
                  构建后自动自检。默认使用本机临时签名，未经 Apple
                  公证。请确认来源，保留系统安全设置。
                </p>
              </div>
            </details>
          </>
        )}
        {error && (
          <div role="alert" className="ws-alert">
            {error}
          </div>
        )}
        {message && <p role="status">{message}</p>}
      </section>
      <div className="m62-grid">
        <section className="ws-card ws-stack">
          <h4>
            <Bell size={17} aria-hidden="true" />
            系统提醒
          </h4>
          <p>
            {state ? (state.notifications ? '已开启。' : '当前关闭。') : '从客户端离线工作台开启。'}
            未读数量增加时发送通用提醒，不展示任务名、正文或账号。应用退出后停止检查。
          </p>
          {state && (
            <div className="ws-row">
              <button className="ws-btn" disabled={!!busy} onClick={() => invoke('notifications')}>
                {state.notifications ? '关闭未读提醒' : '开启未读提醒'}
              </button>
            </div>
          )}
        </section>
        <section className="ws-card ws-stack">
          <h4>
            <ShieldCheck size={17} aria-hidden="true" />
            版本更新
          </h4>
          <p>
            {state?.updates
              ? '已配置签名更新源，运行时每天自动检查。下载和打开系统安装器前会分别询问。'
              : state
                ? '当前构建未配置更新源，不联网检查。换版前请导出存档，从可信来源取得新版本。'
                : '配置可信更新源的客户端会核验签名、包摘要及版本。默认本机构建不联网检查。'}
          </p>
          {state && (
            <div>
              <button
                className="ws-btn"
                disabled={!!busy || !state.updates}
                onClick={() => invoke('update')}
              >
                检查更新
              </button>
            </div>
          )}
        </section>
      </div>
      <section className="ws-card ws-stack">
        <h4>
          <Server size={17} aria-hidden="true" />
          连接工作台
        </h4>
        <p>
          {station
            ? '服务端任务由本机服务处理，关闭窗口不会停止独立的 Node 进程。'
            : '需要本机文件写入和组织调度时，先在完整运行包目录执行 make start。在客户端选择「连接本机服务」，确认连接的是自己的 127.0.0.1:4399 服务。'}
        </p>
        {!station && (
          <p className="ws-muted">
            客户端、浏览器和临时服务窗口的存档分开保存。切换入口前请先导出公司。客户端不会自动启动或关闭本机服务。
          </p>
        )}
        <div className="ws-row">
          <button className="ws-btn" onClick={() => navigate?.(58)}>
            前往桌面操作 <ChevronRight size={14} />
          </button>
          <button className="ws-btn" onClick={() => navigate?.(60)}>
            查看分布式调度 <ChevronRight size={14} />
          </button>
          <button className="ws-btn" onClick={() => navigate?.(42)}>
            前往消息中心 <ChevronRight size={14} />
          </button>
        </div>
      </section>
    </div>
  )
}
