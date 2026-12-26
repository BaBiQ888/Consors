import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import type { WorkOrigin } from '../../../../shared/contracts/handoff'
import { goalProjectId, validWorkOrigin } from '../../../../shared/contracts/work-status'
import { invalidateWork, listenForWork } from '../hooks/useWorkStatus'
import { EntryConsent } from './EntryConsent'
import { EntryActions } from './EntryActions'
import { EntryFeedback } from './EntryFeedback'
import { DeliveryBody } from './DeliveryReader'
import { phaseLabels, workLabel } from '../hooks/harnessClient'
import { wakeElapsed } from './WakeControl'
import {
  EntryContext,
  entryDigest,
  entryWakeKinds,
  readEntry,
  supportsEntries,
  updateEntry,
  verifyAccepted,
  type EntryItem,
  type EntryPage,
  type EntryResult,
} from '../hooks/entryClient'

export type { EntryResult }
type Props = {
  c: Company
  origin: WorkOrigin
  owner: string
  goal: string
  material?: string
  members?: string[]
  versionKey: string
  blocked?: string
  readOnly?: boolean
  office?: {
    partner?: string
    submitted: () => void
    otherWork?: (inline: ReadonlyMap<string, number>) => ReactNode
  }
  onApply?: (item: EntryResult, title?: string) => void
  archiveControl?: (item: EntryResult, disabled: boolean, save: (name: string) => void) => ReactNode
  applied?: (item: EntryResult) => boolean
  applyLabel?: string
  applyBlocked?: string
}

export function EntryWork(props: Props) {
  const [expanded, expand] = useState(false)
  const { origin, c } = props
  if (!supportsEntries() || !validWorkOrigin(origin)) return null
  const scope = JSON.stringify([c.id, origin.kind, origin.id, origin.topic])
  if (props.office)
    return (
      <section className="entry-work office-orders" data-entry-kind={origin.kind}>
        <EntryBody key={scope} {...props} scope={scope} />
      </section>
    )
  return (
    <details
      className="entry-work"
      data-entry-kind={origin.kind}
      onToggle={(e) => {
        if (e.target === e.currentTarget) expand(e.currentTarget.open)
      }}
    >
      <summary>
        自主执行与验收 · {!props.readOnly ? '由员工按进度选择下一步' :
          origin.kind === 'schedule' ? '跟进计划工作' : '跟进已派工作'}
      </summary>
      {expanded && <EntryBody key={scope} {...props} scope={scope} />}
    </details>
  )
}

function useSourceVersion(props: Props & { scope: string }) {
  const { scope, versionKey, origin, readOnly } = props
  const [digest, set] = useState<{ key: string; value: string }>()
  const fixed = readOnly && origin.kind === 'schedule' ? origin.version : undefined
  useEffect(() => {
    if (fixed) return
    let live = true
    void entryDigest(JSON.stringify([scope, versionKey])).then(
      (value) => {
        if (live) set({ key: versionKey, value })
      },
      () => {
        if (live) set({ key: versionKey, value: '' })
      },
    )
    return () => {
      live = false
    }
  }, [fixed, scope, versionKey])
  return fixed ?? (digest?.key === versionKey ? digest.value : undefined)
}

// One request at a time, only for the open source. A change of company or
// source remounts this view. A change of draft invalidates only its approval.
function useEntryList(company: string, { kind, id, topic }: WorkOrigin) {
  const [page, set] = useState<EntryPage>()
  const [issue, report] = useState('')
  const [reload, change] = useState(0)
  useEffect(() => listenForWork(company, () => change((n) => n + 1), true), [company])
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let previous: EntryPage | undefined
    let remaining = 60
    async function refresh() {
      try {
        const result = await readEntry(
          company,
          { kind, id, ...(topic === undefined ? {} : { topic }) },
          { signal: controller.signal, ifRevision: previous?.revision },
        )
        if (controller.signal.aborted) return
        report('')
        if (!result.unchanged) {
          if (previous || reload) invalidateWork(company)
          previous = result
          set(result)
        }
        if (previous?.items.some((row) => row.open || row.attention)) {
          if (--remaining) timer = setTimeout(refresh, 3000)
          else report('自动刷新已暂停，可手动刷新进度。')
        }
      } catch {
        if (!controller.signal.aborted) report('无法读取最新进度，请刷新后再操作。')
      }
    }
    void refresh()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [company, kind, id, topic, reload])
  return { page, issue, refresh: () => change((n) => n + 1) }
}

