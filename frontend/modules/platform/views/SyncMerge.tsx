import { useMemo, useState } from 'react'
import { type Choice, type Decisions, type MergePlan } from '../application/sync'
import { type CloudItem, type CloudPreview } from '../application/cloud'

export type Compare = {
  plan: MergePlan
  current: CloudItem
  base: number
  local: string
}

export default function M31Merge({
  compare,
  save,
  cancel,
}: {
  compare: Compare
  save: (snap: CloudPreview) => void
  cancel: () => void
}) {
  const { plan, current, base } = compare
  const [picks, select] = useState<Decisions>({})
  const [checked, check] = useState(false)
  const remaining = plan.conflicts.filter((diff) => !Object.hasOwn(picks, diff.key)).length
  const result = useMemo(() => {
    if (remaining) return {}
    try {
      return { snap: plan.combine(picks) }
    } catch (error) {
      return { error: (error as Error).message }
    }
  }, [plan, picks, remaining])
  const { snap } = result
  return (
    <section className="m22-confirm m31-merge ws-stack" aria-label="合并预览">
      <h3>合并到新副本 · {current.name}</h3>
      <p>
        以 v{base} 为共同版本，与{current.device || '另一端'}的 v{current.version}{' '}
        核对。单边变更自动采纳，本地 {plan.localChanges} 项，云端 {plan.remoteChanges}{' '}
        项。两边都改动的记录请逐项选择。
      </p>
      {!!plan.changes.length && (
        <details>
          <summary>查看自动采纳的变更</summary>
          <ul>
            {plan.changes.slice(0, 50).map((label, i) => (
              <li key={i}>{label}</li>
            ))}
          </ul>
          {plan.changes.length > 50 && <p>这里只展示前 50 项，保存本地副本后请核对其余内容。</p>}
        </details>
      )}
      {plan.conflicts.map((diff) => (
        <div key={diff.key} className="m31-difference ws-stack">
          <label className="ws-field">
            {diff.title}
            <select
              aria-label={diff.title + ' 的保留方式'}
              value={picks[diff.key] || ''}
              onChange={(e) => {
                check(false)
                select({ ...picks, [diff.key]: e.target.value as Choice })
              }}
            >
              <option disabled value="">
                请选择保留方式
              </option>
              <option value="local">保留本地{diff.local === '无此记录' ? '的删除' : ''}</option>
              <option value="remote">保留云端{diff.remote === '无此记录' ? '的删除' : ''}</option>
              {diff.both && <option value="both">分成两份文件，保留两套版本</option>}
            </select>
          </label>
          <details>
            <summary>比较内容</summary>
            <div className="m31-columns">
              <div>
                本地<pre>{diff.local}</pre>
              </div>
              <div>
                云端 v{current.version}
                <pre>{diff.remote}</pre>
              </div>
            </div>
            共同版本 v{base}
            <pre>{diff.base}</pre>
          </details>
        </div>
      ))}
      {remaining > 0 && <p>还有 {remaining} 项需要选择。</p>}
      {result.error && (
        <p role="alert" className="m22-error">
          {result.error}
        </p>
      )}
      {snap && (
        <>
          <p>
            「{snap.name}」· {snap.staff} 人 · {snap.tasks} 项任务 · {snap.projects}{' '}
            个项目。动态保留最近 40 条，协作明细保留最近 10 条记录。
          </p>
          <label>
            <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} />
            已核对人员权限和保留方式，只在本机创建新副本
          </label>
        </>
      )}
      <p>原公司和云端版本均不变。切换到合并副本后，如需让另一台设备接手，再确认更新云端快照。</p>
      <div className="ws-row">
        <button
          className="ws-primary"
          disabled={!checked || !snap}
          onClick={() => snap && save(snap)}
        >
          创建合并副本
        </button>
        <button className="ws-btn" onClick={cancel}>
          取消合并
        </button>
      </div>
    </section>
  )
}
