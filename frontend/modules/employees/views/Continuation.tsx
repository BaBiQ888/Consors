import { useState } from 'react'
import { canContinue, type WorkJob } from '../hooks/harnessClient'

export function ContinuationActions({
  root,
  tasks,
  busy,
  available,
  edited,
  prepared,
  pick,
  start,
}: {
  root: WorkJob
  tasks: WorkJob[]
  busy: boolean
  available: boolean
  edited: boolean
  prepared: boolean
  pick: (id: string) => void
  start: () => void
}) {
  const [replace, confirm] = useState(false)
  const eligible = root.engine === 'model' && canContinue(root, tasks)
  if (!eligible && !root.continuedFrom && !root.continuedBy) return null
  function related(id: string, previous: boolean) {
    const found = tasks.some(
      (t) =>
        !t.parent &&
        t.id === id &&
        (previous ? t.continuedBy : t.continuedFrom) === root.id,
    )
    const name = previous ? '原求助单' : '续办单'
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
      <div className="ws-row">
        {root.continuedFrom && related(root.continuedFrom, true)}
        {root.continuedBy && related(root.continuedBy, false)}
        {eligible && available && (
          <button
            className="ws-primary"
            disabled={busy || replace}
            onClick={() => (edited && !prepared ? confirm(true) : start())}
          >
            {prepared ? '返回续办草稿' : '补充资料并续办'}
          </button>
        )}
        {eligible && !available && <span>原负责人已离岗，无法续办。</span>}
      </div>
      {eligible && available && replace && (
        <div className="hr-warn ws-stack" role="alert">
          <p>续办会替换当前未提交的派工草稿，并清空已选授权。</p>
          <div className="ws-row">
            <button className="ws-btn" onClick={() => confirm(false)}>
              保留当前草稿
            </button>
            <button className="ws-btn" disabled={busy} onClick={start}>
              替换草稿并续办
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function ContinuationNotice({
  previous,
  busy,
  empty,
  copy,
  cancel,
  openNext,
}: {
  previous?: WorkJob
  busy: boolean
  empty: boolean
  copy: (text: string) => void
  cancel: () => void
  openNext?: () => void
}) {
  if (previous?.continuedBy)
    return (
      <div className="hr-capability ws-stack" role="status">
        <b>原工作单已续办</b>
        <p>请到员工后台核对进度。离开后会清空当前草稿，已接单的工作仍会继续。</p>
        <div className="ws-row">
          {openNext && (
            <button className="ws-primary" disabled={busy} onClick={openNext}>
              查看续办单
            </button>
          )}
          <button className="ws-btn" disabled={busy} onClick={cancel}>
            返回原求助单
          </button>
        </div>
      </div>
    )
  return (
    <div className="hr-capability ws-stack">
      <b>求助续办 · 待重新授权</b>
      {previous && (
        <>
          <p>原求助单 · <code>{previous.id}</code></p>
          <pre>{previous.result || '请核对原单的求助记录。'}</pre>
        </>
      )}
      <p>
        沿用负责人、工作目标和执行方式。请填写完整资料并重新核对参与人、工具和费用范围。
        新单单独执行和计费，不会带入原单的讨论、工具结果或授权。
      </p>
      <div className="ws-row">
        {previous?.source && (
          <button className="ws-btn" disabled={busy || !empty} onClick={() => copy(previous.source!)}>
            复制原文再编辑
          </button>
        )}
        <button className="ws-btn" disabled={busy} onClick={cancel}>
          取消续办
        </button>
      </div>
    </div>
  )
}
