import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Cloud, Download, RefreshCw, Upload } from 'lucide-react'
import type { ModuleProps } from '../application/workspace'
import {
  cloudToken,
  cloudPost,
  CloudError,
  currentSession,
  setSession,
  type CloudSession,
} from '../application/cloud'
import {
  active,
  choices,
  download,
  issue,
  jobId,
  newDraft,
  sample,
  statusLabels,
  type Draft,
  type Job,
} from '../application/cloudTasks'

const time = (n: number) => new Date(n).toLocaleString('zh-CN', { hour12: false })

export default function M40Panel(props: ModuleProps) {
  const [lost, expired] = useState(false)
  const user = currentSession()
  if (!cloudToken() || !user || lost) {
    return (
      <section className="ws-card ws-stack">
        <h3 className="ws-row">
          <Cloud size={19} /> 云端任务需要登录
        </h3>
        <p>
          {lost
            ? '本次登录已失效，请重新登录。'
            : cloudToken()
              ? '请在云端同步中登录本账号。'
              : '请在常开的电脑或服务器上进入运行包目录，执行 make cloud，再打开站点登录。'}
        </p>
        <p className="ws-muted">
          任务在你连接的主机执行。若想让当前电脑关机后仍能交稿，请连接另一台保持在线的主机。仅从网页打开的离线版不能提交。
        </p>
        {props.seed && props.seed.name !== '消息定位' && (
          <p>资料尚未上传。登录后请从原模块重新转交。</p>
        )}
        <div>
          <button className="ws-primary" onClick={() => props.navigate?.(22)}>
            前往云端同步 <ArrowRight size={15} />
          </button>
        </div>
      </section>
    )
  }
  return (
    <Queue key={props.c.id + user.session} {...props} user={user} expire={() => expired(true)} />
  )
}

