import { useMemo } from 'react'
import { workPlan, type WorkJob } from '../hooks/harnessClient'

const labels = {
  done: '已作答',
  help: '需要帮助',
  stopped: '已停止',
  withheld: '权限变化，未转交',
}

export function NegotiationProgress({
  root,
  names,
}: {
  root: WorkJob
  names: (id: string) => string
}) {
  const { versions, current } = useMemo(() => workPlan(root.history), [root.history])
  const latest = versions.at(-1)
  if (!latest || !current.size) return null
  const parts = Array.from(current.values())
  const done = parts.filter((p) => p.answer?.outcome === 'done').length
  return (
    <section className="ws-card ws-stack hr-plan" aria-label="协商与动态拆解">
      <div className="hr-between">
        <h3>当前计划 · 第 {latest.version} 版</h3>
        <b role="status">
          已作答 {done} / {parts.length}
        </b>
      </div>
      <progress aria-label="当前分项作答进度" value={done} max={parts.length} />
      <p>
        {names(root.owner)} · {latest.version === 1 ? '分工理由' : '调整理由'} · {latest.reason}
      </p>
      {parts.map(({ part, version, previous, peer, question, answer }) => {
        const outcome = answer?.outcome ?? (root.phase === 'stopped' ? 'stopped' : undefined)
        const change =
          version < latest.version
            ? '沿用第 ' + version + ' 版'
            : previous === peer
              ? '重新核对'
              : previous
                ? '改派前由' + names(previous) + '负责'
                : version > 1
                  ? '新增'
                  : '首次分工'
        return (
          <article key={part} className="hr-capability">
            <div className="hr-between">
              <b>
                {part} · {names(peer)}
              </b>
              <span className={'hr-tag ' + (outcome === 'withheld' ? 'help' : outcome || '')}>
                {outcome ? labels[outcome] : '等待回复'}
              </span>
            </div>
            <p className="hr-meta">
              {change} · {question}
            </p>
            {answer?.text && <pre>{answer.text}</pre>}
          </article>
        )
      })}
      {versions.length > 1 && (
        <details className="hr-plan-past">
          <summary>查看此前的分工与意见</summary>
          {versions.slice(0, -1).map(({ version, reason, changes }) => (
            <div key={version}>
              <b>
                第 {version} 版 · {reason}
              </b>
              {changes.map((item) => (
                <div key={item.part}>
                  <p>
                    {item.part} · {names(item.peer)} ·{' '}
                    {current.get(item.part) === item
                      ? '沿用至今'
                      : '已替换' +
                        (item.answer?.outcome ? ' · ' + labels[item.answer.outcome] : '')}
                  </p>
                  {current.get(item.part) !== item && (
                    <>
                      <p className="hr-meta">{item.question}</p>
                      {item.answer?.text && <pre>{item.answer.text}</pre>}
                    </>
                  )}
                </div>
              ))}
            </div>
          ))}
        </details>
      )}
    </section>
  )
}
