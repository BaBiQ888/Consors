import type { useMemoryIndex } from '../hooks/useMemoryIndex'
import { memoryLabels } from './MemoryLayers'

type Props = {
  index: ReturnType<typeof useMemoryIndex>
  names: (id: string) => string
  busy: boolean
  onChange: () => void
}

export function MemoryChoice({ index, names, busy, onChange }: Props) {
  if (!index.active) return null
  const loading = !!index.issue && !index.failed
  return (
    <section className="hr-capability ws-stack" aria-label="本单长期记忆" aria-busy={loading}>
      <div className="hr-between">
        <b>本单长期记忆</b>
        {!loading && (
          <button
            type="button"
            className="ws-btn"
            disabled={busy}
            onClick={() => {
              onChange()
              index.refresh()
            }}
          >
            {index.failed ? '重试读取记忆目录' : '刷新记忆目录'}
          </button>
        )}
      </div>
      {index.skipped ? (
        <p role="status">本单已跳过长期记忆。重新读取后请再次核对。</p>
      ) : index.issue ? (
        <div className="ws-stack">
          <p role="status">{index.issue}</p>
          {index.failed && (
            <button
              type="button"
              className="ws-btn"
              disabled={busy}
              onClick={() => {
                onChange()
                index.skip()
              }}
            >
              本单不使用长期记忆
            </button>
          )}
        </div>
      ) : index.items.length ? (
        <>
          <p className="ws-muted">
            本单材料只供本单使用，个人经验另行授权。用户偏好、个人摘要和组织知识按员工授权。
            组织知识是为该员工确认的副本，不会自动共享给同事。
          </p>
          <p className="ws-muted">
            {index.optIn ? '仅勾选的员工可以查阅本人的目录。' : '已确认的目录默认勾选。'}
            授权后标题会发给相应员工的模型，员工可按需查阅正文。工作记录保留调用编号，不保存工具读出的正文。
          </p>
          {index.items.map(({ owner, titles, layers }) => (
            <div className="ws-stack" key={owner}>
              <label>
                <input
                  type="checkbox"
                  aria-label={'允许' + names(owner) + '查阅长期记忆'}
                  disabled={busy}
                  checked={index.grants.some((g) => g.owner === owner)}
                  onChange={(e) => {
                    index.enable(owner, e.target.checked)
                    onChange()
                  }}
                />
                {names(owner)} · {titles.length} 条
              </label>
              <ol>
                {titles.map((title, i) => (
                  <li key={title}>{memoryLabels[layers?.[i] ?? 'personal']} · {title}</li>
                ))}
              </ol>
            </div>
          ))}
        </>
      ) : (
        <p className="ws-muted">本单参与人暂无已确认的长期记忆。</p>
      )}
    </section>
  )
}
