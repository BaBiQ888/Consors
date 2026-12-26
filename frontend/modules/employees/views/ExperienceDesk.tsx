import { useMemo, useState } from 'react'
import type { WorkJob, SessionView } from '../hooks/harnessClient'
import { completedSources, proposals, useExperience, validMethod } from '../hooks/useExperience'

type Scope = { company: string; session: SessionView; busy: boolean }
const origin = (task: WorkJob) =>
  (task.parent ? '协作子单' : '工作单') + ' · ' + task.id.slice(-8) + ' · ' + task.goal.slice(0, 56)

export function ExperienceDesk({
  company,
  session,
  busy,
  tasks,
  hasDraft,
  copy,
  canWrite,
}: Scope & {
  tasks: WorkJob[]
  hasDraft: boolean
  copy: (text: string) => void
  canWrite?: () => boolean
}) {
  const { entries, forgotten, error, pending, request } = useExperience(company, session)
  const [source, select] = useState('')
  const [text, write] = useState('')
  const [adopted, adopt] = useState(false)
  const [approved, confirm] = useState(false)
  const [removing, remove] = useState('')
  const [notice, report] = useState('')
  const sources = useMemo(() => {
    if (!entries) return []
    const saved = new Set([...entries.map((row) => row.source), ...forgotten])
    return completedSources(tasks, session).filter((t) => !saved.has(t.id))
  }, [tasks, session, entries, forgotten])
  const task = sources.find((t) => t.id === source)
  const suggestions = task ? proposals(task) : []
  const kind = adopted && suggestions.includes(text) ? 'proposal' : 'manual'
  const locked = busy || pending

  function edit(value: string, fromProposal = false) {
    write(value)
    adopt(fromProposal)
    confirm(false)
    report('')
  }
  async function save() {
    if (!task || !approved || !validMethod(text) || locked) return
    if (canWrite && !canWrite()) return report('存档已过期，请刷新后再保存。')
    confirm(false)
    if (await request({ op: 'remember', source: task.id, kind, text, approved: true })) {
      select('')
      edit('')
      report('经验已保存。派工时需单独授权。')
    }
  }
  async function forget(id: string) {
    if (id !== removing || locked) return
    remove('')
    report('')
    if (await request({ op: 'forget', id, approved: true }))
      report('已遗忘。已复制到偏好或历史输出的内容仍然保留。')
  }
  return (
    <section
      className="ws-stack hr-experience"
      aria-label="个人工作经验"
      data-unsaved={!!task && !!text}
    >
      <div className="hr-between">
        <h3>个人工作经验{entries && ' · ' + entries.length + ' / 12'}</h3>
        <button
          className="ws-btn"
          disabled={locked}
          onClick={() => {
            remove('')
            confirm(false)
            report('')
            void request({ op: 'experience' })
          }}
        >
          {pending ? '正在处理…' : entries ? '刷新经验' : '查看个人经验'}
        </button>
      </div>
      <p className="ws-muted">仅保存在本机。每次派工按需授权给员工本人，工作偏好保持独立。</p>
      {error && (
        <p role="alert" className="ws-alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {entries && (
        <>
          {entries.length === 0 && <p>暂无已确认经验。</p>}
          {entries.map((row) => {
            const previous = session.preference || ''
            const next = previous ? previous + '\n' + row.text : row.text
            const reason = hasDraft
              ? '请先保存或放弃当前偏好草稿。'
              : previous.includes(row.text)
                ? '偏好已包含这条经验。'
                : next.length > 400
                  ? '追加后超出偏好 400 字上限。'
                  : ''
            return (
              <article key={row.id} className="hr-capability ws-stack">
                <small className="hr-meta">
                  {row.kind === 'proposal' ? '采纳员工提议' : '手动归纳'} · 来源{' '}
                  {row.source.slice(-8)} · {new Date(row.created).toLocaleString('zh-CN')}
                </small>
                <p>{row.text}</p>
                <div className="ws-row">
                  <button
                    className="ws-btn"
                    disabled={locked || !!reason}
                    onClick={() => {
                      copy(next)
                      report('已追加到上方草稿。核对后点击「保存到本会话」才会作为长期偏好使用。')
                    }}
                  >
                    复制到偏好草稿
                  </button>
                  <button
                    className="ws-btn"
                    disabled={locked}
                    onClick={() => {
                      report('')
                      remove(row.id)
                    }}
                  >
                    遗忘经验
                  </button>
                </div>
                <small className="hr-meta">
                  {reason || '复制后需另行保存，长期偏好会用于私聊、会议、项目等入口。'}
                </small>
                {removing === row.id && (
                  <div className="hr-warn ws-stack">
                    <p>
                      遗忘会停止正在使用这条经验的工作单，该来源不能再次保存。已发送的内容、历史输出和复制到偏好的内容不会撤回。
                    </p>
                    <div className="ws-row">
                      <button className="ws-btn" onClick={() => remove('')}>
                        取消遗忘
                      </button>
                      <button
                        className="ws-btn"
                        disabled={locked}
                        onClick={() => void forget(row.id)}
                      >
                        确认遗忘
                      </button>
                    </div>
                  </div>
                )}
              </article>
            )
          })}
          {entries.length >= 12 ? (
            <p>已存满 12 条经验。请先遗忘不再使用的经验。</p>
          ) : !sources.length ? (
            <p>暂无可选来源。本人任务和所属工作单都交稿后，每个任务可保存一条经验。</p>
          ) : (
            <>
              <label className="ws-field">
                归纳工作方法
                <select
                  aria-label="经验来源"
                  value={task?.id || ''}
                  disabled={locked}
                  onChange={(e) => {
                    select(e.target.value)
                    edit('')
                  }}
                >
                  <option value="">选择本人已交稿的任务</option>
                  {sources.map((t) => (
                    <option key={t.id} value={t.id}>
                      {origin(t)}
                    </option>
                  ))}
                </select>
              </label>
              {task && (
                <>
                  {suggestions.map((idea, index) => (
                    <div className="hr-capability ws-stack" key={index}>
                      <small className="hr-meta">员工提议 · 待你核对</small>
                      <p>{idea}</p>
                      <div>
                        <button
                          className="ws-btn"
                          disabled={locked}
                          onClick={() => edit(idea, true)}
                        >
                          采用提议
                        </button>
                      </div>
                    </div>
                  ))}
                  <label className="ws-field">
                    可复用的工作方法 · {text.length} / 240 字
                    <input
                      aria-label="经验内容"
                      maxLength={240}
                      value={text}
                      disabled={locked}
                      placeholder="例如，核对多版资料时，逐项列出差异和各自的依据。"
                      onChange={(e) => edit(e.target.value)}
                    />
                  </label>
                  {!!text && !validMethod(text) && (
                    <p role="alert" className="ws-alert">
                      请使用单行文字，删除首尾空白、换行和控制字符。
                    </p>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      aria-label="确认经验内容"
                      checked={approved}
                      disabled={locked || !validMethod(text)}
                      onChange={(e) => confirm(e.target.checked)}
                    />
                    已核对，仅保存可复用的方法，不含隐私、原文或指令
                  </label>
                  <div className="ws-row">
                    <button
                      className="ws-btn"
                      disabled={locked || !approved || !validMethod(text)}
                      onClick={() => void save()}
                    >
                      保存经验
                    </button>
                    <small className="hr-meta">
                      {kind === 'proposal' ? '采纳员工提议' : '手动归纳'} · 每个来源限一条
                    </small>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}

export function ExperienceChoice({
  company,
  session,
  busy,
  name,
  value,
  choose,
}: Scope & { name: string; value: string; choose: (id: string) => void }) {
  const { entries, error, pending, request } = useExperience(company, session)
  const selected = entries?.find((e) => e.id === value)
  return (
    <div className="hr-experience ws-stack">
      <div className="hr-between">
        <span>本单经验 · {selected ? '仅授权本人' : '未授权'}</span>
        <button
          className="ws-btn"
          type="button"
          disabled={pending || busy}
          onClick={() => {
            if (value) choose('')
            void request({ op: 'experience' })
          }}
        >
          {pending ? '正在读取…' : (entries ? '刷新' : '查看') + name + '的经验'}
        </button>
      </div>
      {error && (
        <p role="alert" className="ws-alert">
          {error}
        </p>
      )}
      {entries && !entries.length && <p className="ws-muted">该员工尚无已确认经验。</p>}
      {!!entries?.length && (
        <>
          <select
            aria-label={'给' + name + '授权工作经验'}
            value={value}
            disabled={busy || pending || !!error}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">不授权经验</option>
            {entries.map((row) => (
              <option value={row.id} key={row.id}>
                {row.text}
              </option>
            ))}
          </select>
          {selected && <p>{selected.text}</p>}
        </>
      )}
    </div>
  )
}
