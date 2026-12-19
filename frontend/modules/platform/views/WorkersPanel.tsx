import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, RefreshCw, Server, Network, Play } from 'lucide-react'
import { currentSession, cloudToken, CloudError } from '../application/cloud'
import { enterprise, getTenant, useTenants, type Tenant } from '../../organization/hooks/enterprise'
import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace } from '../../quality/application/trace'
import { launchInput } from '../../../../shared/domain/projects/launch'
import {
  draft60,
  modes60,
  pending60,
  problem60,
  status60,
  type Draft60,
  type Job60,
  type Kind60,
  type Node60,
  type Queue60,
} from '../application/workers'
import type { ModuleProps } from '../application/workspace'

const time = (t: number) => new Date(t).toLocaleString('zh-CN', { hour12: false })
export default function M60Panel(props: ModuleProps) {
  const { tenants, tenant, select, loading, error, refresh } = useTenants()
  const account = currentSession()
  const org = tenants.find((t) => t.id === tenant)
  return (
    <div className="m60 ws-stack">
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <Network size={19} />
          <h3>组织任务队列</h3>
          {account && tenants.length > 0 && (
            <select aria-label="调度组织" value={tenant} onChange={(e) => select(e.target.value)}>
              <option value="" disabled>
                选择组织
              </option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <button className="ws-btn m60-right" onClick={() => props.navigate?.(account ? 59 : 22)}>
            {account ? '管理组织' : '前往云端同步'}
          </button>
          {account && (
            <button className="ws-btn" disabled={loading} onClick={refresh}>
              刷新权限
            </button>
          )}
        </div>
        {!cloudToken() ? (
          <p>请先启动本机服务或同步站，在「云端同步」登录后创建组织。离线页不会上传资料。</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : loading ? (
          <p role="status">正在读取组织…</p>
        ) : !org ? (
          <p>请先在组织管理创建或加入组织，然后选择派单范围。</p>
        ) : (
          <p className="ws-muted">
            任务由「{org.name}
            」的有效节点按提交顺序领取。关闭页面后继续排队。一个节点同时处理一单，租约过期后可由其他节点接管。
          </p>
        )}
        {!org && props.seed && <p>资料尚未上传。请先登录并选择组织，再核对派单内容和授权。</p>}
      </section>
      {org && account && (
        <Station
          key={[props.c.id, account.session, tenant, org.role].join('/')}
          {...props}
          org={org}
        />
      )}
    </div>
  )
}

type Receipt = { job: Job60; duplicate?: boolean }
type Registration = { node: Node60; key: string }
type Request = (
  operation: 'list' | 'submit' | 'cancel' | 'register' | 'revoke' | 'local',
  data?: object,
) => Promise<Queue60 | Receipt | Registration>
function Station({ org, seed, canWrite, c, share, navigate }: ModuleProps & { org: Tenant }) {
  const [data, update] = useState<Queue60>()
  const [draft, edit] = useState(() => draft60(seed))
  const [parent, setParent] = useState(seed?.parentRun)
  const [permission, allow] = useState('')
  const [first, approve] = useState('')
  const [nodeName, setName] = useState('')
  const [credential, show] = useState<Registration>()
  const [revealed, reveal] = useState(false)
  const [confirm, ask] = useState('')
  const [message, info] = useState('')
  const [error, warn] = useState('')
  const [busy, setBusy] = useState(false)
  const [focus, choose] = useState('')
  const [submitted, mark] = useState('')
  const pending = useRef<{ ctrl: AbortController; background: boolean } | null>(null)
  const links = useRef(new Map<string, { run: string; closed: boolean }>())
  const tenant = org.id
  const jobs = data?.jobs ?? [],
    nodes = data?.nodes ?? []
  const active = jobs.filter(pending60)
  const head = jobs.find((j) => j.id === data?.next)
  const selected = jobs.find((j) => j.id === focus) ?? head ?? jobs[0]
  const issue = problem60(draft)
  const approved = permission === draft.requestId
  const sent = submitted === draft.requestId
  const enabled = !!data?.dispatch
  const manager = !!data?.manage
  const account = currentSession()
  function clearGrants() {
    allow('')
    approve('')
    ask('')
  }
  function record(job: Job60) {
    const item = links.current.get(job.id)
    if (!item || item.closed || pending60(job)) return
    const now = Date.now()
    trace(c.id, {
      run: item.run,
      module: 60,
      start: now,
      end: now,
      step: '调度结果',
      status: job.status === 'done' ? 'done' : job.status === 'failed' ? 'failed' : 'stopped',
    })
    item.closed = true
  }
  function apply(queue: Queue60) {
    if (queue.next !== first) approve('')
    if (!queue.dispatch) allow('')
    if (!queue.manage || !queue.nodes.some((n) => n.id === credential?.node.id && !n.revoked))
      show(undefined)
    queue.jobs.forEach(record)
    update(queue)
  }
  async function protect(work: (post: Request) => Promise<void>, background = false) {
    if (pending.current) {
      if (background || !pending.current.background) return
      pending.current.ctrl.abort()
    }
    const ctrl = new AbortController()
    pending.current = { ctrl, background }
    if (!background) {
      setBusy(true)
      info('')
      warn('')
    }
    const verify = () => {
      if (ctrl.signal.aborted || getTenant() !== tenant || currentSession() !== account)
        throw Error('组织或会话已切换。')
      if (!background && canWrite?.() === false) throw Error('公司存档已变化，请刷新后重试。')
    }
    const post: Request = async (op, values = {}) => {
      verify()
      const reply = await enterprise<Queue60 | Receipt | Registration>(
        60,
        { ...values, op, tenant },
        AbortSignal.any([ctrl.signal, AbortSignal.timeout(15000)]),
      )
      verify()
      return reply
    }
    try {
      await work(post)
      if (background) warn('')
    } catch (e) {
      if (ctrl.signal.aborted) return
      clearGrants()
      if (e instanceof CloudError && [401, 403, 404].includes(e.status)) {
        update(undefined)
        show(undefined)
      }
      warn(e instanceof Error ? e.message : '任务未确认，请刷新队列核对。')
    } finally {
      if (pending.current?.ctrl === ctrl) {
        pending.current = null
        if (!background) setBusy(false)
      }
    }
  }
  function refresh(background = false) {
    void protect(async (post) => apply((await post('list')) as Queue60), background)
  }
  useLayoutEffect(() => {
    refresh()
    return () => pending.current?.ctrl.abort()
  }, [tenant])
  useEffect(() => {
    if (!active.length) return
    const timer = setInterval(() => refresh(true), 3000)
    return () => clearInterval(timer)
  }, [tenant, active.length, first, credential])
  function change(value: Partial<Draft60>) {
    edit({ ...draft, ...value, requestId: uid() })
    if (value.text !== undefined || value.name !== undefined) setParent(undefined)
    allow('')
    info('')
    warn('')
  }
  function submit() {
    if (!enabled || !approved || issue || sent) return
    allow('')
    void protect(async (post) => {
      const { job, duplicate } = (await post('submit', draft)) as Receipt
      const now = Date.now(),
        run = uid()
      linkTrace(c.id, run, parent)
      trace(c.id, { run, module: 60, start: now, end: now, step: '提交调度', status: 'done' })
      links.current.set(job.id, { run, closed: false })
      mark(draft.requestId)
      choose(job.id)
      info(duplicate ? '任务已存在，沿用原单。' : '已提交，请在下方查看队列。')
      apply((await post('list')) as Queue60)
    })
  }
  function local() {
    if (!head || !manager || !enabled || first !== head.id) return
    approve('')
    void protect(async (post) => {
      const { job } = (await post('local', { job: head.id, approved: true })) as Receipt
      choose(job.id)
      info('本站已完成一单，已记录 1 单位用量。')
      apply((await post('list')) as Queue60)
    })
  }
  function register() {
    if (!manager || !nodeName.trim() || credential) return
    void protect(async (post) => {
      const entry = (await post('register', { name: nodeName })) as Registration
      setName('')
      reveal(false)
      show(entry)
      info('已注册节点，请立即保存密钥。')
      const latest = (await post('list')) as Queue60
      update(latest)
      if (!latest.manage || !latest.nodes.some((n) => n.id === entry.node.id && !n.revoked))
        show(undefined)
    })
  }
  function destructive(op: 'cancel' | 'revoke', id: string) {
    if (confirm !== op + id) return ask(op + id)
    ask('')
    void protect(async (post) => {
      await post(op, op === 'cancel' ? { job: id } : { node: id })
      apply((await post('list')) as Queue60)
      info(op === 'cancel' ? '已取消，旧租约失效。' : '节点已撤销，不能继续领取或交稿。')
    })
  }
  function transfer(job: Job60) {
    void protect(async (post) => {
      const snapshot = (await post('list')) as Queue60
      apply(snapshot)
      const latest = snapshot.jobs.find((j) => j.id === job.id)
      if (
        !snapshot.dispatch ||
        latest?.status !== 'done' ||
        !latest.text ||
        latest.text !== job.text
      )
        throw Error('任务或权限已变化，请刷新后重试。')
      const run = links.current.get(job.id)?.run ?? uid(),
        now = Date.now()
      trace(c.id, { module: 60, run, start: now, end: now, step: '转交桌面操作', status: 'done' })
      share(58, latest.name, latest.text, '核对任务成果并制作交付文件。', undefined, run)
    })
  }
  return (
    <>
      {enabled && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>派发文本任务</h3>
            <button
              className="ws-btn m60-right"
              disabled={busy}
              onClick={() => change(draft60(launchInput))}
            >
              载入市集示例
            </button>
          </div>
          <div className="m60-fields">
            <label className="ws-field">
              资料名
              <input
                value={draft.name}
                disabled={busy}
                maxLength={160}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label className="ws-field">
              执行规则
              <select
                aria-label="任务规则"
                value={draft.kind}
                disabled={busy}
                onChange={(e) => change({ kind: e.target.value as Kind60 })}
              >
                <option value="seats">{modes60.seats}</option>
                <option value="summary">{modes60.summary}</option>
              </select>
            </label>
          </div>
          <p className="ws-muted">
            {draft.kind === 'seats'
              ? '逐行读取东厅与西厅各一条「可预约」人数，其他行不计入合计。'
              : '按目标中连续两字的匹配数选出最多八行，按原顺序输出。'}
          </p>
          <label className="ws-field">
            任务目标
            <input
              value={draft.goal}
              disabled={busy}
              maxLength={500}
              onChange={(e) => change({ goal: e.target.value })}
            />
          </label>
          <label className="ws-field">
            原文 · {draft.text.length} / 12000
            <textarea
              rows={5}
              disabled={busy}
              maxLength={12000}
              value={draft.text}
              onChange={(e) => change({ text: e.target.value })}
            />
          </label>
          {issue && <p className="ws-muted">{issue}</p>}
          <label>
            <input
              type="checkbox"
              aria-label="授权本次派单"
              checked={approved}
              disabled={busy || !!issue || sent}
              onChange={(e) => allow(e.target.checked ? draft.requestId : '')}
            />
            同意将这份资料发至「{org.name}
            」的队列和领取节点。组织成员可见任务名，派单人员可见成果。成功交付计 1
            单位，可能产生费用。
          </label>
          <div className="ws-row">
            <button
              className="ws-primary"
              disabled={busy || !approved || sent || !!issue}
              onClick={submit}
            >
              提交任务
            </button>
            {sent && (
              <button className="ws-btn" disabled={busy} onClick={() => change({})}>
                另建同内容任务
              </button>
            )}
            <span className="ws-muted">
              未收到确认时刷新队列。原表单重新授权后重试会沿用同一编号。
            </span>
          </div>
        </section>
      )}
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <h3>执行进度</h3>
          <button className="ws-btn m60-right" disabled={busy} onClick={() => refresh()}>
            <RefreshCw size={14} /> 刷新队列
          </button>
          {org.permissions.includes('bill') && (
            <button className="ws-btn" onClick={() => navigate?.(61)}>
              查看用量账单 <ArrowRight size={15} />
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {message && (
          <p role="status" className="m60-note">
            {message}
          </p>
        )}
        {data && (
          <>
            <div className="m60-summary">
              <span>
                等待领取 <b>{active.filter((j) => j.status === 'queued').length}</b>
              </span>
              <span>
                持有租约 <b>{active.filter((j) => j.status === 'running').length}</b>
              </span>
              <span>
                有效节点 <b>{nodes.filter((n) => !n.revoked).length}</b>
              </span>
            </div>
            {!enabled && (
              <p className="ws-muted">当前角色仅查看任务状态，不能派单或查看交付正文。</p>
            )}
            {manager && enabled && head && (
              <div className="m60-first">
                <label>
                  <input
                    type="checkbox"
                    aria-label="授权本站首单"
                    checked={first === head.id}
                    disabled={busy}
                    onChange={(e) => approve(e.target.checked ? head.id : '')}
                  />
                  授权本站执行队首「{head.name}」 · {head.id.slice(-8)}
                  。该单可能由同事提交，成功交付计 1 单位。
                </label>
                <button className="ws-btn" disabled={first !== head.id || busy} onClick={local}>
                  <Play size={14} /> 本站运行一单
                </button>
              </div>
            )}
            {selected ? (
              <div className="m60-jobs">
                <div className="m60-list">
                  {jobs.map((j) => (
                    <button
                      key={j.id}
                      aria-pressed={j.id === selected.id}
                      className="ws-btn"
                      onClick={() => {
                        choose(j.id)
                        ask('')
                      }}
                    >
                      <strong>{j.name}</strong>
                      <span>
                        {status60[j.status]} · {j.id.slice(-8)}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="m60-job ws-stack">
                  <h4>
                    {selected.name} · {status60[selected.status]}
                  </h4>
                  <p>
                    {modes60[selected.kind]} · 领取 {selected.attempts} / 3 次
                  </p>
                  <p className="ws-muted">
                    提交于 {time(selected.created)} · 更新于 {time(selected.updated)}
                  </p>
                  {selected.node && (
                    <p>
                      执行节点 ·{' '}
                      {selected.node === 'station'
                        ? '本站'
                        : (nodes.find((n) => n.id === selected.node)?.name ??
                          selected.node.slice(-8))}
                    </p>
                  )}
                  {selected.until && <p>租约至 {time(selected.until)}</p>}
                  {selected.reason && <p>{selected.reason}</p>}
                  {selected.status === 'queued' && (
                    <p>可启动独立节点领取队首，或由管理员授权本站运行一单。</p>
                  )}
                  {enabled && pending60(selected) && (
                    <div className="ws-row">
                      <button
                        className="ws-btn"
                        disabled={busy}
                        onClick={() => destructive('cancel', selected.id)}
                      >
                        {confirm === 'cancel' + selected.id ? '确认取消任务' : '取消任务'}
                      </button>
                    </div>
                  )}
                  {enabled && selected.text && (
                    <>
                      <pre className="m60-output">{selected.text}</pre>
                      <div className="ws-row">
                        <button
                          className="ws-primary"
                          disabled={busy}
                          onClick={() => transfer(selected)}
                        >
                          转交桌面操作 <ArrowRight size={15} />
                        </button>
                        {links.current.get(selected.id) && (
                          <button
                            className="ws-btn"
                            onClick={() =>
                              share(47, '执行链路', links.current.get(selected.id)!.run)
                            }
                          >
                            查看执行链路
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <p className="ws-muted">当前组织没有任务。派单后可在此查看租约与结果。</p>
            )}
            <p className="ws-muted">
              优先列出未完成任务，再按更新时间显示，最多 50 条。任务待处理时每 3 秒刷新一次。
            </p>
          </>
        )}
      </section>
      {data && (
        <section className="ws-card ws-stack">
          <h3 className="ws-row">
            <Server size={18} /> 独立执行节点
          </h3>
          {manager && (
            <>
              <p>只为可信机器注册。密钥持有者可以领取整个组织的排队原文。每台机器应独立注册。</p>
              <div className="ws-row">
                <label className="ws-field">
                  节点名
                  <input
                    maxLength={60}
                    value={nodeName}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如，办公室 Mac"
                  />
                </label>
                <button
                  className="ws-primary"
                  disabled={busy || !nodeName.trim() || !!credential}
                  onClick={register}
                >
                  注册节点
                </button>
              </div>
              {credential && (
                <div className="m60-key ws-stack">
                  <label className="ws-field">
                    「{credential.node.name}」节点密钥 · 仅本次可取
                    <input
                      type={revealed ? 'text' : 'password'}
                      autoComplete="off"
                      aria-label="节点密钥"
                      readOnly
                      value={credential.key}
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                  <p>
                    点「显示密钥」，再选中密钥复制到执行机。不要放入聊天、命令参数或提交到仓库。丢失密钥请撤销节点并重新注册。
                  </p>
                  <div className="ws-row">
                    <button className="ws-btn" onClick={() => reveal(!revealed)}>
                      {revealed ? '隐藏密钥' : '显示密钥'}
                    </button>
                    <button className="ws-btn" onClick={() => show(undefined)}>
                      已保存，关闭密钥
                    </button>
                  </div>
                </div>
              )}
              <details>
                <summary>在执行机上启动节点</summary>
                <p>
                  使用 Node.js 22.13 或更新版本，在解压后的目录打开
                  zsh，按提示输入密钥。跨机器请将地址换成同一同步站的 HTTPS 根地址。
                </p>
                <pre>
                  read -rs 'CONSORS_WORKER_KEY?节点密钥 '
                  {'\nexport CONSORS_WORKER_KEY\nnode scripts/worker60.mjs ' +
                    window.location.origin +
                    '\nunset CONSORS_WORKER_KEY'}
                </pre>
                <p>
                  附加 --once 只领一单。普通模式持续轮询，按 Ctrl+C
                  停止。停止后未交付的租约到期会自动释放。
                </p>
              </details>
            </>
          )}
          {nodes.map((n) => (
            <div key={n.id} className="m60-node ws-row">
              <strong>{n.name}</strong>
              <span className="ws-muted">
                {n.revoked ? '已撤销' : n.seen === null ? '等待连接' : '上次联系 ' + time(n.seen)}
              </span>
              {manager && !n.revoked && (
                <button
                  className="ws-btn m60-right"
                  disabled={busy}
                  onClick={() => destructive('revoke', n.id)}
                >
                  {confirm === 'revoke' + n.id ? '确认撤销节点' : '撤销节点'}
                </button>
              )}
            </div>
          ))}
          {!nodes.length && <p className="ws-muted">还没有注册节点。本站单次执行不需要密钥。</p>}
        </section>
      )}
    </>
  )
}
