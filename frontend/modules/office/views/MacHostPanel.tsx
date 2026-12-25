import { desktopClient } from '../../../infrastructure/transport/desktop'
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

  if (desktopClient) return (
    <section className="m62 ws-card ws-stack">
      <h3>Consors 桌面版 · v{version}</h3>
      <p>本机服务已随应用启动。关闭窗口后，已接单的后台工作仍可继续。点程序坞图标可返回，完全退出会停止服务。</p>
      <button className="ws-btn" onClick={() => void desktopClient?.hide().catch(() => warn('无法收起窗口。'))}>
        收起窗口
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  )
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
