import { useRef, useState } from 'react'
import { workLabel, type WorkBoard, type WorkJob } from '../hooks/harnessClient'

const causes = { evidence: '补充证据', reply: '同事回信', approval: '已审批工具的结果' }
export const wakeElapsed = (ms: number) => ms < 1000 ? ms + ' 毫秒' : (ms / 1000).toFixed(1) + ' 秒'

export function WakeStats({ board }: { board: WorkBoard }) {
  const stats = board.wakeStats
  if (!stats) return null
  const hasWake = board.tasks.some((job) => job.lastWake)
  return (
    <section className="hr-capability hr-wake-stats" aria-label="事件唤醒概览">
      <b>唤醒队列</b>
      <span>等证据 {stats.waiting}</span>
      <span>已到待唤醒 {stats.queued}</span>
      <span>静默合计 {stats.quiet}</span>
      {!!stats.queued && <span>快照中最长积压 {wakeElapsed(stats.oldestMs)}</span>}
      {hasWake && <span>最近唤醒耗时 {wakeElapsed(stats.lastDelayMs)}</span>}
    </section>
  )
}

export function WakeControl({
  job,
  name,
  stamp,
  busy,
  send,
}: {
  job: WorkJob
  name: string
  stamp: (at: number) => string
  busy: boolean
  send: (data: Record<string, unknown>, next?: () => void) => void
}) {
  const [draft, edit] = useState('')
  const [approved, approve] = useState<number>()
  const [cancel, confirm] = useState<number>()
  const retry = useRef<{ revision: number; eventId: string } | undefined>(undefined)
  const { wake, lastWake } = job
  const previous = lastWake && (
    <p className="hr-meta">
      {name} 上次唤醒 · {causes[lastWake.kind]} · {stamp(lastWake.at)} · 耗时 {wakeElapsed(lastWake.delayMs)}
    </p>
  )
  if (!wake || !['listening', 'queued'].includes(job.phase)) return previous
  const { revision, version, kind, quiet, receivedAt } = wake
  const evidence = job.phase === 'listening' && kind === 'evidence' && receivedAt === undefined
  if (
    !version || !Object.hasOwn(causes, kind) || !Number.isSafeInteger(revision) || revision < 0 ||
    typeof quiet !== 'boolean' ||
    (!evidence && (job.phase !== 'queued' || !Number.isSafeInteger(receivedAt)))
  )
    return <p role="alert">无法核对唤醒状态，请刷新工作单。</p>
  const command = { op: 'wake', id: job.id, version, revision, approved: true }
  const text = draft.trim()
  const valid = !!text && draft.length <= 1200 && !draft.includes('\0')
  const allowed = valid && approved === revision && !busy
  function submit() {
    if (!allowed) return
    // A transport failure may hide a successful write. Retry the same
    // observation only while its draft and subscription revision still match.
    if (retry.current?.revision !== revision)
      retry.current = { revision, eventId: crypto.randomUUID() }
    send({ ...command, mode: 'evidence', eventId: retry.current.eventId, text }, () => {
      edit('')
      approve(undefined)
    })
  }
  return (
    <section
      className="hr-capability hr-wake ws-stack"
      aria-label={name + '的事件唤醒'}
      data-unsaved={evidence && !!draft}
    >
      <div className="hr-between">
        <b>{name} · {causes[kind]}</b>
        <span className={'hr-tag ' + job.phase} role="status">{workLabel(job)}</span>
      </div>
      <p>{wake.reason}</p>
      <p className="hr-meta">
        {receivedAt === undefined ? '开始等待 ' + stamp(wake.since) : '收到事件 ' + stamp(receivedAt)}
        {' · 到期 ' + stamp(wake.expires)}
      </p>
      {previous}
      {quiet && <p>静默只暂停本项唤醒，到期时间不变。恢复后员工才能继续。</p>}
      {evidence && (
        <>
          <label className="ws-field">
            补充证据 · {draft.length} / 1,200
            <textarea
              aria-label={'给' + name + '补充证据'}
              maxLength={1200}
              disabled={busy}
              value={draft}
              onChange={(e) => {
                edit(e.target.value)
                approve(undefined)
                retry.current = undefined
              }}
            />
          </label>
          {!!draft && !valid && <p role="alert">请填写有效证据，最多 1,200 字。</p>}
          <label>
            <input
              type="checkbox"
              checked={approved === revision}
              disabled={!valid || busy}
              onChange={(e) => approve(e.target.checked ? revision : undefined)}
            />
            已核对证据，允许发给{name}的模型处理本单。每次等待只能提交一次，后续决策沿用本单额度。
          </label>
          <div>
            <button type="button" className="ws-primary" disabled={!allowed} onClick={submit}>
              提交证据
            </button>
          </div>
        </>
      )}
      <div className="ws-row">
        <button
          type="button"
          className="ws-btn"
          disabled={busy}
          onClick={() => send({ ...command, mode: quiet ? 'resume' : 'quiet' })}
        >
          {quiet ? '恢复唤醒' : '静默唤醒'}
        </button>
        <button type="button" className="ws-btn" disabled={busy} onClick={() => confirm(revision)}>
          取消唤醒并停单
        </button>
      </div>
      {cancel === revision && (
        <div className="hr-warn ws-stack">
          <p>将停止整单和未完成的协作。已发出的请求可能产生费用，结果不明的操作仍需核对。</p>
          <div className="ws-row">
            <button type="button" className="ws-btn" disabled={busy} onClick={() => confirm(undefined)}>
              保留工作单
            </button>
            <button
              type="button"
              className="ws-btn"
              disabled={busy}
              onClick={() => send({ ...command, mode: 'cancel' }, () => confirm(undefined))}
            >
              确认取消并停单
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
