import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  ClipboardCheck,
  Download,
  History,
  ListChecks,
  NotebookPen,
} from 'lucide-react'
import { fileName } from '../../../../shared/domain/platform/work'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  changes,
  deliveries,
  record,
  replay,
  suggest,
  transfer,
  type Delivery,
  type Recap,
  type Replay,
} from '../../../../shared/domain/projects/retrospective'

const stamp = (ms?: number) =>
  ms === undefined || !Number.isFinite(+new Date(ms))
    ? '时间未记录'
    : new Date(ms).toLocaleString('zh-CN', { hour12: false })
const label = (d: Delivery) =>
  d.kind === 'project' ? '正文 V' + d.version : '任务第 ' + d.version + ' 轮'

function Playback({ data }: { data: Replay }) {
  const [index, show] = useState(0)
  const current = Math.min(index, data.events.length - 1)
  const event = data.events[current]
  const deltas = useMemo(() => changes(event), [event])
  return (
    <section className="ws-card ws-stack m26-play">
      <div className="ws-row m26-split">
        <b>
          <History size={18} />
          工作回放
        </b>
        <small>
          {data.members.length} 名员工 · {data.revisions} 次返工记录
        </small>
      </div>
      <p className="ws-muted">{data.members.join('、')}</p>
      <div className="m26-controls">
        <button className="ws-btn" disabled={!current} onClick={() => show(current - 1)}>
          <ArrowLeft size={15} />
          上一步
        </button>
        <select
          aria-label="回放节点"
          value={current}
          onChange={(e) => show(Number(e.target.value))}
        >
          {data.events.map((item, i) => (
            <option value={i} key={i}>
              {i + 1} · {item.label} · {item.actor}
            </option>
          ))}
        </select>
        <button
          className="ws-btn"
          disabled={current === data.events.length - 1}
          onClick={() => show(current + 1)}
        >
          下一步
          <ArrowRight size={15} />
        </button>
      </div>
      <div className="m26-track">
        <span style={{ width: ((current + 1) * 100) / data.events.length + '%' }} />
      </div>
      <article className="m26-event" key={current} aria-live="polite">
        <div className="ws-row m26-split">
          <small>{event.source}</small>
          <small>{stamp(event.at)}</small>
        </div>
        <h4>{event.label}</h4>
        <strong>{event.actor}</strong>
        <pre>{event.detail}</pre>
        {event.body && (
          <details>
            <summary>查看正文 · {event.body.length} 字符</summary>
            <pre>{event.body}</pre>
          </details>
        )}
        {event.parent && (
          <details>
            <summary>与来源版本逐行对比</summary>
            <pre>{deltas.length ? deltas.join('\n') : '正文相同'}</pre>
          </details>
        )}
      </article>
      <div className="ws-row m26-split">
        <span className="ws-muted">
          第 {current + 1} / {data.events.length} 步
        </span>
        <button
          className="ws-btn"
          onClick={() => show(data.events.length - 1)}
          disabled={current === data.events.length - 1}
        >
          跳至最后一步
        </button>
      </div>
      {data.remarks.map((v) => (
        <p className="ws-muted" key={v}>
          {v}
        </p>
      ))}
    </section>
  )
}

