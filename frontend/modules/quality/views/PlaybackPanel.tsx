import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Download,
  History,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Split,
} from 'lucide-react'
import { activeProject, type DeliveryProject } from '../../../../shared/domain/projects/deliveryProject'
import { cause67, duration67, events67, phases67, replay67, report67, type ReplayRow } from '../application/playback'
import type { ModuleProps } from '../../platform/application/workspace'

type ProjectProps = { project: DeliveryProject; navigate: ModuleProps['navigate'] }

const stamp = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
const authors = { manual: '人工', local: '本地规则', model: '模型' }

function download(project: DeliveryProject) {
  const url = URL.createObjectURL(new Blob([report67(project)], { type: 'application/json' }))
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = '项目回放-脱敏复盘.json'
    link.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

function Numbers({ summary: s }: { summary: ReturnType<typeof replay67>['summary'] }) {
  return (
    <section className="m67-metrics" aria-label="截至当前事件">
      <div>
        <small>首次打包用时</small>
        <strong>{duration67(s.deliveryMs)}</strong>
        <span>{s.exports ? '已导出 ' + s.exports + ' 次' : '尚未导出'}</span>
      </div>
      <div>
        <small>一次通过率</small>
        <strong>
          {s.firstPassRate === null ? '—' : Math.round(s.firstPassRate * 1000) / 10 + '%'}
        </strong>
        <span>
          {s.reviewed ? '首版通过 ' + s.firstPass + ' / ' + s.reviewed + ' 项' : '尚无审批结果'}
        </span>
      </div>
      <div>
        <small>退回次数</small>
        <strong>{s.returns}</strong>
        <span>
          失效 {s.invalidations} 次 · {s.affected} 项
        </span>
      </div>
      <div>
        <small>并行峰值</small>
        <strong>{s.peakParallel ?? '—'}</strong>
        <span>{s.attempts ? '累计启动 ' + s.attempts + ' 次' : '尚未执行'}</span>
      </div>
    </section>
  )
}

function Lane({ row, total, step }: { row: ReplayRow; total: number; step: number }) {
  return (
    <div className="m67-lane" aria-hidden="true">
      {row.marks.map(({ step: from, phase }, i) => {
        const through = (row.marks[i + 1]?.step ?? step + 1) - 1
        return (
          <span
            key={from}
            data-phase={phase}
            style={{
              left: ((from - 1) / total) * 100 + '%',
              width: ((through - from + 1) / total) * 100 + '%',
            }}
            title={
              phases67[phase] + ' · 第 ' + from + (from === through ? '' : '–' + through) + ' 条'
            }
          />
        )
      })}
      <i style={{ left: ((step - 0.5) / total) * 100 + '%' }} />
    </div>
  )
}

function Board({
  project,
  frame,
}: {
  project: DeliveryProject
  frame: ReturnType<typeof replay67>
}) {
  const { step, total, rows, summary } = frame
  const active = project.events[step - 1].step
  return (
    <section className="m67-board" aria-label="任务进度">
      <div className="m67-head">
        <h3>任务进度</h3>
        <span>
          已通过 {summary.approved} / {summary.tasks} 项
        </span>
      </div>
      {rows.map((row, i) => {
        const task = project.steps[i]
        return (
          <div className="m67-row" key={row.id} data-highlight={active === row.id}>
            <div>
              <b>{task.title}</b>
              <small>
                {project.names[task.owner] || '未记录员工'}
                {row.version ? ' · v' + row.version : ''}
              </small>
            </div>
            <Lane row={row} total={total} step={step} />
            <span className="m67-tag" data-phase={row.phase}>
              {phases67[row.phase]}
            </span>
          </div>
        )
      })}
      <div className="m67-key">
        <span data-phase="running">执行</span>
        <span data-phase="review">待审批</span>
        <span data-phase="approved">通过</span>
        <span data-phase="stale">退回或失效</span>
        <span data-phase="failed">失败或停止</span>
      </div>
      <p className="ws-muted">
        横轴按事件顺序等距排列，色带表示任务状态。任务和负责人按最终排期展示。
      </p>
    </section>
  )
}

function Next({ project, navigate }: ProjectProps) {
  const phases = project.steps.map((s) => project.states[s.id].phase)
  const next = phases.some((x) => x !== 'approved' && x !== 'review')
    ? 64
    : phases.includes('review')
      ? 65
      : 66
  const exported = project.events.at(-1)?.type === 'export'
  return (
    <div className="ws-row m67-next">
      <div>
        <b>{exported ? '已生成交付包' : '按项目最新状态继续'}</b>
        <p className="ws-muted">要复用分工，回到排期页点「复制为新项目」。</p>
      </div>
      <button className="ws-btn" onClick={() => navigate?.(63)}>
        返回项目排期
      </button>
      <button className="ws-primary" onClick={() => navigate?.(next)}>
        {next === 64 ? '前往并行执行' : next === 65 ? '前往版本审批' : '前往交付打包'}
        <ArrowRight size={15} />
      </button>
    </div>
  )
}

function Player({ project, navigate }: ProjectProps) {
  const { events } = project
  const [cursor, seek] = useState(events.length)
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [error, warn] = useState('')
  const frame = useMemo(() => replay67(project, cursor), [project, cursor])
  const { total, step, summary } = frame
  const event = events[step - 1]
  const cause = cause67(project, step)
  const current = project.steps.find((s) => s.id === event.step)
  const last = step === total
  const problems = useMemo(
    () =>
      events.flatMap((e, i) =>
        ['return', 'invalidate', 'fail', 'stop'].includes(e.type) ? [i + 1] : [],
      ),
    [events],
  )
  const problem = problems.find((i) => i > step) ?? problems.find((i) => i < step)
  const choices = useMemo(
    () =>
      events.map((e, i) => {
        const item = project.steps.find((s) => s.id === e.step)
        return (
          <option key={i} value={i + 1}>
            {i + 1}. {events67[e.type]}
            {item ? ' · ' + item.title : ''}
            {e.version ? ' v' + e.version : ''}
          </option>
        )
      }),
    [events, project.steps],
  )
  useEffect(() => {
    if (!playing || last) return
    const timer = window.setTimeout(() => {
      if (step + 1 >= total) play(false)
      seek(step + 1)
    }, 1000 / speed)
    return () => window.clearTimeout(timer)
  }, [playing, step, total, last, speed])
  function jump(target: number) {
    play(false)
    seek(target)
  }
  function toggle() {
    if (last) seek(1)
    play(!playing)
  }
  return (
    <div className="m67 ws-stack">
      <section className="m67-player" aria-label="事件回放">
        <div className="m67-head">
          <span>
            <History size={16} />
            {last ? '最新记录' : playing ? '回放中' : '已暂停'} · {step} / {total}
          </span>
          <time dateTime={new Date(event.at).toISOString()}>{stamp.format(event.at)}</time>
        </div>
        <h3>
          {events67[event.type]}
          {current ? ' · ' + current.title : ' · ' + project.title}
        </h3>
        <p>
          {current
            ? [
                project.names[current.owner],
                event.version ? 'v' + event.version : '',
                event.engine ? authors[event.engine] : '',
              ]
                .filter(Boolean)
                .join(' · ')
            : project.steps.length + ' 项任务'}
          {event.note ? ' · ' + event.note : ''}
        </p>
        {cause && (
          <button className="m67-cause" onClick={() => jump(cause.step)}>
            <RotateCcw size={14} />
            <span>
              查看原因 · 第 {cause.step} 条 · {cause.title}
            </span>
          </button>
        )}
        <input
          aria-label="回放进度"
          type="range"
          min={1}
          max={total}
          step={1}
          value={step}
          aria-valuetext={'第 ' + step + ' 条，共 ' + total + ' 条，' + events67[event.type]}
          disabled={total < 2}
          onChange={(e) => jump(Number(e.target.value))}
        />
        <div className="m67-controls">
          <button className="m67-play" onClick={toggle} disabled={total < 2}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
            {playing ? '暂停回放' : '播放回放'}
          </button>
          <button
            aria-label="跳到开头"
            title="跳到开头"
            disabled={step === 1}
            onClick={() => jump(1)}
          >
            <SkipBack size={16} />
          </button>
          <button
            aria-label="上一步"
            title="上一步"
            disabled={step === 1}
            onClick={() => jump(step - 1)}
          >
            <ChevronLeft size={19} />
          </button>
          <button aria-label="下一步" title="下一步" disabled={last} onClick={() => jump(step + 1)}>
            <ChevronRight size={19} />
          </button>
          <button
            aria-label="回到最新"
            title="回到最新"
            disabled={last}
            onClick={() => jump(total)}
          >
            <SkipForward size={16} />
          </button>
          <select
            aria-label="回放速度"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            {[0.5, 1, 2, 4].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </div>
        <div className="m67-find">
          <select
            aria-label="定位项目事件"
            value={step}
            onChange={(e) => jump(Number(e.target.value))}
          >
            {choices}
          </select>
          {problem && (
            <button onClick={() => jump(problem)}>
              <Split size={14} />
              {problem > step ? '下一处异常' : '首处异常'}
            </button>
          )}
        </div>
      </section>
      <Numbers summary={summary} />
      <Board frame={frame} project={project} />
      <section className="ws-card ws-stack">
        <Next project={project} navigate={navigate} />
        <div className="m67-report ws-row">
          <small>导出涵盖全部 {total} 条事件，只保留临时编号、状态、相对时间与统计。</small>
          <button
            className="ws-btn"
            onClick={() => {
              warn('')
              try {
                download(project)
              } catch {
                warn('复盘导出失败，请核对项目记录和下载权限。')
              }
            }}
          >
            <Download size={15} />
            导出脱敏复盘
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <details className="ws-muted">
          <summary>统计口径与隐私</summary>
          <p>
            看板统计到当前事件。1×
            每秒播放一条，相同时间的事件按保存顺序回放。回放不会重新执行任务或改变审批结果。
          </p>
          <p>
            首次打包用时从立项算到首次请求下载交付包，包含等待。文件是否保存成功请在本机核对。一次通过率按已有审批结果的任务计算，只有第一次审批就通过
            v1 才计入。退回按次数统计，下游失效按次数和不同任务数分别统计。
          </p>
          <p>
            并行峰值为同一时刻已经启动且尚未结束的最多任务数。缺少观测值时显示「—」。复盘不包含姓名、题名、正文、意见、真实编号或绝对时间，分享前请核对统计是否可公开。
          </p>
        </details>
      </section>
    </div>
  )
}

export default function M67Panel({ c, navigate }: ModuleProps) {
  const p = activeProject(c)
  if (!p?.events.length)
    return (
      <section className="m67-empty ws-card ws-stack">
        <History size={24} />
        <h3>还没有项目记录</h3>
        <p className="ws-muted">先保存一份项目排期，再来逐步回看执行、修订、审批和交付。</p>
        <button className="ws-primary" onClick={() => navigate?.(63)}>
          <RotateCcw size={15} />
          返回项目排期
        </button>
      </section>
    )
  return <Player key={[c.id, p.id, p.rev].join('/')} project={p} navigate={navigate} />
}