function Queue({
  user,
  expire,
  seed,
  canWrite,
  share,
  navigate,
}: ModuleProps & { user: CloudSession; expire: () => void }) {
  const [draft, write] = useState(() => newDraft(seed))
  const [consent, allow] = useState('')
  const [sent, submitted] = useState('')
  const [jobs, list] = useState<Job[]>([])
  const [current, pick] = useState<Job>()
  const [busy, wait] = useState(false)
  const [message, info] = useState('')
  const [error, warn] = useState('')
  const [confirm, ask] = useState('')
  const [composer, compose] = useState(seed?.name !== '消息定位')
  const pending = useRef<{ ctrl: AbortController; background: boolean } | null>(null)
  const alive = useRef(true)
  const draftError = issue(draft)
  const pendingJobs = jobs.some(active)
  const update = (value: Partial<Draft>) => {
    write({ ...draft, ...value, id: jobId() })
    allow('')
    warn('')
    info('')
  }
  const forget = () => {
    if (currentSession()?.session === user.session) setSession()
    if (alive.current) expire()
  }
  function verify() {
    if (currentSession()?.session !== user.session)
      throw new CloudError('登录已失效，请重新登录。', 401)
  }
  async function protect(work: (signal: AbortSignal) => Promise<void>, background = false) {
    if (!alive.current) return
    if (pending.current) {
      if (background || !pending.current.background) return
      pending.current.ctrl.abort()
    }
    const ctrl = new AbortController()
    pending.current = { ctrl, background }
    if (!background) {
      wait(true)
      info('')
      warn('')
    }
    try {
      verify()
      await work(AbortSignal.any([ctrl.signal, AbortSignal.timeout(15000)]))
    } catch (e) {
      if (!alive.current || ctrl.signal.aborted) return
      if (e instanceof CloudError && e.status === 401) forget()
      else if (!background)
        warn(
          e instanceof CloudError && e.status === 0
            ? '未收到站点确认。请先刷新任务核对，保留原表单重试会沿用相同编号。'
            : (e as Error).message,
        )
    } finally {
      if (ctrl === pending.current?.ctrl) {
        pending.current = null
        if (alive.current && !background) wait(false)
      }
    }
  }
  async function post<T>(cmd: object, signal: AbortSignal) {
    verify()
    const result = await cloudPost<T>({ action: 'jobs', session: user.session, ...cmd }, signal)
    signal.throwIfAborted()
    verify()
    return result
  }
  async function fetchJob(id: string, signal: AbortSignal) {
    const { job } = await post<{ job: Job }>({ op: 'get', id }, signal)
    if (job.id !== id) throw Error('任务编号已变化，请刷新核对。')
    return job
  }
  async function reload(signal: AbortSignal, id?: string) {
    const { items } = await post<{ items: Job[] }>({ op: 'list' }, signal)
    list(items)
    const next = id ? items.find((x) => x.id === id) : items[0]
    if (id && !next) {
      pick(undefined)
      warn('该任务已删除或不可访问。')
      return
    }
    if (!next || next.status !== 'done') pick(next)
    else if (current?.id !== next.id || !current.body) pick(await fetchJob(next.id, signal))
  }
  useLayoutEffect(() => {
    alive.current = true
    const timer = setTimeout(
      () => {
        pending.current?.ctrl.abort()
        forget()
      },
      Math.min(2147483647, Math.max(0, user.expires - Date.now())),
    )
    return () => {
      alive.current = false
      pending.current?.ctrl.abort()
      pending.current = null
      clearTimeout(timer)
    }
  }, [])
  useEffect(() => {
    void protect((signal) => reload(signal, seed?.name === '消息定位' ? seed.text : undefined))
  }, [])
  useEffect(() => {
    if (!pendingJobs || confirm) return
    const timer = setInterval(() => {
      if (!document.hidden) void protect((signal) => reload(signal, current?.id), true)
    }, 2500)
    return () => clearInterval(timer)
  }, [pendingJobs, current?.id, current?.body, confirm])
  function writable() {
    if (canWrite && !canWrite()) throw Error('当前页面不能保存，请载入最新工作区再继续。')
  }
  function saveJob(job: Job) {
    pick(job)
    list((old) => [job, ...old.filter((r) => r.id !== job.id)])
    window.dispatchEvent(new Event('consors:inbox'))
  }
  function send() {
    if (consent !== draft.id || sent === draft.id || draftError) return
    void protect(async (signal) => {
      allow('')
      ask('')
      writable()
      const { job } = await post<{ job: Job }>({ op: 'create', ...draft, confirmed: true }, signal)
      if (job.id !== draft.id) throw Error('收到不同任务编号，请先刷新任务。')
      saveJob(job)
      submitted(job.id)
      compose(false)
      info('已确认接单 · ' + job.id.slice(-8) + '。可关闭页面，执行主机需保持在线。')
    })
  }
  const operation = current && active(current) ? 'stop' : 'delete'
  const actionName = operation === 'stop' ? '停止任务' : '删除记录'
  const acknowledged = current && confirm === current.id + operation
  function modify(job: Job) {
    if (!acknowledged) return ask(job.id + operation)
    void protect(async (signal) => {
      ask('')
      writable()
      const reply = await post<{ job?: Job; deleted?: boolean }>(
        { op: operation, id: job.id, confirmed: true },
        signal,
      )
      if (operation === 'stop' && reply.job?.id === job.id) saveJob(reply.job)
      if (operation === 'delete' && reply.deleted) {
        list((old) => old.filter((x) => x.id !== job.id))
        pick(undefined)
        window.dispatchEvent(new Event('consors:inbox'))
      }
      info(
        operation === 'stop'
          ? '已停止，待处理原文已移除。'
          : '已删除本次云端记录。已转交或下载的副本仍会保留。',
      )
    })
  }
  function output(job: Job, target: number) {
    void protect(async (signal) => {
      writable()
      const fresh = await fetchJob(job.id, signal)
      writable()
      if (!fresh.body || fresh.status !== 'done' || fresh.body !== job.body)
        throw Error('交付内容已变化，请刷新。')
      if (!target) download(fresh)
      else if (target === 41 && fresh.workspaceRef)
        share(41, fresh.title, fresh.body, undefined, fresh.workspaceRef)
      else share(target, fresh.title, fresh.body)
    })
  }
  return (
    <div className="m40 ws-stack" aria-busy={busy}>
      <div className="ws-card ws-stack">
        <div className="ws-row">
          <Cloud size={20} />
          <b>
            {user.username} · {location.host}
          </b>
          <button className="ws-btn m40-right" onClick={() => navigate?.(22)}>
            登录设备
          </button>
          <button
            className="ws-btn"
            disabled={busy}
            onClick={() => {
              ask('')
              void protect((signal) => reload(signal, current?.id))
            }}
          >
            <RefreshCw size={15} />
            刷新任务
          </button>
        </div>
        <p className="ws-muted">
          在执行主机用 Pi
          整理已授权的文字，按原文行号给出要点、行动和风险。关闭客户端后，主机仍需保持在线。换设备请登录同一站点和账号。
        </p>
        <div className="ws-row">
          <button
            className="ws-btn"
            aria-pressed={composer}
            onClick={() => {
              compose(true)
              ask('')
            }}
          >
            提交任务
          </button>
          <button className="ws-btn" aria-pressed={!composer} onClick={() => compose(false)}>
            云端记录 · {jobs.length}
          </button>
          <small className="ws-muted">{jobs.filter(active).length} 条待处理 · 账号内共用</small>
        </div>
      </div>
      {message && (
        <p role="status" className="m40-note">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="m40-error">
          {error}
        </p>
      )}
      {composer ? (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>授权本次资料</h3>
            {!draft.text && !draft.workspaceRef && (
              <button
                className="ws-btn m40-right"
                disabled={busy}
                onClick={() => {
                  write(sample())
                  allow('')
                  warn('')
                  info('')
                }}
              >
                载入云端示例
              </button>
            )}
            {(draft.text || draft.workspaceRef) && (
              <button
                className="ws-btn m40-right"
                disabled={busy}
                onClick={() => {
                  write(newDraft())
                  allow('')
                  warn('')
                  info('')
                }}
              >
                清空本单
              </button>
            )}
          </div>
          {draft.workspaceRef && (
            <p className="m40-note">
              关联协作单 · {draft.workspaceRef.id.slice(-8)} v{draft.workspaceRef.version}
              。材料为独立副本，提交后不随工作单撤销。交稿时须重新核对权限和版本。
            </p>
          )}
          <label className="ws-field">
            任务标题
            <input
              aria-label="云端任务标题"
              value={draft.title}
              disabled={busy}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <label className="ws-field">
            提取目标
            <input
              aria-label="云端任务目标"
              value={draft.goal}
              disabled={busy}
              onChange={(e) => update({ goal: e.target.value })}
            />
          </label>
          <label className="ws-field">
            原文 · {draft.text.length} / 12000 字
            <textarea
              aria-label="云端任务原文"
              rows={7}
              value={draft.text}
              disabled={busy}
              onChange={(e) => update({ text: e.target.value })}
              placeholder="只填写本次允许同步站处理的材料，不要粘贴密钥或个人凭据。"
            />
          </label>
          <label className="ws-row">
            开始时间
            <select
              aria-label="执行时间"
              disabled={busy}
              value={draft.delay}
              onChange={(e) => update({ delay: Number(e.target.value) })}
            >
              {choices.map(([n, label]) => (
                <option key={n} value={n}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <p className="ws-muted">
            确认后立即上传标题、目标和原文，延时从站点接单起算。管理员可以读取站点数据。原文在任务结束时清除，交付稿含摘录。无外部模型、工具或付费请求。
          </p>
          <label>
            <input
              aria-label="授权云端任务"
              type="checkbox"
              checked={consent === draft.id}
              disabled={busy || !!draftError || draft.id === sent}
              onChange={(e) => allow(e.target.checked ? draft.id : '')}
            />
            仅授权 {location.host} 为账号 {user.username} 处理一次上述材料
          </label>
          <div className="ws-row">
            <button
              className="ws-primary"
              disabled={busy || !!draftError || consent !== draft.id || sent === draft.id}
              onClick={send}
            >
              <Upload size={15} />
              确认提交到云端
            </button>
            <small className="ws-muted">
              {draftError ||
                (sent === draft.id
                  ? '本单已接收，修改内容后才可另行提交。'
                  : '任务尾号 ' + draft.id.slice(-8))}
            </small>
          </div>
        </section>
      ) : (
        <section className="ws-stack">
          {jobs.length === 0 ? (
            <p className="ws-card">当前账号还没有任务。可先载入云端示例。</p>
          ) : (
            <div className="m40-grid">
              <div className="m40-list" aria-label="云端任务列表">
                {jobs.map((job) => (
                  <button
                    className="ws-btn"
                    key={job.id}
                    aria-pressed={job.id === current?.id}
                    disabled={busy}
                    onClick={() => {
                      ask('')
                      void protect(async (signal) => pick(await fetchJob(job.id, signal)))
                    }}
                  >
                    <span>{job.title}</span>
                    <small>
                      {statusLabels[job.status]} · {job.id.slice(-8)}
                    </small>
                  </button>
                ))}
              </div>
              {current ? (
                <article className="ws-card ws-stack">
                  <div className="ws-row">
                    <b>{current.title}</b>
                    <small className="m40-label">{statusLabels[current.status]}</small>
                  </div>
                  <p>{current.goal}</p>
                  <div className="ws-muted">
                    任务尾号 {current.id.slice(-8)} · 原文 {current.size} 字<br />
                    预计开始 {time(current.due)}
                    <br />
                    状态更新 {time(current.updated)}
                  </div>
                  {current.workspaceRef && (
                    <p className="ws-muted">
                      协作单 {current.workspaceRef.id.slice(-8)} v{current.workspaceRef.version}
                    </p>
                  )}
                  {current.status === 'failed' && (
                    <p className="m40-error">
                      未提取到可用简报。请核对原文是否有完整句子，必要时精简并重新授权。
                    </p>
                  )}
                  {current.body && (
                    <>
                      <pre className="m40-output">{current.body}</pre>
                      <div className="ws-row">
                        <button
                          className="ws-primary"
                          disabled={busy}
                          onClick={() => output(current, 41)}
                        >
                          转交多人协作 <ArrowRight size={15} />
                        </button>
                        <button
                          className="ws-btn"
                          disabled={busy}
                          onClick={() => output(current, 18)}
                        >
                          转交专业办公
                        </button>
                        <button
                          className="ws-btn"
                          disabled={busy}
                          onClick={() => output(current, 0)}
                        >
                          <Download size={14} />
                          下载 Markdown
                        </button>
                      </div>
                    </>
                  )}
                  <div className="ws-row">
                    {acknowledged && (
                      <span>
                        {operation === 'stop' ? '停止后清除待处理原文。' : '删除后无法从站点恢复。'}
                      </span>
                    )}
                    <button
                      className="ws-btn m40-delete"
                      disabled={busy}
                      onClick={() => modify(current)}
                    >
                      {acknowledged ? '确认' + actionName : actionName}
                    </button>
                    {acknowledged && (
                      <button className="ws-btn" onClick={() => ask('')}>
                        取消
                      </button>
                    )}
                  </div>
                </article>
              ) : (
                <p>请选择任务查看详情。</p>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
