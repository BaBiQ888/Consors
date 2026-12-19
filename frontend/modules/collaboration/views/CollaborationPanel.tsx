import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Cloud,
  MessageCircle,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react'
import { cloudToken, currentSession, setSession, CloudError, type CloudSession } from '../../platform/application/cloud'
import {
  activities,
  canDeliver,
  collab,
  example,
  refOf,
  roles,
  startDraft,
  states,
  targetOf,
  type Inbox,
  type Order,
  type Summary,
} from '../application/collaboration'
import type { ModuleProps, Seed } from '../../platform/application/workspace'

const date = (ms: number) => new Date(ms).toLocaleString('zh-CN', { hour12: false })
const code = (i: Summary) => i.id.slice(-6) + ' · v' + i.version
type Execute = (
  op: string,
  args: object,
  next?: (value: { item?: Order }) => void,
  background?: boolean,
) => void
type Command = (op: string, args?: object, success?: () => void) => void

function NewOrder({ seed, go, back }: { seed?: Seed; go: Execute; back: () => void }) {
  const [draft, set] = useState(() => startDraft(seed))
  const [approved, approve] = useState(false)
  function edit(d: typeof draft) {
    set(d)
    approve(false)
  }
  const invalid =
    !draft.title.trim() ||
    !draft.goal.trim() ||
    !draft.text.trim() ||
    draft.title.length > 120 ||
    draft.goal.length > 300 ||
    draft.text.length > 12000
  return (
    <div className="ws-card ws-stack">
      <div className="ws-row">
        <h3>新建共享工作单</h3>
        <button className="ws-btn" onClick={() => edit(example)}>
          载入书店示例
        </button>
      </div>
      <label className="ws-field">
        标题
        <input
          value={draft.title}
          maxLength={120}
          onChange={(e) => edit({ ...draft, title: e.target.value })}
        />
      </label>
      <label className="ws-field">
        目标
        <input
          value={draft.goal}
          maxLength={300}
          onChange={(e) => edit({ ...draft, goal: e.target.value })}
        />
      </label>
      <label className="ws-field">
        共享材料 · {draft.text.length} / 12000 字
        <textarea
          rows={6}
          value={draft.text}
          maxLength={12000}
          onChange={(e) => edit({ ...draft, text: e.target.value })}
        />
      </label>
      <p className="ws-muted">
        只把以上内容存到当前同步站。以后加入的成员能查看材料、成员账号、历史讨论和交付稿。请先移除隐私和凭据。
      </p>
      {invalid && <small>请填写标题、目标和材料，分别不超过 120、300 和 12000 字。</small>}
      <label>
        <input type="checkbox" checked={approved} onChange={(e) => approve(e.target.checked)} />
        确认上传本单材料，允许加入的成员查看
      </label>
      <div className="ws-row">
        <button
          className="ws-primary"
          disabled={invalid || !approved}
          onClick={() => go('create', draft)}
        >
          创建工作单
        </button>
        <button className="ws-btn" onClick={back}>
          返回列表
        </button>
      </div>
    </div>
  )
}

