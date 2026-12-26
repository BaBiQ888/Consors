import { useMemo, useState } from 'react'
import { deliveredSource } from '../../../../shared/contracts/experience'
import {
  type MemoryLayer,
  isMemoryLayer,
  isMemoryText,
  isMemoryTitle,
  memoryLimit,
  memoryTitleKey,
} from '../../../../shared/contracts/memory'
import { MemoryLayers, memoryLabels } from './MemoryLayers'
import { proposals } from '../hooks/useExperience'
import type { WorkJob } from '../hooks/harnessClient'
import { type MemoryChange, type MemoryEntry, useMemoryDesk } from '../hooks/useMemoryDesk'

type Props = {
  company: string
  owner: string
  session: string
  tasks: WorkJob[]
  busy: boolean
  canWrite?: () => boolean
  onChanged: () => void
}
type Draft = {
  revision: string
  original?: MemoryEntry
  title: string
  text: string
  layer: MemoryLayer
  source?: string
  compress?: boolean
}
const effects =
  '变更会停止依赖旧目录授权的整张工作单，包括同事的分项。已发送的请求和历史输出无法撤回。'

function draftIssue(draft: Draft, entries: MemoryEntry[] | undefined, stale: boolean, source?: WorkJob) {
  if (stale) return '目录已变化。请对照下方最新记录，保留需要的文字，取消草稿后重新填写。'
  if (draft.source && !source) return '原交付已清除或不可见，请取消草稿后重新选择。'
  if (!isMemoryTitle(draft.title) || !isMemoryText(draft.text))
    return '请填写单行标题和摘要，去掉首尾空格及不可见字符。'
  const key = memoryTitleKey(draft.title)
  if (entries?.some((row) => row.id !== draft.original?.id && memoryTitleKey(row.title) === key))
    return '已有同名记忆，请更换标题或更正原记录。'
  const old = draft.original
  if (draft.compress && old && draft.text.length >= old.text.length)
    return '请缩短摘要，保留关键事实和适用条件。'
  if (
    old && old.title === draft.title && old.text === draft.text &&
    (old.layer ?? 'personal') === draft.layer && !draft.source
  ) return '请修改类别、标题、摘要或来源。'
  return ''
}

// Changing a session must discard the editor and abort in-flight reads,
// even if another entry point renders this panel without its own key.
export function MemoryDesk(props: Props) {
  return <Directory key={JSON.stringify([props.company, props.owner, props.session])} {...props} />
}

