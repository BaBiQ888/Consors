import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CircleAlert,
  Clock3,
  LoaderCircle,
  Play,
  Square,
} from 'lucide-react'
import { activeProject, kinds, latest, runningSteps, type DeliveryProject } from '../../../../shared/domain/projects/deliveryProject'
import {
  previewExecution,
  stepReady,
  retryExecution,
  runExecution,
  type ExecutionResult,
  type ExecutionConcurrency,
  type ExecutionEngine,
} from '../application/execution'
import { trace } from '../../quality/application/trace'
import type { ModuleProps } from '../../platform/application/workspace'

const labels = {
  pending: '待执行',
  returned: '待返工',
  failed: '未交付',
  stopped: '已停止',
  stale: '需重算',
  review: '待审批',
  approved: '已批准',
}

export default function M64Panel(props: ModuleProps) {
  const project = activeProject(props.c)
  if (!project)
    return (
      <section className="m64 ws-card ws-stack">
        <h3>先准备一份排期</h3>
        <p className="ws-muted">选择资料、执行人和前置任务后，在这里核对授权并启动执行。</p>
        <div>
          <button className="ws-primary" onClick={() => props.navigate?.(63)}>
            前往项目排期
          </button>
        </div>
      </section>
    )
  return <Batch key={props.c.id + '_' + project.id} {...props} project={project} />
}