function Report({
  entry,
  share,
  notify,
}: Pick<ModuleProps, 'share' | 'notify'> & { entry: Recap }) {
  const [target, set] = useState<15 | 27>()
  const preview = target && transfer(entry, target)
  function download() {
    const page = transfer(entry, 15)
    const blob = new Blob([page.text + '\n'], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName('复盘-' + entry.name)
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <section className="ws-card ws-stack m26-record">
      <div className="ws-row m26-split">
        <b>
          <ClipboardCheck size={18} />
          已保存复盘
        </b>
        <small>CEO · {stamp(entry.at)}</small>
      </div>
      <h4>{entry.name}</h4>
      <pre>{entry.note}</pre>
      <ol>
        {entry.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="ws-row">
        <button className="ws-primary" onClick={() => set(27)}>
          <ListChecks size={16} />
          存为部门流程
        </button>
        <button className="ws-btn" onClick={() => set(15)}>
          <BookOpenText size={16} />
          送到知识库
        </button>
        <button className="ws-btn" onClick={() => share(34, '复盘编号', entry.id)}>
          <NotebookPen size={16} />
          提炼长期记忆
        </button>
        <button className="ws-btn" onClick={download}>
          <Download size={16} />
          下载复盘
        </button>
      </div>
      {target && preview && (
        <div className="m26-share ws-stack" aria-label="转交预览">
          <h4>转交预览 · {target === 27 ? '部门流程' : '企业知识库'}</h4>
          <p className="ws-muted">
            {target === 27
              ? '只带入下方流程名和步骤，进入部门流程后选择部门并确认保存。'
              : '下方内容含改进意见。进入知识库后选择可见范围并确认收录。'}
            请检查手写内容是否适合共享。
          </p>
          <strong>{preview.name}</strong>
          <pre>{preview.text}</pre>
          <div className="ws-row">
            <button
              className="ws-primary"
              onClick={() => {
                set(undefined)
                share(target, preview.name, preview.text)
              }}
            >
              确认转交
            </button>
            <button
              className="ws-btn"
              onClick={() => {
                set(undefined)
                notify('已取消转交')
              }}
            >
              取消转交
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function Retrospective({
  row,
  data,
  props,
  dirty,
  mark,
}: {
  row: Delivery
  data: Replay
  props: ModuleProps
  dirty: boolean
  mark: (v: boolean) => void
}) {
  const { c, mutate, openTask } = props
  const all = (c.m26?.entries ?? []).filter((e) => e.target === row.id)
  const latest = all[0]
  const active = all.find((e) => e.version === row.version)
  const hint = suggest(row, data.revisions)
  const [name, setName] = useState(active?.name ?? hint.name)
  const [note, setNote] = useState(active?.note ?? '')
  const [text, setText] = useState(active?.steps.join('\n') ?? '')
  const [error, warn] = useState('')
  const steps = text
    .split(/\r\n?|\n/)
    .map((v) => v.trim())
    .filter(Boolean)
  function save() {
    const ok = mutate(
      (team) =>
        record(team, row, { name: name.trim(), note: note.trim(), steps }, latest?.id ?? ''),
      '复盘已保存，原交付保持不变。',
    )
    if (ok) {
      mark(false)
      warn('')
      setName(name.trim())
      setText(steps.join('\n'))
      setNote(note.trim())
    }
  }
  function reset() {
    setName(active?.name ?? hint.name)
    setNote(active?.note ?? '')
    setText(active?.steps.join('\n') ?? '')
    mark(false)
    warn('')
  }
  function adopt() {
    const list = hint.steps.filter((s) => !steps.includes(s))
    if (!list.length) return warn('已包含全部建议。')
    if (steps.length + list.length > 12) return warn('追加后超过 12 条，请先精简现有步骤。')
    setText([...steps, ...list].join('\n'))
    mark(true)
    warn('')
  }
  return (
    <div className="ws-stack">
      {!row.approved ? (
        <section className="ws-card ws-stack">
          <b>
            <NotebookPen size={17} />
            等待验收
          </b>
          <p className="ws-muted">可以先回放过程。请验收最终稿，再保存这一版的复盘。</p>
          {row.kind === 'task' ? (
            <button className="ws-primary" onClick={() => openTask(row.id)}>
              打开任务验收
            </button>
          ) : (
            <p>关闭工作台，在项目文件中选择版本并验收。</p>
          )}
        </section>
      ) : (
        <section className="ws-card ws-stack m26-compose" data-unsaved={dirty ? 'true' : undefined}>
          <div className="ws-row m26-split">
            <b>
              <NotebookPen size={17} />
              复盘 · {label(row)}
            </b>
            <button className="ws-btn" onClick={adopt}>
              采用建议清单
            </button>
          </div>
          <label className="ws-field">
            流程名称
            <input
              aria-label="流程名称"
              maxLength={60}
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                mark(true)
              }}
            />
          </label>
          <label className="ws-field">
            改进意见
            <textarea
              aria-label="改进意见"
              rows={3}
              maxLength={800}
              value={note}
              onChange={(e) => {
                setNote(e.target.value)
                mark(true)
              }}
              placeholder="这次哪里返工了？下一单如何避免？"
            />
          </label>
          <label className="ws-field">
            下次验收清单
            <textarea
              aria-label="下次验收清单"
              rows={5}
              value={text}
              maxLength={1600}
              onChange={(e) => {
                setText(e.target.value)
                mark(true)
                warn('')
              }}
              placeholder="一行一步，或点击「采用建议清单」"
            />
          </label>
          <small className="ws-muted">
            {steps.length} / 12 条 · 每条最多 120 字，不重复。建议只追加新步骤。
          </small>
          {error && <p role="alert">{error}</p>}
          <div className="ws-row">
            <button
              className="ws-primary"
              disabled={!name.trim() || !note.trim() || !steps.length || (!dirty && !!active)}
              onClick={save}
            >
              保存复盘
            </button>
            {dirty && (
              <button className="ws-btn" onClick={reset}>
                放弃更改
              </button>
            )}
            {dirty && <small>保存或放弃更改后可切换交付。</small>}
          </div>
          <p className="ws-muted">保存只写入本公司。复盘存档后，可预览并转交到部门流程或知识库。</p>
        </section>
      )}
      {!dirty && active && row.approved && (
        <Report entry={active} key={active.id} share={props.share} notify={props.notify} />
      )}
      {all.length > 0 && (
        <details className="ws-card m26-past">
          <summary>复盘记录 · {all.length} 份</summary>
          {all.map((item) => (
            <article key={item.id}>
              <small>
                CEO · {label({ ...row, version: item.version })} · {stamp(item.at)}
              </small>
              <h4>{item.name}</h4>
              <pre>{item.note}</pre>
              <ol>
                {item.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </article>
          ))}
        </details>
      )}
    </div>
  )
}

export default function M26Panel(props: ModuleProps) {
  const { c, seed, navigate } = props
  const rows = useMemo(() => deliveries(c), [c])
  const [id, set] = useState(() => {
    if (seed?.name === '任务编号' || seed?.name === '项目编号')
      return rows.some(
        (d) => d.id === seed.text && d.kind === (seed.name === '任务编号' ? 'task' : 'project'),
      )
        ? seed.text
        : ''
    return (rows.find((d) => d.approved) ?? rows[0])?.id ?? ''
  })
  const [dirty, mark] = useState(false)
  const row = rows.find((d) => d.id === id)
  const data = useMemo(() => (row ? replay(c, row) : undefined), [c, row])
  if (!rows.length)
    return (
      <div className="ws-card ws-stack m26">
        <b>
          <History size={20} />
          还没有可回放的交付
        </b>
        <p>先在团队协作中交付一单，或在项目中生成文章和封面。纯计时演示任务不进入回放。</p>
        <div>
          <button className="ws-primary" onClick={() => navigate?.(13)}>
            前往团队协作
          </button>
        </div>
      </div>
    )
  return (
    <div className="m26 ws-stack">
      <div className="m26-top ws-stack">
        <div className="ws-row m26-split">
          <b>交付记录 · {rows.length} 份</b>
          <small>按创建日期排序 · 不消耗模型预算</small>
        </div>
        <select
          aria-label="选择复盘交付"
          value={row?.id ?? ''}
          disabled={dirty}
          onChange={(e) => set(e.target.value)}
        >
          {!row && <option value="">原记录已不可用，请重新选择</option>}
          {rows.map((item) => (
            <option key={item.id} value={item.id}>
              {item.approved ? '已验收' : '待验收'} · {item.title} · {item.id.slice(-6)}
            </option>
          ))}
        </select>
        {row && (
          <div className="ws-row m26-split">
            <small>
              {label(row)} · {stamp(row.created)} 创建
            </small>
            <small>编号 {row.id}</small>
          </div>
        )}
      </div>
      {row && data && (
        <div className="m26-grid">
          <Playback key={row.id} data={data} />
          <Retrospective
            row={row}
            data={data}
            props={props}
            dirty={dirty}
            mark={mark}
            key={row.id + '-' + row.version}
          />
        </div>
      )}
    </div>
  )
}