function Directory({ company, owner, session, tasks, busy, canWrite, onChanged }: Props) {
  const { directory, error, pending, request } = useMemoryDesk(company, owner, session, onChanged)
  const [draft, edit] = useState<Draft>()
  const [checking, check] = useState(false)
  const [removing, remove] = useState<string>()
  const [notice, report] = useState('')
  const [layer, filter] = useState<MemoryLayer | ''>('')
  const [query, search] = useState('')
  const entries = directory?.entries
  const keyword = memoryTitleKey(query)
  const visible = entries?.filter((entry) =>
    (!layer || layer === (entry.layer ?? 'personal')) &&
    (!keyword || [entry.title, entry.text, entry.source ?? ''].some((s) => memoryTitleKey(s).includes(keyword))),
  )
  const unlocked = !!directory && !error && !pending && !busy
  const choosingSource = !!draft && !draft.compress
  const sources = useMemo(() => {
    if (!choosingSource) return []
    const jobs = new Map(tasks.map((task) => [task.id, task]))
    return tasks.filter((task) => deliveredSource(jobs, task, owner, session)).reverse()
  }, [tasks, owner, session, choosingSource])
  const source = sources.find((task) => task.id === draft?.source)
  const stale = !!draft && draft.revision !== directory?.revision
  const issue = draft && draftIssue(draft, entries, stale, source)

  function clearFilters() {
    filter('')
    search('')
  }
  function change(next?: Draft) {
    edit(next)
    check(false)
    remove(undefined)
    report('')
  }
  async function submit(command: MemoryChange) {
    if (!unlocked || command.revision !== directory?.revision) return
    if (canWrite && !canWrite()) return report('存档已过期，请刷新页面后重新核对。')
    check(false)
    remove(undefined)
    report('')
    clearFilters()
    if (await request(command)) {
      change()
      report(
        command.op === 'forgetMemory'
          ? '这条长期记忆已遗忘。原工作记录和独立保存的个人经验仍保留。'
          : command.compress ? '已压缩长期记忆，保留原来源。'
          : command.id ? '已更正长期记忆。' : '已保存长期记忆。',
      )
    }
  }
  function save() {
    if (!draft || !checking || issue) return
    void submit({
      op: 'saveMemory',
      revision: draft.revision,
      title: draft.title,
      text: draft.text,
      ...(draft.original && { id: draft.original.id }),
      ...(draft.source && { source: draft.source }),
      ...(draft.layer !== (draft.original?.layer ?? 'personal') && { layer: draft.layer }),
      ...(draft.compress && { compress: true }),
    })
  }
  return (
    <section
      className="ws-stack hr-experience"
      aria-label="员工长期记忆"
      aria-busy={pending}
      data-unsaved={!!draft && (!!draft.title || !!draft.text)}
    >
      <div className="hr-between">
        <h3>长期记忆{entries && ' · ' + entries.length + ' / ' + memoryLimit}</h3>
        <button
          className="ws-btn"
          disabled={busy || pending}
          onClick={() => {
            check(false)
            remove(undefined)
            report('')
            clearFilters()
            void request()
          }}
        >
          {pending ? '正在处理…' : directory || error ? '刷新长期记忆' : '查看长期记忆'}
        </button>
      </div>
      <p className="ws-muted">
        新的自主模型派工默认选用本人的记忆目录，授权时可按员工关闭。
        获准后本人模型可见标题，自行决定是否用 recall_memory 查阅摘要。
        组织知识只保存为该员工确认的副本，不会自动共享给同事。
      </p>
      {error && <p role="alert" className="ws-alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {directory && entries && (
        <>
          {!entries.length && <p>暂无已确认的长期记忆。</p>}
          {entries.length > 0 && (
            <div className="ws-row">
              <label className="ws-field">
                筛选类别
                <select
                  aria-label="筛选记忆类别"
                  disabled={!!removing}
                  value={layer}
                  onChange={(e) => filter(isMemoryLayer(e.target.value) ? e.target.value : '')}
                >
                  <option value="">全部类别</option>
                  <MemoryLayers />
                </select>
              </label>
              <label className="ws-field">
                搜索标题、摘要或工作单编号
                <input
                  aria-label="搜索本人记忆"
                  type="search"
                  maxLength={64}
                  autoComplete="off"
                  disabled={!!removing}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {(query || layer) && (
                <button className="ws-btn" disabled={!!removing} onClick={clearFilters}>清除筛选</button>
              )}
            </div>
          )}
          {!!entries.length && !visible?.length && <p role="status">没有匹配的记忆。</p>}
          {!draft && (entries.length >= memoryLimit ? (
            <p>已存满 {memoryLimit} 条，请更正或遗忘已有记忆。</p>
          ) : (
            <button
              className="ws-btn"
              disabled={!unlocked || !!removing}
              onClick={() => change({ revision: directory.revision, title: '', text: '', layer: 'personal' })}
            >
              新增记忆
            </button>
          ))}
          {draft && (
            <div className="hr-capability ws-stack">
              <b>{draft.compress ? '压缩长期记忆' : draft.original ? '更正长期记忆' : '新增长期记忆'}</b>
              <p className="hr-meta">
                只保留可复用的要点。请移除隐私、凭据和原始资料。切换员工会清空草稿。
              </p>
              <label className="ws-field">
                记忆类别
                <select
                  aria-label="记忆类别"
                  disabled={!unlocked || stale || draft.compress}
                  value={draft.layer}
                  onChange={(e) => {
                    if (isMemoryLayer(e.target.value)) change({ ...draft, layer: e.target.value })
                  }}
                >
                  <MemoryLayers />
                </select>
              </label>
              {draft.compress ? (
                !stale && <p>手动精简摘要，保留标题、类别和来源。原文长度 {draft.original?.text.length}。</p>
              ) : (
                <label className="ws-field">
                  {draft.original ? '更换记忆来源' : '记忆来源'}
                  <select
                    aria-label={draft.original ? '更换记忆来源' : '记忆来源'}
                    disabled={!unlocked || stale || (!draft.original && !!draft.text)}
                    value={draft.source ?? ''}
                    onChange={(e) => change({ ...draft, source: e.target.value || undefined })}
                  >
                    <option value="">{draft.original ? '保留原来源' : '直接填写'}</option>
                    {draft.source && !source && <option value={draft.source}>来源已不可见</option>}
                    {sources.filter((task) => task.id !== draft.original?.source).map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.parent ? '协作子单' : '工作单'} · {task.id.slice(-8)} · {task.goal.slice(0, 56)}
                      </option>
                    ))}
                  </select>
                  <small>
                    {draft.original
                      ? '新交付可更正旧事实。更换来源后，请按新依据核对摘要。'
                      : '请先选来源再填写摘要。清空摘要可重新选择。'}
                  </small>
                </label>
              )}
              {source && !stale && (
                <>
                  <details>
                    <summary>核对本人交付</summary>
                    <pre>{source.result}</pre>
                  </details>
                  {proposals(source).map((text, i) => (
                    <div key={i} className="ws-stack">
                      <p>员工提议 · {text}</p>
                      <button
                        className="ws-btn"
                        disabled={!unlocked || stale || !!draft.text}
                        onClick={() => change({ ...draft, text })}
                      >
                        填入员工提议
                      </button>
                    </div>
                  ))}
                </>
              )}
              <label className="ws-field">
                标题 · {draft.title.length} / 32
                <input
                  aria-label="记忆标题"
                  disabled={!unlocked}
                  readOnly={stale || draft.compress}
                  autoComplete="off"
                  maxLength={32}
                  value={stale && draft.title === draft.original?.title ? '' : draft.title}
                  onChange={(e) => change({ ...draft, title: e.target.value })}
                />
              </label>
              <label className="ws-field">
                摘要 · {draft.text.length} / 480
                <textarea
                  aria-label="记忆摘要"
                  disabled={!unlocked}
                  readOnly={stale}
                  maxLength={480}
                  value={stale && draft.original ? '' : draft.text}
                  onChange={(e) => change({ ...draft, text: e.target.value })}
                />
              </label>
              {issue && <p role="status">{issue}</p>}
              {checking && !issue && (
                <div className="hr-warn ws-stack" role="alert">
                  <b>{memoryLabels[draft.layer]} · {draft.title}</b>
                  <span>
                    {draft.source ? '采用工作单 ' + draft.source
                      : draft.original?.source ? '保留工作单 ' + draft.original.source : '直接填写'}
                  </span>
                  <p>{draft.text}</p>
                  <span>保存到本人长期会话。{effects}</span>
                </div>
              )}
              <div className="ws-row">
                <button className="ws-btn" disabled={pending} onClick={() => change()}>
                  取消记忆草稿
                </button>
                {checking && !issue ? (
                  <button className="ws-primary" disabled={!unlocked} onClick={save}>
                    {draft.compress ? '确认压缩记忆' : draft.original ? '确认更正记忆' : '确认保存记忆'}
                  </button>
                ) : (
                  <button
                    className="ws-btn"
                    disabled={!unlocked || !!issue}
                    onClick={() => check(true)}
                  >
                    核对记忆
                  </button>
                )}
              </div>
            </div>
          )}
          {visible?.map((row) => (
            <article key={row.id} className="hr-capability ws-stack">
              <b>{memoryLabels[row.layer ?? 'personal']} · {row.title}</b>
              <p>{row.text}</p>
              <small className="hr-meta">
                {row.source ? '来自工作单 ' + row.source : '直接填写'} ·{' '}
                {new Date(row.updated).toLocaleString('zh-CN')}
              </small>
              {removing === row.id ? (
                <div className="hr-warn ws-stack" role="alert">
                  <p>确认遗忘这条长期记忆？{effects}</p>
                  <div className="ws-row">
                    <button className="ws-btn" onClick={() => remove(undefined)}>取消遗忘记忆</button>
                    <button
                      className="ws-btn"
                      disabled={!unlocked}
                      onClick={() => void submit({ op: 'forgetMemory', id: row.id, revision: directory.revision })}
                    >
                      确认遗忘记忆
                    </button>
                  </div>
                </div>
              ) : (
                <div className="ws-row">
                  <button
                    className="ws-btn"
                    aria-label={'更正记忆 ' + row.title}
                    disabled={!unlocked || !!draft || !!removing}
                    onClick={() => change({
                      revision: directory.revision, original: row, title: row.title, text: row.text,
                      layer: row.layer ?? 'personal',
                    })}
                  >
                    更正记忆
                  </button>
                  <button
                    className="ws-btn"
                    aria-label={'压缩记忆 ' + row.title}
                    disabled={!unlocked || !!draft || !!removing || row.text.length < 2}
                    onClick={() => change({
                      revision: directory.revision, original: row, title: row.title, text: row.text,
                      layer: row.layer ?? 'personal', compress: true,
                    })}
                  >
                    压缩记忆
                  </button>
                  <button
                    className="ws-btn"
                    aria-label={'遗忘记忆 ' + row.title}
                    disabled={!unlocked || !!draft || !!removing}
                    onClick={() => {
                      remove(row.id)
                      report('')
                    }}
                  >
                    遗忘记忆
                  </button>
                </div>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  )
}