function Batch({
  c,
  project: p,
  canWrite,
  model,
  mutate,
  navigate,
  openBudget,
}: ModuleProps & { project: DeliveryProject }) {
  const [engine, mode] = useState<ExecutionEngine>('local')
  const [concurrency, limit] = useState<ExecutionConcurrency>(3)
  const [permission, grant] = useState('')
  const [retry, confirm] = useState('')
  const [message, warn] = useState('')
  const [result, show] = useState<ExecutionResult>()
  const [busy, mark] = useState(false)
  const running = runningSteps(p)
  const live = useRef<AbortController | null>(null)
  const { signature, queue, owners, left, error } = previewExecution(c, p, engine, concurrency)
  const paid = engine === 'model'
  const checkOld = paid && retryExecution(p)
  const blocked = busy || !queue.length || !!error || (paid && !model)
  const approved = permission === signature && (!checkOld || retry === signature)
  const count = p.steps.length - queue.length
  const titles = (ids: string[]) =>
    ids.map((id) => p.steps.find((s) => s.id === id)?.title).join('、')
  useLayoutEffect(() => {
    grant('')
    confirm('')
  }, [signature])
  useLayoutEffect(
    () => () => {
      const controller = live.current
      live.current = null
      controller?.abort()
    },
    [],
  )
  async function start() {
    if (!approved || blocked || live.current) return
    const ctrl = new AbortController()
    live.current = ctrl
    const start = Date.now()
    grant('')
    confirm('')
    mark(true)
    show(undefined)
    warn('')
    let status: ExecutionResult['status'] = 'failed'
    try {
      const batch = await runExecution(c, {
        approved: true,
        engine,
        concurrency,
        model,
        mutate,
        canWrite,
        signal: ctrl.signal,
        retryConfirmed: retry === signature,
      })
      status = batch.status
      if (live.current === ctrl) show(batch)
    } catch (e) {
      if (ctrl.signal.aborted) status = 'stopped'
      if (live.current === ctrl)
        warn(e instanceof Error ? e.message : '执行中断，请核对项目后再试。')
    } finally {
      trace(c.id, {
        module: 64,
        step: paid ? '模型批次执行' : '本地批次执行',
        run: p.id,
        status,
        start,
        end: Math.max(start, Date.now()),
      })
      if (live.current === ctrl) {
        live.current = null
        mark(false)
      }
    }
  }
  const follow = !busy && count > 0
  const next = (
    <button className="ws-primary" onClick={() => navigate?.(65)}>
      前往版本审批 <ArrowRight size={15} />
    </button>
  )
  return (
    <div className="m64 ws-stack">
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <h3>交稿进度</h3>
          <strong className="m64-count">
            {count} / {p.steps.length}
          </strong>
          {follow && <div className="m64-push">{next}</div>}
        </div>
        <div
          className="m64-meter"
          aria-label="已交稿任务"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={p.steps.length}
          aria-valuenow={count}
        >
          {p.steps.map((s) => (
            <i key={s.id} data-phase={running.has(s.id) ? 'live' : p.states[s.id].phase} />
          ))}
        </div>
        <div role="status" className="ws-muted">
          {busy
            ? '正在执行 ' + running.size + ' 项。离开页面将停止本批，已保存的成果会保留。'
            : result
              ? (result.status === 'done'
                  ? '本批完成'
                  : result.status === 'stopped'
                    ? '已停止'
                    : '本批未全部交付') +
                ' · 新交稿 ' +
                result.completed +
                ' 项 · 同时执行最多 ' +
                result.peak +
                ' 项 · 发起模型请求 ' +
                result.calls +
                ' 次'
              : queue.length
                ? '前置任务交稿后，后续任务即可开始。同一员工一次办理一项。'
                : '所有任务已有当前版本，审批后可以打包。'}
        </div>
        {queue.length > 0 && (
          <>
            <div className="m64-settings">
              <label>
                执行方式
                <select
                  aria-label="执行方式"
                  disabled={busy}
                  value={engine}
                  onChange={(e) => mode(e.target.value as ExecutionEngine)}
                >
                  <option value="local">本地规则 · 无模型费用</option>
                  <option value="model" disabled={!model}>
                    员工模型{model ? ' · 可能收费' : ' · 未连接'}
                  </option>
                </select>
              </label>
              <label>
                同时执行人数
                <select
                  aria-label="同时执行人数"
                  disabled={busy}
                  value={concurrency}
                  onChange={(e) => limit(Number(e.target.value) as ExecutionConcurrency)}
                >
                  {[1, 2, 3].map((n) => (
                    <option value={n} key={n}>
                      {n === 1 ? '1 人 · 串行' : n + ' 人 · 并行'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {!busy && (
              <>
                <p className="ws-muted">
                  {paid
                    ? '本批最多发送 ' +
                      queue.length +
                      ' 次模型请求，当前剩余 ' +
                      left +
                      ' 次。服务端还会按预算核对每次费用。'
                    : '按任务类型摘录原句与行号，汇编前置成果。没有匹配内容时暂停该分支，其他任务继续。'}
                </p>
                <details className="m64-source">
                  <summary>
                    <BookOpen size={15} /> 核对资料与授权范围 · {p.source.length} 字
                  </summary>
                  <p>{p.goal}</p>
                  <pre>{p.source}</pre>
                  {paid && (
                    <p>
                      模型会收到该员工的岗位和工作说明、项目目标、逐行编号的原文、当前任务要求、对应返工意见及直接前置成果。新交稿也会随依赖发送。
                    </p>
                  )}
                </details>
                {paid && (
                  <div className="m64-model">
                    {owners.map((o) => (
                      <p key={o.id}>
                        {o.name} · {o.route || '模型不可用'}
                      </p>
                    ))}
                    <button className="ws-btn" onClick={openBudget}>
                      核对预算与回执
                    </button>
                  </div>
                )}
                {!!error && (
                  <p className="ws-alert" role="alert">
                    {error}
                  </p>
                )}
                {checkOld && (
                  <label className="m64-check">
                    <input
                      type="checkbox"
                      aria-label="核对先前请求"
                      disabled={blocked}
                      checked={retry === signature}
                      onChange={(e) => {
                        confirm(e.target.checked ? signature : '')
                        grant('')
                      }}
                    />
                    已核对先前模型请求与费用，确认允许再次发送
                  </label>
                )}
                <div className="ws-row">
                  <label className="m64-check">
                    <input
                      aria-label="授权本批执行"
                      type="checkbox"
                      disabled={blocked || (checkOld && retry !== signature)}
                      checked={approved}
                      onChange={(e) => grant(e.target.checked ? signature : '')}
                    />
                    仅允许{owners.map((o) => o.name).join('、')}使用{paid ? '所列模型' : '本地规则'}
                    处理本批 {queue.length} 项任务
                  </label>
                  <button className="ws-primary" disabled={!approved || blocked} onClick={start}>
                    <Play size={15} /> 开始执行
                  </button>
                </div>
              </>
            )}
            {busy && (
              <div>
                <button className="ws-btn" onClick={() => live.current?.abort()}>
                  <Square size={15} /> 停止本批
                </button>
              </div>
            )}
          </>
        )}
        {message && (
          <p role="alert" className="ws-alert">
            {message}
          </p>
        )}
      </section>
      <section className="m64-tasks" aria-label="任务与交稿">
        {p.steps.map((s, i) => {
          const state = p.states[s.id]
          const version = latest(p, s.id)
          const waiting = s.deps.filter((id) => !stepReady(p, id))
          const done = stepReady(p, s.id)
          const active = running.has(s.id)
          const Icon = active
            ? LoaderCircle
            : done
              ? CheckCircle2
              : state.phase === 'failed'
                ? CircleAlert
                : Clock3
          const status = active ? '执行中' : waiting.length ? '等前置交稿' : labels[state.phase]
          return (
            <article
              className="ws-card ws-stack"
              key={s.id}
              data-phase={active ? 'live' : state.phase}
            >
              <div className="m64-head">
                <span>{String(i + 1).padStart(2, '0')}</span>
                <h4>{s.title}</h4>
                <b>
                  <Icon size={14} />
                  {status}
                </b>
              </div>
              <div className="m64-meta">
                {p.names[s.owner]} · {kinds[s.kind]}
                {version ? ' · v' + version.number : ''}
              </div>
              <p>{s.prompt}</p>
              {s.deps.length > 0 && (
                <small>
                  {waiting.length ? '等待 ' + titles(waiting) : '依据 ' + titles(s.deps)}
                </small>
              )}
              {!active && state.note && <p className="m64-note">{state.note}</p>}
              {version && (
                <details>
                  <summary>
                    {done ? '查看交稿' : '查看旧稿'} · v{version.number}
                  </summary>
                  <pre>{version.body}</pre>
                </details>
              )}
            </article>
          )
        })}
      </section>
      <div className="ws-row">
        <button className="ws-btn" disabled={busy} onClick={() => navigate?.(63)}>
          返回项目排期
        </button>
        <button className="ws-btn" disabled={busy} onClick={() => navigate?.(67)}>
          查看项目回放
        </button>
      </div>
    </div>
  )
}