function EntryBody(props: Props & { scope: string }) {
  const { c, owner, origin, goal, material, members, blocked, readOnly } = props
  const { canWrite, openWork } = useContext(EntryContext)
  const version = useSourceVersion(props)
  const { page, issue, refresh } = useEntryList(c.id, origin)
  const [notice, notify] = useState('')
  const [busy, working] = useState(false)
  const [confirmed, confirm] = useState('')
  const flight = useRef<AbortController | null>(null)
  const latest = useRef({ props, version, canWrite })
  useLayoutEffect(() => {
    latest.current = { props, version, canWrite }
  })
  useLayoutEffect(() => () => flight.current?.abort(), [])
  async function act(item: EntryItem, action: 'accept' | 'apply' | 'stop', name?: string) {
    if (flight.current || issue) return
    const check = () => {
      if (latest.current.canWrite && !latest.current.canWrite())
        throw Error('本页存档已过期，请核对当前公司。')
    }
    const controller = new AbortController()
    flight.current = controller
    working(true)
    notify('')
    confirm('')
    try {
      check()
      if (action === 'apply') {
        const fresh = await verifyAccepted(c.id, item, controller.signal)
        controller.signal.throwIfAborted()
        check()
        const { props: now, version: revision } = latest.current
        if (
          !now.onApply ||
          !revision ||
          revision !== fresh.origin.version ||
          now.applyBlocked ||
          now.applied?.(fresh)
        )
          throw Error('来源已变化或已采用这份稿件，请核对原记录。')
        now.onApply(fresh, name)
        notify('已采用验收稿。')
      } else {
        await updateEntry(c.id, item, action, controller.signal)
        controller.signal.throwIfAborted()
        notify(
          action === 'accept' ? '已验收，原记录保持不变。' : '已提交停止请求，请核对最新进度。',
        )
      }
    } catch (error) {
      if (!controller.signal.aborted)
        notify(
          error instanceof Error && error.name === 'Error'
            ? error.message.slice(0, 240)
            : '操作结果待核对，请刷新进度。',
        )
    } finally {
      if (!controller.signal.aborted) {
        flight.current = null
        working(false)
        refresh()
      }
    }
  }
  const otherWork = props.office?.otherWork
  const inline = new Map(!issue && page ? page.items.map(item =>
    [item.id, Math.max(item.updated, item.review?.at ?? 0)] as const) : [])
  return (
    <div className="entry-body">
      {!readOnly && (
        <EntryConsent
          c={c}
          owner={owner}
          origin={version ? { ...origin, version } : origin}
          goal={goal}
          material={material}
          members={members}
          officePartner={props.office?.partner}
          fixedGoal={!!props.office}
          blocked={
            blocked || (origin.kind === 'team' && goalProjectId(origin.id) && page?.projectBudget !== origin.id
              ? page ? '本机服务未支持目标项目预算，请更新后端后刷新。' : '正在核对项目预算支持…'
              : undefined) || (version === '' ? '无法核对来源版本，请在安全的本机页面打开。' : undefined)
          }
          canWrite={canWrite}
          onSubmitted={(_id, reconciled) => {
            notify('已接单，可在下方查看进度。')
            if (!reconciled) props.office?.submitted()
            refresh()
          }}
        />
      )}
      {!otherWork && (!props.office || origin.kind !== 'private' || issue || !!page?.items.length) && <div className="entry-tools">
        <strong>{props.office ? '工作进度' : '本入口的工作'}</strong>
        <button type="button" className="link" disabled={busy} onClick={refresh}>
          刷新进度
        </button>
      </div>}
      <div role="status">{issue || notice}</div>
      {!page && !issue && <small>正在读取进度…</small>}
      {(!props.office || origin.kind !== 'private') && page?.items.length === 0 && <small>暂无本入口的自主工作。</small>}
      {page?.items.map((item, i) => {
        const { id, phase, review, deliveryVersion, usage, attention, wake, lastWake } = item
        const staff = c.staff.find((s) => s.id === item.owner)
        // While a child waits, the root is still awaiting collaboration.
        const rootWake =
          wake?.owner === item.owner && ['listening', 'queued'].includes(phase) ? wake : undefined
        const applied = !!props.applied?.(item)
        const disabled = busy || !!issue
        const mark = JSON.stringify([id, deliveryVersion ?? phase])
        const valid = !!version && version === item.origin.version
        const allowStop =
          item.origin.version &&
          !['help', 'done', 'stopped', 'uncertain'].includes(phase) &&
          attention?.phase !== 'uncertain'
        return (
          <article key={id} data-entry-order={id}>
            <details open={i === 0}>
              <summary>
                <strong>
                  {staff?.name || item.owner} ·{' '}
                  {otherWork && deliveryVersion && !review ? '已交稿，待验收'
                    : workLabel({ phase, review, continuedBy: item.continuedBy, wake: rootWake })}
                </strong>
                <span>{item.goal}</span>
              </summary>
              {usage.unknown > 0 && <small>{usage.unknown} 笔用量待核对</small>}
              <details>
                <summary>用量与单号</summary>
                <small>单号 {id} · 输入 {usage.input} / 输出 {usage.output} Token</small>
              </details>
              {item.dissent && (
                <p>
                  协作异议
                  {item.dissent.pending > 0 && ' · 未取舍 ' + item.dissent.pending}
                  {item.dissent.adopt > 0 && ' · 已采纳 ' + item.dissent.adopt}
                  {item.dissent.overrule > 0 && ' · 保留原判断 ' + item.dissent.overrule}
                  {item.dissent.reassign > 0 && ' · 待改派 ' + item.dissent.reassign}
                  {' · 在员工后台查看依据'}
                </p>
              )}
              {item.invitations && (
                <p aria-label="当前邀请进度">
                  协作邀请 · 待回应 {item.invitations.waiting} · 已接手 {item.invitations.accepted} ·
                  已完成 {item.invitations.done}
                  {item.invitations.decline > 0 && ' · 已拒绝 ' + item.invitations.decline}
                  {item.invitations.counter > 0 && ' · 另有建议 ' + item.invitations.counter}
                  {item.invitations.expired > 0 && ' · 已超时 ' + item.invitations.expired}
                  {item.invitations.blocked > 0 && ' · 受阻或停止 ' + item.invitations.blocked}
                </p>
              )}
              {attention && (
                <p>
                  {c.staff.find((p) => p.id === attention.owner)?.name || attention.owner} ·{' '}
                  {phaseLabels[attention.phase]}
                </p>
              )}
              {wake && (
                <p aria-label="待唤醒工作">
                  {wake.pending > 1 && '共 ' + wake.pending + ' 项待唤醒，最早到期的是 '}
                  {c.staff.find((p) => p.id === wake.owner)?.name || wake.owner} ·{' '}
                  {(wake.received ? '已收到' : '等待') + entryWakeKinds[wake.kind]}
                  {wake.quiet ? ' · 已静默' : wake.received ? ' · 等待唤醒' : ''}
                  {' · 到期时间 ' + new Date(wake.expires).toLocaleString('zh-CN')}
                </p>
              )}
              {lastWake && (
                <small>
                  最近唤醒 · {c.staff.find((p) => p.id === lastWake.owner)?.name || lastWake.owner} ·{' '}
                  {entryWakeKinds[lastWake.kind]} · {new Date(lastWake.at).toLocaleString('zh-CN')} ·
                  等待 {wakeElapsed(lastWake.delayMs)}
                </small>
              )}
              <p>{item.next}</p>
              {valid && !disabled && !blocked && (!members || members.includes(item.owner)) && (
                <EntryFeedback c={c} item={item} refresh={refresh} notify={notify} />
              )}
              {valid && !disabled && !blocked && (!members || members.includes(item.owner)) && (
                <EntryActions key={JSON.stringify([id, attention, item.updated, deliveryVersion])}
                  {...{ c, item, members, refresh, notify }} />
              )}
              {item.result && (props.office && origin.kind === 'team' && deliveryVersion
                ? <DeliveryBody body={item.result} inline />
                : <div className="entry-result">{item.result}</div>)}
              {item.truncated && phase === 'done' && <small>请到员工后台核对完整交稿。</small>}
              {!item.origin.version && <small>原转派单，请在员工后台处理。</small>}
              {deliveryVersion && !review && (
                <label>
                  <input
                    type="checkbox"
                    aria-label="确认验收本单"
                    disabled={disabled}
                    checked={confirmed === mark}
                    onChange={(e) => confirm(e.target.checked ? mark : '')}
                  />
                  我已核对这份交稿，确认验收
                </label>
              )}
              {allowStop && (
                <label>
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={confirmed === mark}
                    onChange={(e) => confirm(e.target.checked ? mark : '')}
                  />
                  确认停止本单及分项
                </label>
              )}
              <div className="entry-tools">
                {deliveryVersion && !review && (
                  <button
                    type="button"
                    className="ws-btn"
                    disabled={disabled || confirmed !== mark}
                    onClick={() => void act(item, 'accept')}
                  >
                    验收交稿
                  </button>
                )}
                {allowStop && (
                  <button
                    type="button"
                    className="ws-btn"
                    disabled={disabled || confirmed !== mark}
                    onClick={() => void act(item, 'stop')}
                  >
                    停止本单
                  </button>
                )}
                {deliveryVersion &&
                  review?.decision === 'accepted' &&
                  props.onApply &&
                  (!applied && (!valid || props.applyBlocked) ? (
                    <small>
                      {props.applyBlocked || '来源版本已变化，保留交稿，无法直接采用。'}
                    </small>
                  ) : props.archiveControl ? (
                    props.archiveControl(item, disabled, (name) => void act(item, 'apply', name))
                  ) : applied ? (
                    <small>已采用</small>
                  ) : (
                    <button
                      type="button"
                      className="ws-btn"
                      disabled={disabled}
                      onClick={() => void act(item, 'apply')}
                    >
                      {props.applyLabel || '采用验收稿'}
                    </button>
                  ))}
                {openWork && (
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => openWork(id)}
                  >
                    查看工作单
                  </button>
                )}
              </div>
            </details>
          </article>
        )
      })}
      {page?.more && <small>显示最近 8 单，历史工作请到员工后台查看。</small>}
      {otherWork?.(inline)}
    </div>
  )
}
