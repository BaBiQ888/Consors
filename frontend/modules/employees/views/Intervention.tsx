import { useLayoutEffect, useState } from 'react'
import type { WorkJob } from '../hooks/harnessClient'

export function Intervention({ job, busy, send }: { job: Pick<WorkJob, 'id' | 'pending' | 'phase'>; busy: boolean; send: (cmd: Record<string, unknown>) => void }) {
  const [ok, agree] = useState(false)
  const p = job.pending
  // Never reuse an operator tick after the destination or parameters change,
  // including a failed preview followed by a return to the original service.
  const preview = JSON.stringify([p?.destination, p?.args])
  useLayoutEffect(() => agree(false), [preview])
  if (!p || !['approval', 'uncertain'].includes(job.phase)) return null
  if (job.phase === 'uncertain')
    return (
      <div className="hr-warn ws-stack">
        <b>回执待核对 · {p.name}</b>
        <span>外部操作可能已经发生，请先检查服务记录和模型账单。系统不会自动重发。</span>
        <label>
          <input type="checkbox" checked={ok} onChange={(e) => agree(e.target.checked)} />
          已核对，结束整单及未完成的协作
        </label>
        <div>
          <button type="button"
            className="ws-btn"
            disabled={!ok || busy}
            onClick={() => send({ op: 'resolve', id: job.id, call: p.id, approved: true })}
          >
            核对并结束
          </button>
        </div>
      </div>
    )
  return (
    <div className="hr-warn ws-stack">
      <b>请核对本次 MCP 操作</b>
      {p.destination ? (
        <span>
          {p.destination.label} · {p.destination.origin} · {p.destination.tool}
        </span>
      ) : (
        <span>{p.error}</span>
      )}
      <pre>{JSON.stringify(p.args, null, 2)}</pre>
      <label>
        <input
          type="checkbox"
          disabled={!p.destination}
          checked={ok}
          onChange={(e) => agree(e.target.checked)}
        />
        允许向上述服务发送这些参数并执行一次，结果可返回员工模型
      </label>
      <div className="ws-row">
        {[true, false].map((allow) => (
          <button type="button"
            key={String(allow)}
            className={allow ? 'ws-primary' : 'ws-btn'}
            disabled={busy || (allow && (!p.destination || !ok))}
            onClick={() => send({ op: 'confirm', id: job.id, call: p.id, allow })}
          >
            {allow ? '确认执行一次' : '拒绝本次调用'}
          </button>
        ))}
      </div>
    </div>
  )
}
