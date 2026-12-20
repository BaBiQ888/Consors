import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CloudError, type CloudSession } from '../application/cloud'
import {
  deviceClient, sameWait, shouldAnnounce,
  type Candidate, type DeviceCard, type Draft, type Link,
} from '../application/deviceWork'

type Props = { account: CloudSession; company: string; canWrite?: () => boolean; disabled: boolean }
type Client = ReturnType<typeof deviceClient>

export default function DeviceWork({ account, company, canWrite, disabled }: Props) {
  const [links, setLinks] = useState<Link[]>()
  const [sources, setSources] = useState<Candidate[]>()
  const [selected, select] = useState('')
  const [current, show] = useState<{ handle: string; card: DeviceCard }>()
  const [draft, edit] = useState<Draft>()
  const [notify, toggle] = useState(false)
  const [notice, report] = useState('')
  const [error, warn] = useState('')
  const [stale, refreshNeeded] = useState(false)
  const [busy, working] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const locked = disabled || busy
  const source = sources?.find((item) => item.binding === selected)
  const card = current?.card
  const approval = card?.approval
  const destination = approval?.destination
  const conflict = draft && current && !sameWait(draft, current.handle, current.card)

  useLayoutEffect(() => () => pending.current?.abort(), [])
  async function run(work: (api: Client) => Promise<void>, writing = false) {
    if (disabled || pending.current) return
    const request = new AbortController()
    pending.current = request
    const timer = window.setTimeout(() => request.abort(), 15000)
    working(true)
    warn('')
    try {
      if (writing && canWrite && !canWrite()) throw Error('本地存档已变更，请先核对。')
      await work(deviceClient(company, account.session, request.signal))
    } catch (cause) {
      toggle(false)
      refreshNeeded(true)
      if (cause instanceof CloudError && [401, 403, 404].includes(cause.status)) {
        report('')
        show(undefined)
        setLinks(undefined)
        edit(undefined)
      }
      warn(request.signal.aborted ? '连接超时，请刷新核对，不会重发。' :
        cause instanceof Error ? cause.message : '连接异常，请手动刷新。')
    } finally {
      window.clearTimeout(timer)
      pending.current = null
      working(false)
    }
  }
  async function load(api: Client, handle: string, check = false) {
    const before = current?.handle === handle ? current.card : undefined
    const reply = await api.card(handle, check ? before?.revision : undefined)
    if ('unchanged' in reply) return
    if (before && shouldAnnounce(notify, before, reply))
      report('交接单已更新 · ' + reply.step)
    show({ handle, card: reply })
    refreshNeeded(false)
  }
  useEffect(() => {
    if (!notify || !current || locked || stale) return
    const timer = window.setInterval(() => {
      if (!document.hidden) void run((api) => load(api, current.handle, true))
    }, 15000)
    return () => window.clearInterval(timer)
  }, [notify, current, locked, stale])

  return (
    <section className="ws-card ws-stack" aria-label="跨设备工作台">
      <div className="ws-row">
        <h3 className="m22-grow">跨设备工作台</h3>
        <button className="ws-btn" disabled={locked} onClick={() => run(async (api) => {
          const { items } = await api.list()
          const active = new Set(items.map((item) => item.handle))
          if (links?.some((item) => !active.has(item.handle))) report('')
          if (current && !active.has(current.handle)) {
            show(undefined)
            edit(undefined)
            toggle(false)
            report('上一份交接已失效。')
          }
          setLinks(items)
        })}>查看账号交接单</button>
        <button className="ws-btn" disabled={locked} onClick={() => run(async (api) => {
          select('')
          setSources(await api.sources())
        })}>选择本机工单</button>
      </div>
      <p className="ws-muted">工作由当前服务继续执行。交接只开放所选原单的目标、进展、结果、补料与工具审批。重启服务或 12 小时后自动失效。</p>
      {sources && (sources.length ? <>
        <label>本机最近 32 单
          <select value={selected} disabled={locked} onChange={(e) => select(e.target.value)}>
            <option value="">选择工单</option>
            {sources.map((s) => <option key={s.binding} value={s.binding}>{s.owner} · {s.goal} · {s.id}</option>)}
          </select>
        </label>
        {source && <button className="ws-primary" disabled={locked} onClick={() => run(async (api) => {
          await api.share(source)
          select('')
          setLinks((await api.list()).items)
          report('已授权，另一台设备可登录同一账号查看交接单。')
        }, true)}>确认授权给 {account.username} 的所有登录设备</button>}
      </> : <p>当前本机公司没有可交接的原单。</p>)}
      {links?.length === 0 && <p>账号下没有有效交接。</p>}
      {links?.map(({ handle, expires, id }) => <div className="ws-row" key={handle}>
        <span className="m22-grow">{id} · {new Date(expires).toLocaleString()} 到期</span>
        <button className="ws-btn" disabled={locked || (!!draft && draft.handle !== handle)}
          onClick={() => run((api) => load(api, handle))}>查看进度</button>
        <button className="ws-btn" disabled={locked} onClick={() => run(async (api) => {
          await api.revoke(handle)
          if (current?.handle === handle) {
            show(undefined)
            edit(undefined)
            toggle(false)
          }
          setLinks((await api.list()).items)
          report('已撤销交接，原单继续执行。')
        }, true)}>撤销交接</button>
      </div>)}
      {current && card && <>
        <div className="ws-row">
          <strong>{card.label} · {card.owner} · {card.step} · {card.progress}</strong>
          <button className="ws-btn" disabled={locked} onClick={() => run((api) => load(api, current.handle))}>
            刷新原单
          </button>
        </div>
        <p>{card.goal}</p>
        <p>{card.reason} {card.next}</p>
        {card.result && <p>{card.result}</p>}
        <label><input type="checkbox" checked={notify} disabled={locked || stale}
          onChange={(e) => toggle(e.target.checked)} /> 页面可见时每 15 秒检查更新并在此提醒</label>
        {approval && <div className="ws-stack">
          <b>核对单次工具调用 · {approval.owner} · {approval.name}</b>
          <p>{destination ? [destination.label, destination.origin, destination.tool].join(' · ') : approval.error}</p>
          <pre>{JSON.stringify(approval.args, null, 2)}</pre>
          <div className="ws-row">{[false, true].map((allow) =>
            <button className="ws-btn" key={String(allow)} disabled={locked || stale || (allow && !destination)}
              onClick={() => run(async (api) => {
                await api.confirm(current.handle, card.revision, approval.id, allow)
                await load(api, current.handle)
              }, true)}>{allow ? '批准本次调用' : '拒绝本次调用'}</button>)}</div>
        </div>}
        {card.wait && <p>等待补料 · {card.wait.reason} · {new Date(card.wait.expires).toLocaleString()} 前</p>}
        {(card.wait || draft) && <>
          {conflict && <p role="alert">原单已变化。旧草稿对应「{draft.reason}」，请比较后决定是否沿用。</p>}
          <label>补充证据（草稿只保留在当前页面）
            <textarea maxLength={1200} value={draft?.text ?? ''} disabled={busy || !!conflict}
              onChange={(e) => edit(e.target.value ? { handle: current.handle, text: e.target.value,
                revision: card.revision, reason: card.wait?.reason ?? '' } : undefined)} />
          </label>
          {draft && <div className="ws-row">
            <button className="ws-btn" disabled={locked} onClick={() => edit(undefined)}>放弃草稿</button>
            {conflict && card.wait && <button className="ws-btn" disabled={locked || stale}
              onClick={() => edit({ ...draft, revision: card.revision, reason: card.wait?.reason ?? '' })}>沿用到当前等待项</button>}
            <button className="ws-primary" disabled={locked || stale || !!conflict || !draft.text.trim()}
              onClick={() => run(async (api) => {
                await api.evidence(draft)
                edit(undefined)
                await load(api, current.handle)
              }, true)}>确认发送补料</button>
          </div>}
        </>}
      </>}
      {busy && <p role="status">正在核对交接状态…</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
