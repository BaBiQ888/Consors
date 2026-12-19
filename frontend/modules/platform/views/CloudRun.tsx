import { useEffect, useRef, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { cloudPost } from '../application/cloud'

type Snapshot = { id: string; name: string; version: number }
type Result = {
  version: number
  status: 'queued' | 'done' | 'cancelled'
  due: number
  finished?: number
  report?: string
}
type Action = 'queue' | 'status' | 'cancel'

export default function CloudRun({
  session,
  items,
  canWrite,
}: {
  session: string
  items: readonly Snapshot[]
  canWrite?: () => boolean
}) {
  const [selected, choose] = useState('')
  const [delay, schedule] = useState(0)
  const [state, display] = useState<{ key: string; job?: Result; error?: string; busy?: boolean }>({
    key: '',
  })
  const active = items.find((i) => i.id === selected) || items[0]
  const key = active ? active.id + '-' + active.version : ''
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [key])
  if (!active) return null
  const { job, busy, error } =
    state.key === key ? state : { job: undefined, busy: false, error: '' }
  async function send(op: Action) {
    if (op !== 'status' && canWrite && !canWrite()) {
      display({ key, job, error: '本页存档只读，请在可编辑页面管理巡检。' })
      return
    }
    controller.current?.abort()
    const request = (controller.current = new AbortController())
    display({ key, job, busy: true })
    try {
      const res = await cloudPost<{ job: Result | null }>(
        { action: 'inspection', op, session, id: active.id, version: active.version, delay },
        request.signal,
      )
      if (!request.signal.aborted)
        display({
          key,
          job: res.job ?? undefined,
          error: res.job ? '' : '这个版本还没有巡检记录。',
        })
    } catch (e) {
      if (!request.signal.aborted) display({ key, job, error: (e as Error).message })
    }
  }
  const waiting = job?.status === 'queued'
  return (
    <section className="ws-card ws-stack" aria-label="云端巡检">
      <div className="ws-row">
        <CalendarClock size={19} />
        <h3>云端巡检</h3>
      </div>
      <p>
        按所选快照统计交付、待验收和异常任务，生成一份跟进清单。可关页，服务重启后补跑。每个版本只生成一份，无模型费用。
      </p>
      <div className="ws-row">
        <select
          aria-label="巡检公司与版本"
          value={active.id}
          onChange={(e) => choose(e.target.value)}
        >
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · v{i.version}
            </option>
          ))}
        </select>
        <select
          aria-label="巡检时间"
          value={delay}
          onChange={(e) => schedule(Number(e.target.value))}
        >
          <option value="0">立即执行</option>
          <option value="60">1 分钟后</option>
          <option value="3600">1 小时后</option>
        </select>
        <button
          className="ws-btn"
          disabled={busy || waiting || job?.status === 'done'}
          onClick={() => send('queue')}
        >
          安排巡检
        </button>
        <button className="ws-btn" disabled={busy} onClick={() => send('status')}>
          查看巡检结果
        </button>
        {waiting && (
          <button className="ws-btn" disabled={busy} onClick={() => send('cancel')}>
            撤销巡检
          </button>
        )}
      </div>
      <div aria-live="polite">
        {busy
          ? '正在联系服务…'
          : error ||
            (job &&
              (waiting ? (
                '预计 ' +
                new Date(job.due).toLocaleString('zh-CN', { hour12: false }) +
                ' 运行，稍后点击「查看巡检结果」。'
              ) : job.status === 'cancelled' ? (
                '已撤销本次巡检。'
              ) : (
                <pre>{job.report}</pre>
              )))}
      </div>
    </section>
  )
}