function Members({ item, cmd }: { item: Order; cmd: Command }) {
  const [username, change] = useState('')
  const [role, inviteAs] = useState('editor')
  const [removing, select] = useState('')
  const owner = item.role === 'owner'
  return (
    <section className="ws-card ws-stack m41-members">
      <h3>
        <Users size={17} /> 成员 · {item.members.length}
      </h3>
      {item.members.map((m) => (
        <div className="m41-member" key={m.username}>
          <div>
            <b>{m.username}</b>　
            <small>
              {roles[m.role]} {item.assignee === m.username ? '· 负责人' : ''}
            </small>
          </div>
          {owner && m.role !== 'owner' && (
            <div className="ws-row">
              {m.role === 'editor' &&
                item.assignee !== m.username &&
                !['review', 'done'].includes(item.state) && (
                  <button
                    className="ws-btn"
                    onClick={() => cmd('assign', { username: m.username })}
                  >
                    {item.assignee ? '改派给' : '分配给'}
                    {m.username}
                  </button>
                )}
              {removing !== m.username + '@' + item.version ? (
                <button className="ws-btn" onClick={() => select(m.username + '@' + item.version)}>
                  移除 {m.username}
                </button>
              ) : (
                <>
                  <small>
                    已授权的独立副本无法追回。移除当前负责人会解除分配，未验收的工作单将重新开放。
                  </small>
                  <button
                    className="ws-btn m41-danger"
                    onClick={() => cmd('revoke', { username: m.username })}
                  >
                    确认移除
                  </button>
                  <button className="ws-btn" onClick={() => select('')}>
                    保留
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      ))}
      {owner && item.state !== 'done' && (
        <>
          <label className="ws-field">
            邀请同站账号
            <input
              value={username}
              placeholder="已注册的账号名"
              maxLength={128}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <div className="ws-row">
            <select aria-label="邀请角色" value={role} onChange={(e) => inviteAs(e.target.value)}>
              <option value="editor">协作者 · 留言与接单</option>
              <option value="viewer">只读成员</option>
            </select>
            <button
              className="ws-primary"
              disabled={!username.trim()}
              onClick={() => cmd('invite', { username, role }, () => change(''))}
            >
              发出邀请
            </button>
          </div>
          <p className="ws-muted">
            邀请仅在本站送达，24
            小时有效。对方加入后可查看完整工作单。仅负责人能交付，发起人负责验收。
          </p>
          {item.pending.map((i) => (
            <div className="ws-row" key={i.id}>
              <span>
                待加入 · {i.username} · {roles[i.role]}
              </span>
              <button className="ws-btn" onClick={() => cmd('cancelInvite', { invitation: i.id })}>
                撤销邀请
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  )
}

function Work({
  props,
  item,
  cmd,
  go,
  returned,
  back,
  user,
}: {
  props: ModuleProps
  item: Order
  cmd: Command
  go: Execute
  returned?: Seed
  back: () => void
  user: string
}) {
  const [message, edit] = useState('')
  const [body, setBody] = useState(() => returned?.text || '')
  const [decision, choose] = useState('')
  const [confirmed, confirm] = useState(0)
  const [deleting, remove] = useState(0)
  const [handoff, consent] = useState(0)
  const [allowReview, sign] = useState(0)
  const owner = item.role === 'owner'
  const responsible = canDeliver(item, user)
  const lastReturn = item.history.find((e) => e.op === 'return')
  const sending = () => {
    go('get', { id: item.id }, ({ item: fresh }) => {
      if (!fresh || fresh.version !== item.version || !canDeliver(fresh, user)) return
      props.share(40, item.title, item.text, item.goal, refOf(item))
    })
  }
  return (
    <div className="ws-stack">
      <div className="ws-row">
        <button className="ws-btn" onClick={back}>
          <ArrowLeft size={14} />
          全部工作单
        </button>
        <small>{code(item)}</small>
        <strong className="m41-badge">{states[item.state]}</strong>
        <small>我是{roles[item.role]}</small>
      </div>
      <div className="m41-cols">
        <div className="ws-stack">
          <section className="ws-card ws-stack">
            <h3>{item.title}</h3>
            <p>{item.goal}</p>
            <p className="ws-muted">
              发起人 {item.creator}　负责人 {item.assignee || '未分配'}　更新于 {date(item.updated)}
            </p>
            <details open={responsible || undefined}>
              <summary>共享材料 · {item.text.length} 字</summary>
              <pre>{item.text}</pre>
            </details>
          </section>
          {responsible && (
            <section className="ws-card ws-stack">
              <h3>我的交付</h3>
              {item.state === 'changes' && lastReturn && (
                <p className="m41-alert">修改意见　{lastReturn.note}</p>
              )}
              <details>
                <summary>交给云端 AI 员工</summary>
                <p className="ws-muted">
                  将本单的标题、目标和共享材料带到我的云端任务。需另行授权创建副本。撤销协作权限不会追回已有副本。完成后可将结果带回本单，再确认交稿。
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={handoff === item.version}
                    onChange={(e) => consent(e.target.checked ? item.version : 0)}
                  />
                  已核对转交范围
                </label>
                <button className="ws-btn" disabled={handoff !== item.version} onClick={sending}>
                  转交云端任务
                  <ArrowRight size={14} />
                </button>
              </details>
              {returned && (
                <p className="m41-alert">
                  {returned.workspaceRef?.version === item.version
                    ? '已带回云端交付，等待核对。'
                    : '云端任务基于较旧的工作单。请先核对最新材料、讨论和分配，再决定是否交付。'}
                </p>
              )}
              <label className="ws-field">
                交付正文 · {body.length} / 30000 字
                <textarea
                  rows={7}
                  maxLength={30000}
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value)
                    confirm(0)
                  }}
                />
              </label>
              {!body && item.delivery && (
                <button
                  className="ws-btn"
                  onClick={() => {
                    setBody(item.delivery)
                    confirm(0)
                  }}
                >
                  从上一稿修订
                </button>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={confirmed === item.version}
                  onChange={(e) => confirm(e.target.checked ? item.version : 0)}
                />
                核对 v{item.version} 及以上正文，允许全体成员查看
              </label>
              <button
                className="ws-primary"
                disabled={!body.trim() || body.length > 30000 || confirmed !== item.version}
                onClick={() =>
                  cmd('submit', { text: body }, () => {
                    setBody('')
                    confirm(0)
                  })
                }
              >
                提交给发起人
              </button>
            </section>
          )}
          {!!item.drafts.length && (
            <section className="ws-card ws-stack">
              <h3>
                {item.state === 'done'
                  ? '已验收的交付'
                  : item.state === 'review'
                    ? '待验收的交付'
                    : '历史交付'}{' '}
                · 第 {item.revision} 稿
              </h3>
              {item.drafts.map((d, i) => (
                <details key={d.revision} open={i === 0}>
                  <summary>
                    第 {d.revision} 稿 · {d.username} · {date(d.at)}
                  </summary>
                  <pre>{d.body}</pre>
                </details>
              ))}
              {owner && item.state === 'review' && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={allowReview === item.version}
                      onChange={(e) => sign(e.target.checked ? item.version : 0)}
                    />
                    确认第 {item.revision} 稿可以结单
                  </label>
                  <button
                    className="ws-primary"
                    disabled={allowReview !== item.version}
                    onClick={() => cmd('approve')}
                  >
                    <Check size={14} />
                    验收通过
                  </button>
                  <label className="ws-field">
                    修改意见
                    <textarea
                      rows={2}
                      value={decision}
                      maxLength={1000}
                      onChange={(e) => choose(e.target.value)}
                    />
                  </label>
                  <button
                    className="ws-btn"
                    disabled={!decision.trim()}
                    onClick={() =>
                      cmd('return', { text: decision }, () => {
                        choose('')
                        sign(0)
                      })
                    }
                  >
                    退回修改
                  </button>
                </>
              )}
              {owner && item.state === 'done' && (
                <button
                  className="ws-btn"
                  onClick={() =>
                    go('get', { id: item.id }, ({ item: fresh }) => {
                      if (
                        fresh?.state === 'done' &&
                        fresh.role === 'owner' &&
                        fresh.version === item.version
                      )
                        props.share(18, item.title, item.delivery)
                    })
                  }
                >
                  带到专业办公
                  <ArrowRight size={14} />
                </button>
              )}
            </section>
          )}
        </div>
        <Members item={item} cmd={cmd} />
      </div>
      <section className="ws-card ws-stack">
        <h3>
          <MessageCircle size={17} /> 讨论与进度
        </h3>
        {item.role !== 'viewer' && item.state !== 'done' && (
          <div className="ws-row">
            <textarea
              aria-label="协作留言"
              rows={2}
              maxLength={1000}
              value={message}
              onChange={(e) => edit(e.target.value)}
              placeholder="留言给全体成员"
            />
            <button
              className="ws-btn"
              disabled={!message.trim()}
              onClick={() => cmd('comment', { text: message }, () => edit(''))}
            >
              发送留言
            </button>
          </div>
        )}
        <ol>
          {item.history.map((e) => (
            <li key={e.version}>
              <small>
                v{e.version} · {date(e.at)}
              </small>
              　<b>{e.username}</b>　{activities[e.op]}
              {e.note && (
                <p>
                  {e.op === 'invite' || e.op === 'join'
                    ? roles[e.note as keyof typeof roles]
                    : e.note}
                </p>
              )}
            </li>
          ))}
        </ol>
      </section>
      {owner &&
        (deleting === item.version ? (
          <div className="ws-row">
            <span>永久删除所有人的工作单、邀请、讨论和交付稿？</span>
            <button className="ws-btn m41-danger" onClick={() => cmd('delete')}>
              确认永久删除
            </button>
            <button className="ws-btn" onClick={() => remove(0)}>
              取消
            </button>
          </div>
        ) : (
          <button className="ws-btn m41-danger" onClick={() => remove(item.version)}>
            删除工作单
          </button>
        ))}
    </div>
  )
}

export default function M41Panel(props: ModuleProps) {
  const session = currentSession()
  if (!session || !cloudToken())
    return (
      <section className="ws-card ws-stack">
        <h3>
          <Users size={18} /> 与同事一起交付
        </h3>
        <p>
          发起人邀请其他账号成员，共同讨论、分配和验收一份工作单。各自的本机公司和授权保持独立。
        </p>
        <p className="ws-muted">
          {cloudToken()
            ? '先登录同一同步站，再回到多人协作。'
            : '请先启动普通版、工具版或独立同步站，并让同事使用同一站点。'}
        </p>
        <button className="ws-btn" onClick={() => props.navigate?.(22)}>
          前往云端同步
        </button>
      </section>
    )
  return <Board key={props.c.id + '-' + session.session} props={props} session={session} />
}

function Board({ props, session }: { props: ModuleProps; session: CloudSession }) {
  const incoming = props.seed
  const [box, show] = useState<Inbox>({ items: [], invitations: [] })
  const [item, read] = useState<Order>()
  const [initial, reset] = useState(incoming)
  const [create, compose] = useState(
    !!incoming && incoming.name !== '消息定位' && !incoming.workspaceRef,
  )
  const [busy, wait] = useState(false)
  const [problem, warn] = useState('')
  const [expired, expire] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const polling = useRef(false)
  function forget() {
    reset(undefined)
    read(undefined)
    compose(false)
    show({ items: [], invitations: [] })
  }
  function signOut() {
    if (currentSession()?.session === session.session) setSession()
    pending.current?.abort()
    forget()
    expire(true)
  }
  const go: Execute = async (op, args, next, background = false) => {
    if (pending.current) {
      if (background || !polling.current) return
      pending.current.abort()
      pending.current = null
    }
    if (currentSession()?.session !== session.session) return signOut()
    if (!['list', 'get'].includes(op) && props.canWrite && !props.canWrite()) {
      warn('此页只读或存档过期，请重新载入后操作。')
      return
    }
    const ctrl = (pending.current = new AbortController())
    polling.current = background
    const timer = window.setTimeout(() => ctrl.abort(), 20000)
    if (!background) {
      warn('')
      wait(true)
    }
    try {
      const response = await collab<{ item?: Order } & Partial<Inbox>>(
        session.session,
        op,
        args,
        ctrl.signal,
      )
      if (ctrl !== pending.current) return
      if (op === 'list') show({ items: response.items!, invitations: response.invitations! })
      if (response.item) {
        if (op === 'get' && item?.id === response.item.id && item.version !== response.item.version)
          warn('工作单已有更新，请核对最新版本后再操作。')
        read(response.item)
        compose(false)
        if (
          !canDeliver(response.item, session.username) ||
          initial?.workspaceRef?.id !== response.item.id
        )
          reset(undefined)
      }
      pending.current = null
      wait(false)
      next?.(response)
    } catch (e) {
      if (ctrl !== pending.current) return
      if (
        currentSession()?.session !== session.session ||
        (e instanceof CloudError && e.status === 401)
      )
        return signOut()
      if (e instanceof CloudError && (e.status === 404 || e.status === 403)) forget()
      warn(ctrl.signal.aborted ? '等待超时。请刷新检查结果，勿重复提交。' : (e as Error).message)
    } finally {
      clearTimeout(timer)
      if (ctrl === pending.current) {
        pending.current = null
        wait(false)
      }
    }
  }
  const list = () => {
    forget()
    go('list', {})
  }
  const view = (id: string) => go('get', { id })
  const refresh = () => (item ? view(item.id) : go('list', {}))
  const cmd: Command = (op, args = {}, done) => {
    if (item)
      go(op, { ...refOf(item), ...args }, () => {
        done?.()
        if (op === 'delete') list()
      })
  }
  useLayoutEffect(() => {
    if (!create) {
      const id = targetOf(incoming)
      if (id) view(id)
      else go('list', {})
    }
    const t = window.setTimeout(signOut, Math.max(0, session.expires - Date.now()))
    return () => {
      clearTimeout(t)
      pending.current?.abort()
      pending.current = null
    }
  }, [])
  useEffect(() => {
    // A background read only refreshes the visible order. Any version change
    // invalidates approvals. An expired/revoked membership drops the whole view.
    if (create || expired) return
    function poll() {
      if (document.hidden || pending.current) return
      if (item) go('get', { id: item.id }, undefined, true)
      else go('list', {}, undefined, true)
    }
    const timer = window.setInterval(poll, 20000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [item?.id, item?.version, create, expired])
  if (expired)
    return (
      <section className="ws-card ws-stack">
        <p>登录已失效，请重新登录。</p>
        <button className="ws-btn" onClick={() => props.navigate?.(22)}>
          前往云端同步
        </button>
      </section>
    )
  return (
    <fieldset className="m41 ws-stack" disabled={busy} aria-busy={busy}>
      <header className="ws-row">
        <Users size={19} />
        <b>当前账号 · {session.username}</b>
        <small>同站共享 · 与本机公司分开</small>
        {!create && (
          <button className="ws-btn" onClick={refresh}>
            <RefreshCw size={14} />
            刷新协作
          </button>
        )}
      </header>
      {problem && (
        <p role="alert" className="m41-alert">
          {problem}
        </p>
      )}
      {create ? (
        <NewOrder seed={initial} go={go} back={list} />
      ) : item ? (
        <Work
          key={item.id}
          props={props}
          item={item}
          cmd={cmd}
          go={go}
          back={list}
          user={session.username}
          returned={initial?.workspaceRef?.id === item.id ? initial : undefined}
        />
      ) : (
        <>
          <div className="ws-row">
            <button className="ws-primary" onClick={() => compose(true)}>
              <Plus size={15} />
              新建工作单
            </button>
            <button className="ws-btn" onClick={() => props.navigate?.(22)}>
              <Cloud size={15} />
              云端账号
            </button>
          </div>
          {box.invitations.map((i) => (
            <div className="ws-card ws-stack" key={i.id}>
              <h3>
                {i.creator} 邀请你加入 · {roles[i.role]}
              </h3>
              <p className="ws-muted">
                截至 {date(i.expires)}。加入后，本单成员可看到你的账号和所发内容。
              </p>
              <div className="ws-row">
                <button className="ws-primary" onClick={() => go('join', { id: i.id })}>
                  接受邀请
                </button>
                <button className="ws-btn" onClick={() => go('decline', { id: i.id }, list)}>
                  拒绝邀请
                </button>
              </div>
            </div>
          ))}
          {!box.items.length && !busy && (
            <section className="ws-card ws-stack">
              <h3>从第一份共享工作单开始</h3>
              <p>
                发起人新建工作单，邀请协作者。协作者接受后由发起人分配，负责人可请云端 AI
                员工协助起草。提交后，由发起人退回修改或验收。
              </p>
              <small className="ws-muted">
                工作单仅保存在当前同步站。成员登录同一站点后可刷新查看，离开页面前请保存未提交的正文。
              </small>
            </section>
          )}
          {box.items.map((r) => (
            <button key={r.id} className="ws-card m41-card" onClick={() => view(r.id)}>
              <span>
                <b>{r.title}</b>
                <small>
                  {code(r)}　{roles[r.role]} · 发起人 {r.creator}
                </small>
              </span>
              <span className="m41-badge">{states[r.state]}</span>
              <ArrowRight size={15} />
            </button>
          ))}
        </>
      )}
    </fieldset>
  )
}
