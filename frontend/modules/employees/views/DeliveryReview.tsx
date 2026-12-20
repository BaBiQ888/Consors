import { useState } from 'react'
import { delivered } from '../../../../shared/contracts/work-order'
import { deliveryIssue, type Job68, type ReworkDraft } from '../hooks/harnessClient'

type ReviewProps = {
  root: Job68
  tasks: Job68[]
  busy: boolean
  available: boolean
  edited: boolean
  prepared: boolean
  pick: (id: string) => void
  start: (draft: ReworkDraft) => void
  accept: (command: Record<string, unknown>) => void
}

function Decisions({
  root, busy, available, edited, prepared, start, accept,
}: ReviewProps) {
  const [ask, confirm] = useState<'accept' | 'replace'>()
  const { id, deliveryVersion } = root
  if (!deliveryVersion) return null
  const rework = () => start({ reworkOf: id, deliveryVersion, feedback: '' })
  if (ask === 'accept')
    return (
      <div className="hr-warn ws-stack" role="alert">
        <p>确认验收这份交稿？验收后无法再退回本单。此操作不会调用模型。</p>
        {prepared && <p>当前返工草稿将无法提交。</p>}
        <div className="ws-row">
          <button className="ws-btn" disabled={busy} onClick={() => confirm(undefined)}>
            暂不验收
          </button>
          <button
            className="ws-primary"
            disabled={busy}
            onClick={() => {
              confirm(undefined)
              accept({ op: 'acceptDelivery', id, deliveryVersion, approved: true })
            }}
          >
            确认验收
          </button>
        </div>
      </div>
    )
  if (ask === 'replace' && available && root.engine === 'model')
    return (
      <div className="hr-warn ws-stack" role="alert">
        <p>返工会替换当前未提交的派工草稿，并清空已选授权。</p>
        <div className="ws-row">
          <button className="ws-btn" disabled={busy} onClick={() => confirm(undefined)}>
            保留当前草稿
          </button>
          <button className="ws-btn" disabled={busy} onClick={rework}>
            替换草稿并返工
          </button>
        </div>
      </div>
    )
  return (
    <div className="ws-row">
      <span className="hr-meta">待验收</span>
      <button className="ws-primary" disabled={busy} onClick={() => confirm('accept')}>
        验收交稿
      </button>
      {root.engine === 'model' && (available ? (
        <button
          className="ws-btn"
          disabled={busy}
          onClick={() => (edited && !prepared ? confirm('replace') : rework())}
        >
          {prepared ? '返回返工草稿' : '退回返工'}
        </button>
      ) : (
        <span>原负责人已离岗，无法返工。</span>
      ))}
    </div>
  )
}

export function DeliveryReview(props: ReviewProps) {
  const { root, tasks, busy, pick } = props
  const { reworkOf, review } = root
  const ready = delivered(root)
  if (!reworkOf && !ready) return null
  const issue = ready && !review ? deliveryIssue(root, tasks) : ''
  function link(id: string, previous: boolean) {
    const found = tasks.some((job) =>
      job.id === id && !job.parent &&
      (previous ? job.review?.successor === root.id : job.reworkOf === root.id),
    )
    const name = previous ? '原交稿单' : '返工单'
    return found ? (
      <button className="ws-btn" disabled={busy} onClick={() => pick(id)}>
        查看{name}
      </button>
    ) : (
      <span className="hr-meta">{name}已清除或当前不可见</span>
    )
  }
  return (
    <div className="ws-stack">
      {reworkOf && (
        <div className="hr-capability ws-stack">
          <b>返工反馈</b>
          <pre>{root.feedback}</pre>
          <div className="ws-row">
            {link(reworkOf, true)}
            {root.engine === 'model' && (
              <span className="hr-meta">
                {root.includeDraft
                  ? '已授权负责人按需查阅旧稿，实际调用见工作记录中的 read_previous_draft。'
                  : '未授权查阅旧稿。'}
              </span>
            )}
          </div>
        </div>
      )}
      {review ? (
        <div className="ws-row">
          <span className="hr-meta">
            {review.decision === 'accepted' ? '已验收' : '已退回返工'} ·{' '}
            {new Date(review.at).toLocaleString('zh-CN')}
          </span>
          {review.successor && link(review.successor, false)}
        </div>
      ) : ready && (issue
        ? <p role="status">{issue}</p>
        : <Decisions key={root.deliveryVersion} {...props} />
      )}
    </div>
  )
}

export function ReworkNotice({
  draft, previous, issue, busy, empty, update, copy, cancel,
}: {
  draft: ReworkDraft
  previous?: Job68
  issue: string
  busy: boolean
  empty: boolean
  update: (draft: ReworkDraft) => void
  copy: (source: string) => void
  cancel: () => void
}) {
  const paid = previous?.engine === 'model'
  return (
    <div className="hr-capability ws-stack">
      <b>退回返工 · 待重新授权</b>
      <p>原交稿单 · <code>{draft.reworkOf}</code></p>
      {issue ? (
        <div role="status">
          <p>{issue}</p>
          <p>取消只清空草稿，不会撤销已接单的工作。</p>
          {draft.feedback && <pre>{draft.feedback}</pre>}
        </div>
      ) : (
        <>
          <details>
            <summary>核对原交稿</summary>
            <pre>{previous?.result}</pre>
          </details>
          <p>沿用负责人、目标和执行方式。提交后原单标记为已退回，新单单独授权和计费。</p>
          <p>
            {paid
              ? '反馈会发给负责人模型，资料可留空。请重新核对参与人、资料、工具与费用范围。'
              : '本地规则仅支持使用更正后的资料重新处理。'}
          </p>
          <label className="ws-field">
            返工反馈 · {draft.feedback.length} / 800 字
            <textarea
              aria-label="返工反馈"
              placeholder="写明需要修正的内容和验收要求"
              required
              maxLength={800}
              disabled={busy}
              value={draft.feedback}
              onChange={(e) => update({ ...draft, feedback: e.target.value })}
            />
          </label>
          {paid && (
            <label>
              <input
                type="checkbox"
                aria-label="允许负责人按需查阅旧稿"
                disabled={busy}
                checked={!!draft.includeDraft}
                onChange={(e) => {
                  const { includeDraft, ...rest } = draft
                  update(e.target.checked ? { ...rest, includeDraft: true } : rest)
                }}
              />
              允许负责人按需查阅旧稿。旧稿副本随返工单保存，清除原单不会删除副本。
              负责人每单可调用一次 read_previous_draft，旧稿可能发给本人模型，最多 30,000 字，
              长稿可能截断。
            </label>
          )}
        </>
      )}
      <div className="ws-row">
        {!issue && previous?.source && (
          <button className="ws-btn" disabled={busy || !empty} onClick={() => copy(previous.source!)}>
            复制原文再编辑
          </button>
        )}
        <button className="ws-btn" disabled={busy} onClick={cancel}>
          取消返工
        </button>
      </div>
    </div>
  )
}
