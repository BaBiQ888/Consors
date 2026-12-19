import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Backpack,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  Clock3,
  Download,
  MessageCircle,
  Network,
  Play,
  RefreshCw,
  Send,
  Settings2,
  Users,
} from 'lucide-react'
import { workOrigins } from '../../../../shared/contracts/work-status'
import { gateway } from '../application/pi'
import { SessionSummary } from './SessionNotice'
import { ContinuationActions, ContinuationNotice } from './Continuation'
import { DeliveryReview, ReworkNotice } from './DeliveryReview'
import { NegotiationProgress } from './NegotiationProgress'
import { InvitationProgress } from './InvitationProgress'
import { ToolActivity } from './ToolActivity'
import { WakeControl, WakeStats } from './WakeControl'
import { decisionLabels, invitationThreads } from '../hooks/invitations'
import { MemoryDesk } from './MemoryDesk'
import { MemoryChoice } from './MemoryChoice'
import { useMemoryIndex } from '../hooks/useMemoryIndex'
import { ExperienceChoice, ExperienceDesk } from './ExperienceDesk'
import type { ExperienceGrant } from '../hooks/useExperience'
import { employeeSession, setEmployeePreference } from '../../../../shared/domain/office/sessions'
import { uid } from '../../../../shared/domain/office/journal'
import { pluginSelectionIssue } from '../../tools/application/plugins'
import { remaining } from '../../platform/application/duty'
import { callHarness, type ModuleProps } from '../../platform/application/workspace'
import {
  active68,
  continuationIssue,
  deliveryIssue,
  finished68,
  imported69,
  marker68,
  person68,
  receiptFor,
  reworkIssue,
  workAttention,
  workLabel,
  timeline70,
  toolSelectionKey,
  useToolRevision,
  reviewGroups73,
  type Board68,
  type Job68,
  type ReworkDraft,
  type Session68,
} from '../hooks/harnessClient'

const tabs = ['员工会话', '工具授权', '同事协作', '自主派工', '员工后台']
const sample = {
  goal: '请核对书店开放日的安排，找同事复核后整理成一份带原文行号的简报。',
  source:
    '周六下午两点，山野书店在二楼举办开放日。\n现场开放 36 个预约名额，每人可带一本旧书。\n小周周四提交报名名单，小林周五布置座位。\n摄影授权尚未确认，活动照片暂不对外发布。',
}
const negotiationSample = {
  goal: '请分工核对书店开放日安排，协商解决预约名额冲突。汇总时注明采用的数据和原文行号。',
  source:
    '周六下午两点，山野书店在二楼举办开放日。\n初稿：预约名额为 36 人。\n确认：预约名额为 28 人。\n入场时请出示预约码。',
}
const demos = [
  { id: 'parallel', label: '多人并行复核', action: '载入三人示例', sample, limit: 8 },
  {
    id: 'negotiation',
    label: '协商与动态拆解',
    action: '载入协商示例',
    sample: negotiationSample,
    limit: 12,
  },
] as const
type Demo = (typeof demos)[number]
const empty: Board68 = { employees: [], sessions: [], tasks: [] }
const stamp = (at: number) =>
  new Date(at).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
const toggle = (xs: string[], v: string) =>
  xs.includes(v) ? xs.filter((x) => x !== v) : xs.concat(v)
type Action = (data: Record<string, unknown>, next?: () => void) => void
function saveText(job: Job68) {
  const url = URL.createObjectURL(new Blob([job.result], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'Consors-' + job.id + '.md'
  try {
    a.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
export function HarnessHome({ open, online }: { open: (id: number) => void; online: boolean }) {
  return (
    <section className="hr-intro" aria-label="员工自主工作">
      <div>
        <small>
          <Network size={16} /> 员工自主工作
        </small>
        <h3>给团队一个目标</h3>
        <p>
          {online
            ? '员工可以查资料、选工具、找同事复核或发起协商。关页后由本机服务继续处理。'
            : '从本机服务进入，体验员工自主决策和关页后交付。'}
        </p>
      </div>
      <div className="ws-row">
        <button className="ws-primary" onClick={() => open(71)}>
          自主派工 <ArrowRight size={15} />
        </button>
        <button className="ws-btn" onClick={() => open(72)}>
          查看后台工作单
        </button>
      </div>
    </section>
  )
}

type PreferenceDraft = { previous: string; text: string }
function Memory({
  company,
  onChanged,
  tasks,
  canWrite,
  session,
  send,
  connected,
  busy,
  draft,
  change,
}: {
  company: string
  tasks: Job68[]
  onChanged: () => void
  canWrite?: () => boolean
  session: Session68
  send: Action
  connected: boolean
  busy: boolean
  draft?: PreferenceDraft
  change: (value?: PreferenceDraft) => void
}) {
  const current = session.preference || ''
  const { previous, text } = draft ?? { previous: current, text: current }
  const dirty = text !== current
  const stale = previous !== current && dirty
  return (
    <div className="ws-stack" data-unsaved={dirty}>
      <SessionSummary session={session} />
      <div className="hr-meta">最近更新 {stamp(session.updated)}</div>
      <label className="ws-field">
        长期工作偏好
        <textarea
          maxLength={400}
          value={text}
          placeholder="例如，先给结论，再列出需要核实的依据。"
          aria-label="长期工作偏好"
          disabled={busy}
          onChange={(e) =>
            change(e.target.value === current ? undefined : { previous, text: e.target.value })
          }
        />
      </label>
      <p className="ws-muted">
        仅保存可跨项目使用的工作习惯。
        {connected
          ? '日后授权此员工使用模型时，将随岗位说明一起发送。'
          : '工作偏好和轮次仅保存在本机工作区。'}
        每单的资料和同事回复独立保存。
      </p>
      {stale && (
        <p className="ws-alert">
          另一窗口已更新偏好。请先复制草稿，再重新载入。当前偏好为「{current || '空'}」。
        </p>
      )}
      <div className="ws-row">
        <button
          className="ws-btn"
          disabled={!dirty || busy || stale}
          onClick={() =>
            send(
              {
                op: 'preference',
                owner: session.owner,
                session: session.id,
                text,
                previous,
                approved: true,
              },
              () => change(),
            )
          }
        >
          保存到本会话
        </button>
        {draft && (
          <button className="ws-btn" disabled={busy} onClick={() => change()}>
            {stale ? '重新载入' : '放弃偏好修改'}
          </button>
        )}
      </div>
      {connected && (
        <MemoryDesk
          company={company}
          owner={session.owner}
          session={session.id}
          busy={busy}
          canWrite={canWrite}
          tasks={tasks}
          onChanged={onChanged}
        />
      )}
      {connected && (
        <ExperienceDesk
          company={company}
          session={session}
          busy={busy}
          canWrite={canWrite}
          tasks={tasks}
          hasDraft={!!draft}
          copy={(text) => change({ previous: current, text })}
        />
      )}
    </div>
  )
}
function Intervention({ job, busy, send }: { job: Job68; busy: boolean; send: Action }) {
  const [ok, agree] = useState(false)
  const p = job.pending
  // Never reuse an operator tick after the destination or parameters change,
  // including a failed preview followed by a return to the original service.
  const preview = JSON.stringify([p?.destination, p?.args])
  useLayoutEffect(() => agree(false), [preview])
  if (!p || !['approval', 'uncertain'].includes(job.phase)) return null
  if (job.phase === 'uncertain')
    return (
      <div className="hr-warn ws-stack">
        <b>回执待核对 · {p.name}</b>
        <span>外部操作可能已经发生，请先检查服务记录和模型账单。系统不会自动重发。</span>
        <label>
          <input type="checkbox" checked={ok} onChange={(e) => agree(e.target.checked)} />
          已核对，结束整单及未完成的协作
        </label>
        <div>
          <button
            className="ws-btn"
            disabled={!ok || busy}
            onClick={() => send({ op: 'resolve', id: job.id, call: p.id, approved: true })}
          >
            核对并结束
          </button>
        </div>
      </div>
    )
  return (
    <div className="hr-warn ws-stack">
      <b>请核对本次 MCP 操作</b>
      {p.destination ? (
        <span>
          {p.destination.label} · {p.destination.origin} · {p.destination.tool}
        </span>
      ) : (
        <span>{p.error}</span>
      )}
      <pre>{JSON.stringify(p.args, null, 2)}</pre>
      <label>
        <input
          type="checkbox"
          disabled={!p.destination}
          checked={ok}
          onChange={(e) => agree(e.target.checked)}
        />
        允许向上述服务发送这些参数并执行一次，结果可返回员工模型
      </label>
      <div className="ws-row">
        {[true, false].map((allow) => (
          <button
            key={String(allow)}
            className={allow ? 'ws-primary' : 'ws-btn'}
            disabled={busy || (allow && (!p.destination || !ok))}
            onClick={() => send({ op: 'confirm', id: job.id, call: p.id, allow })}
          >
            {allow ? '确认执行一次' : '拒绝本次调用'}
          </button>
        ))}
      </div>
    </div>
  )
}
const events: Record<string, string> = {
  create: '已接单',
  plan: '制定计划',
  invitation: '发起协作邀请',
  answer: '回应邀请',
  objection: '提出异议',
  resolution: '记录取舍',
  sent: '发给同事',
  received: '收到协作',
  reply: '同事回复',
  error: '工具异常',
  tool: '调用工具',
  wake: '已接收补充证据',
  finish: '已交稿',
  help: '需要帮助',
  approval: '等待确认',
  recovery: '服务恢复',
  uncertain: '待核对',
  resolved: '已核对',
  stopped: '已停止',
  revoke: '已撤权',
}
const toolLabels: Record<string, string> = {
  unavailable: '不可用的工具',
  list_employees: '查看同事',
  inspect_team: '查看本单同事与工作摘要',
  invite_work: '邀请协作',
  respond_invite: '回应协作',
  raise_objection: '提出异议',
  resolve_objection: '处理异议',
  read_source: '读取原文',
  read_previous_draft: '查阅旧稿 · read_previous_draft',
  find: '查找资料',
  request_review: '请求复核',
  request_reviews: '多人并行复核',
  plan_work: '协商与动态拆解',
  propose_experience: '提议工作经验 · propose_experience',
  recall_experience: '查阅个人经验 · recall_experience',
  recall_memory: '查阅长期记忆 · recall_memory',
  search_knowledge: '核对组织知识出处 · search_knowledge',
  delegate_task: '委派任务',
  send_message: '发送消息',
  wait_for_event: '等待补充证据',
}
const reviewLabels = {
  done: '已回复',
  help: '需要帮助',
  stopped: '已停止',
  withheld: '权限变化，未转交',
}
function ReviewProgress({
  groups,
  names,
  stopped,
}: {
  groups: ReturnType<typeof reviewGroups73>
  names: (id: string) => string
  stopped: boolean
}) {
  return groups.map(({ key, owner, requests }, index) => {
    const answered = requests.filter((r) => r.answer).length
    const title = '多人并行复核 · 第 ' + (index + 1) + ' 组'
    return (
      <section key={key} className="ws-card ws-stack hr-review" aria-label={title}>
        <div className="hr-between">
          <h3>{title}</h3>
          <b role="status">
            已回信 {answered} / {requests.length}
          </b>
        </div>
        <progress aria-label={title + '回信进度'} value={answered} max={requests.length} />
        <small className="hr-meta">
          {names(owner)} 发起 · 回信数包含求助、停止和未转交的结果。
        </small>
        {requests.map(({ peer, question, answer }) => {
          const outcome = answer?.outcome ?? (answer ? 'done' : stopped ? 'stopped' : undefined)
          return (
            <article className="hr-capability" key={peer}>
              <div className="hr-between">
                <b>{names(peer)}</b>
                <span className={'hr-tag ' + (outcome === 'withheld' ? 'help' : outcome || '')}>
                  {outcome ? reviewLabels[outcome] : '等待回复'}
                </span>
              </div>
              <p className="hr-meta">问题 · {question}</p>
              {answer && outcome !== 'withheld' && <pre>{answer.text}</pre>}
            </article>
          )
        })}
      </section>
    )
  })
}

function History({
  root,
  state,
  group,
  names,
  busy,
  send,
  conversation,
  share,
  children,
}: {
  root: Job68
  state: Job68
  group: Job68[]
  names: (id: string) => string
  busy: boolean
  send: Action
  conversation: boolean
  share: ModuleProps['share']
  children: ReactNode
}) {
  const [ask, confirm] = useState('')
  const rows = useMemo(() => timeline70(group), [group])
  const toolName = (name: string) =>
    toolLabels[name] || root.tools?.find((g) => g.tool === name)?.name || name
  const threads = useMemo(() => invitationThreads(group, rows), [group, rows])
  const timeline = rows.filter(
    (e) => !conversation || ['sent', 'received', 'reply', 'invitation', 'answer', 'objection', 'resolution'].includes(e.type),
  )
  const reviews = reviewGroups73(timeline)
  const used = group.reduce((n, t) => n + t.attempts, 0)
  const tokens = group.reduce((n, t) => n + t.usage.input + t.usage.output, 0)
  const unknown = group.reduce((n, t) => n + t.usage.unknown, 0)
  const finished = group.every(finished68)
  const historical = state.continuedBy || state.review?.decision === 'returned'
  return (
    <section className="ws-stack">
      <div className="ws-card ws-stack">
        <div className="hr-between">
          <span className="hr-meta">
            {root.engine === 'model' ? '员工模型' : '本地演练'} · {names(root.owner)} ·{' '}
            {stamp(root.created)}
          </span>
          <b className={'hr-tag ' + (historical ? 'history' : state.phase)}>
            {workLabel(state)}
          </b>
        </div>
        <h3>{root.goal}</h3>
        {root.origin && (
          <p className="ws-muted">
            {root.origin.version ? '工作来源' : '转派来源'} · {workOrigins[root.origin.kind]} · <code>{root.origin.id}</code>
            。原任务与本单分别处理。
          </p>
        )}
        <div className="hr-metrics">
          <span>
            <b>
              {used} / {root.limit}
            </b>
            总决策轮数
          </span>
          <span>
            <b>{new Set(group.map((t) => t.owner)).size}</b>实际参与员工
          </span>
          <span>
            <b>{tokens.toLocaleString()}</b>已知 Token{unknown ? ' · ' + unknown + ' 次不全' : ''}
          </span>
        </div>
        <details>
          <summary>本单原文及授权范围</summary>
          <p>参与范围 · {root.team.map(names).join('、')}</p>
          {!!root.memoryOwners?.length && (
            <div>
              <p>派工时获准查阅长期记忆 · {root.memoryOwners.map(names).join('、')}</p>
              <small className="hr-meta">实际查阅见工作记录中的 recall_memory。</small>
            </div>
          )}
          {!!root.experienceOwners?.length && (
            <div>
              <p>派工时获准查阅个人经验 · {root.experienceOwners.map(names).join('、')}</p>
              <small className="hr-meta">
                授权由员工按需使用。实际调用请在员工后台的工作记录中核对 recall_experience。
              </small>
            </div>
          )}
          <pre>{root.source || '未附资料'}</pre>
          {root.tools?.map((g) => (
            <div className="hr-between" key={g.id}>
              <span>
                {g.name} · {g.owners.map(names).join('、')}
              </span>
              {!finished && (
                <button className="ws-btn" disabled={busy} onClick={() => confirm(g.id)}>
                  撤权并停单
                </button>
              )}
            </div>
          ))}
        </details>
        {group
          .filter((t) => t.pending)
          .map((t) => (
            <div key={t.id}>
              <b>{names(t.owner)}</b>
              <Intervention key={t.phase + ':' + t.pending!.id} job={t} busy={busy} send={send} />
            </div>
          ))}
        {root.result && (
          <div className="hr-result">
            <pre>{root.result}</pre>
          </div>
        )}
        {children}
        <div className="ws-row">
          {root.phase === 'done' && (
            <>
              <button className="ws-primary" onClick={() => saveText(root)}>
                <Download size={15} />
                下载 Markdown
              </button>
              <button
                className="ws-btn"
                onClick={() => share(58, '员工交稿', root.result, root.goal)}
              >
                转到桌面操作
              </button>
            </>
          )}
          {finished ? (
            <button className="ws-btn" disabled={busy} onClick={() => confirm('remove')}>
              清除工作单
            </button>
          ) : (
            !group.some((t) => t.phase === 'uncertain') && (
              <button className="ws-btn" disabled={busy} onClick={() => confirm('stop')}>
                停止整单
              </button>
            )
          )}
        </div>
        {ask && (
          <div className="hr-warn ws-stack">
            <p>
              {ask === 'remove'
                ? '将清除本单原文、讨论和成果。会话与账单保留，无法撤销。'
                : ask === 'stop'
                  ? '确认停止本单的全部工作？已发出的请求可能产生费用。'
                  : '确认撤回此工具并停止整单？已完成的操作无法撤销。'}
            </p>
            {ask === 'remove' && root.review?.decision === 'returned' && (
              <p>若已授权返工单查阅旧稿，清除本单不会删除返工单保存的旧稿副本。</p>
            )}
            <div className="ws-row">
              <button className="ws-btn" onClick={() => confirm('')}>
                取消
              </button>
              <button
                className="ws-btn"
                disabled={busy}
                onClick={() =>
                  send(
                    {
                      op: ask === 'stop' || ask === 'remove' ? ask : 'revoke',
                      id: root.id,
                      grant: ask,
                      approved: true,
                    },
                    () => confirm(''),
                  )
                }
              >
                {ask === 'remove' ? '确认清除' : '确认停止'}
              </button>
            </div>
          </div>
        )}
      </div>
      <ToolActivity group={group} rows={rows} names={names} toolName={toolName} stamp={stamp} />
      <NegotiationProgress root={root} names={names} />
      <InvitationProgress threads={threads} names={names} stamp={stamp} />
      <ReviewProgress groups={reviews} names={names} stopped={root.phase === 'stopped'} />
      <div className="ws-card ws-stack">
        <h3>
          {conversation ? '同事之间的消息' : '工作记录'} · {timeline.length}
        </h3>
        {timeline.length === 0 && (
          <p className="ws-muted">本单还没有协作消息。员工模型根据任务决定是否找同事讨论。</p>
        )}
        <ol className="hr-events">
          {timeline.map((e) => (
            <li key={e.taskId + ':' + e.index}>
              <time>{stamp(e.at)}</time>
              <div>
                <b>
                  {names(e.owner)} · {events[e.type] || e.type}
                </b>
                {e.peer ? ' · ' + names(e.peer) : ''}
                {e.name ? ' · ' + toolName(e.name) : ''}
                {['invite_work', 'respond_invite', 'raise_objection', 'resolve_objection'].includes(e.name ?? '') && e.type !== 'error' ? (
                  <div className="hr-meta">
                    {e.version && '第 ' + e.version + ' 版'}
                    {e.part && ' · ' + e.part}
                    {e.decision && ' · ' + decisionLabels[e.decision]}
                    {e.outcome && (!e.decision || e.decision === 'accept') &&
                      ' · ' + reviewLabels[e.outcome]}
                    {e.type === 'answer' && e.decision === 'accept' && (
                      <details>
                        <summary>查看回应</summary>
                        <pre>{e.text}</pre>
                      </details>
                    )}
                  </div>
                ) : e.name === 'plan_work' && (e.version || e.type === 'tool') ? (
                  <span className="hr-meta">
                    {e.version ? '第 ' + e.version + ' 版' : '已派工'}
                    {e.part && ' · ' + e.part}
                    {e.outcome && ' · ' + reviewLabels[e.outcome]}
                  </span>
                ) : conversation && e.name !== 'request_reviews' ? (
                  <pre>{e.text}</pre>
                ) : (
                  <details>
                    <summary>查看记录</summary>
                    {e.args && !!Object.keys(e.args).length && (
                      <pre>{JSON.stringify(e.args, null, 2)}</pre>
                    )}
                    <pre>{e.outcome === 'withheld' ? reviewLabels.withheld : e.text}</pre>
                  </details>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export function HarnessDesk({
  c,
  mutate,
  canWrite,
  duty,
  navigate,
  seed,
  notify,
  share,
  module: page = 71,
}: ModuleProps & { module?: number }) {
  const [board, show] = useState<Board68>(empty)
  const [writeError, warn] = useState(''),
    [readError, report] = useState(''),
    [busy, working] = useState(false),
    [loaded, ready] = useState(false)
  const error = writeError || readError
  // A staff link selects the employee tab only. It carries no order material.
  const fromEmployee = page === 68 && seed?.name === '员工编号'
  const directRoot = page === 72 ? seed?.workRoot : undefined
  const material =
    fromEmployee || directRoot || (seed?.transfer && seed.transfer.company !== c.id)
      ? undefined
      : seed
  const [origin, link] = useState(() => material?.transfer?.origin)
  const [followUp, setFollowUp] = useState<{ continuedFrom: string } | ReworkDraft>()
  const continuedFrom = followUp && 'continuedFrom' in followUp ? followUp.continuedFrom : undefined
  const rework = followUp && 'reworkOf' in followUp ? followUp : undefined
  const leader = origin ? material?.lead : undefined
  const [goal, setGoal] = useState(material?.goal || (!material ? sample.goal : '')),
    [source, setSource] = useState(material?.text ?? sample.source)
  const [engine, mode] = useState<'model' | 'local'>(origin ? 'model' : 'local')
  const [limit, setLimit] = useState(12)
  const [demo, setDemo] = useState<Demo['id']>()
  const [pendingSample, askReplace] = useState<Demo>()
  const replaceSample = !!pendingSample
  const [drafts, setDrafts] = useState<Record<string, PreferenceDraft>>({})
  const [edited, mark] = useState(!!material)
  const [selection, pick] = useState(directRoot ?? ''),
    [employee, select] = useState(fromEmployee ? seed.text : '')
  const [consent, grant] = useState('')
  const [id, renew] = useState(uid)
  const active = active68(c)
  const [owner, lead] = useState(leader ?? active[0]?.id ?? '')
  const [team, choose] = useState(() => (leader ? [leader] : active.slice(0, 2).map((s) => s.id)))
  const [permissions, allow] = useState<string[]>([])
  const [sandbox, showSandbox] = useState(false)
  const [access, setAccess] = useState<{ scope: string; grants: ExperienceGrant[] }>()
  const seq = useRef(0),
    lock = useRef(false)
  const [cycle, update] = useState(0)
  const [draftKey, resetMemory] = useState(uid)
  const names = (who: string) =>
    active.find((s) => s.id === who)?.name ||
    board.employees.find((e) => e.id === who)?.name ||
    '已离岗员工'
  const roots = board.tasks
    .filter((t) => !t.parent)
    .slice()
    .reverse()
  const selected = roots.find((t) => t.id === selection) || (selection ? undefined : roots[0])
  const selectedGroup = useMemo(
    () => (selected ? board.tasks.filter((t) => t.root === selected.id) : []),
    [board.tasks, selected],
  )
  const priorId = continuedFrom ?? rework?.reworkOf
  const previous = priorId ? roots.find((t) => t.id === priorId) : undefined
  const successor = previous?.continuedBy
    ? roots.find((t) => t.id === previous.continuedBy && t.continuedFrom === previous.id)
    : undefined
  const unclosed = roots.filter((t) => !finished68(t))
  const waiting = useMemo(() => workAttention(board.tasks), [board.tasks])
  const connected = !!duty
  const selectedEmployee = active.find((s) => s.id === (employee || owner)) ?? active[0]
  const rows = connected ? board.sessions : c.employeeSessions
  const sessions = useMemo(() => new Map(rows?.map((s) => [s.owner, s])), [rows])
  const account = selectedEmployee && sessions.get(selectedEmployee.id)
  let registry: ReturnType<typeof imported69> = []
  let problem = ''
  try {
    registry = imported69(c, sandbox)
  } catch {
    problem = '插件目录不可读，请在插件中心检查本机记录。'
  }
  const employees = active.filter((s) => team.includes(s.id)).map(person68)
  const paid = engine === 'model'
  const toolRevision = useToolRevision(c.id)
  const definitions = paid ? toolSelectionKey(registry) : ''
  // The same public id can be reused after an upgrade or a rollback. Forget
  // previous selections before displaying a different directory.
  useLayoutEffect(() => {
    if (!paid) return
    allow((prior) => (prior.length ? [] : prior))
    grant('')
  }, [paid, definitions, toolRevision])
  const parallelDemo = !paid && demo === 'parallel'
  const negotiate = !paid && demo === 'negotiation'
  const teamLimit = negotiate ? 3 : parallelDemo ? 5 : 8
  const reviewers = employees.filter((member) => member.id !== owner)
  const minTurns = 4 + 2 * reviewers.length
  const demoTeam =
    !paid && page === 71
      ? active.filter((s) => person68(s).profile.tools.includes('build_brief')).slice(0, 3)
      : []
  const reviewIssue = negotiate
    ? reviewers.length !== 2
      ? '协商演练需要 1 位负责人和 2 位同事，请调整参与人。'
      : limit < 11
        ? '协商演练至少需要 11 轮，请提高整单决策上限。'
        : ''
    : !parallelDemo
      ? ''
      : reviewers.length < 2 || reviewers.length > 4
        ? '多人并行复核需要负责人和 2 至 4 位同事，请调整参与人。'
        : limit < minTurns
          ? '本次演练至少需要 ' + minTurns + ' 轮，请提高整单决策上限。'
          : ''
  const aliases = employees.map((e) => {
    const staff = c.staff.find((s) => s.id === e.id)
    const info = gateway(staff, 'draft_markdown')
    const r = info?.routes.find((route) => route.alias === info.model)
    return {
      owner: e.id,
      alias: r?.alias || '',
      model: r?.model || '',
      destination: r?.destination || '',
    }
  })
  const prefs = employees.map((e) => ({
    owner: e.id,
    text: sessions.get(e.id)?.preference || '',
  }))
  // A selection is meaningful only while this exact roster and the
  // employee's session are visible in the model dispatch form.
  const scope = JSON.stringify([
    c.id,
    page,
    connected,
    engine,
    owner,
    employees.map((e) => [e.id, sessions.get(e.id)?.id]),
  ])
  const memoryIndex = useMemoryIndex({
    company: c.id,
    members: employees.flatMap(({ id }) => {
      const session = sessions.get(id)
      return session ? [{ owner: id, session: session.id }] : []
    }),
    enabled: connected && loaded && paid && page === 71,
    scope,
    cycle,
    draftKey,
  })
  const experience =
    paid && connected && page === 71 && access?.scope === scope ? access.grants : []
  useEffect(() => {
    if (access && access.scope !== scope) {
      setAccess(undefined)
      grant('')
    }
  }, [access, scope])
  const keyFor = (id: string, owner: string) => JSON.stringify([id, owner])
  const grants = paid
    ? registry
        .map(({ id, kind, item, owners }) => ({
          id,
          kind,
          item,
          owners: owners.filter((w) => team.includes(w) && permissions.includes(keyFor(id, w))),
        }))
        .filter((g) => g.owners.length)
    : []
  const order = {
    id,
    owner,
    employees,
    engine,
    limit,
    ...(parallelDemo ? { parallelReviews: true } : {}),
    ...(negotiate ? { negotiation: true } : {}),
    goal,
    source,
    grants,
    routes: paid ? aliases : [],
    preferences: paid ? prefs : [],
    ...(experience.length ? { experience } : {}),
    ...(memoryIndex.grants.length ? { memories: memoryIndex.grants } : {}),
    ...(followUp ?? (origin ? { origin } : {})),
  }
  const signature = JSON.stringify(order)
  const previousVersion = rework?.deliveryVersion
  const deliveryError = useMemo(
    () => previousVersion ? deliveryIssue(previous, board.tasks, previousVersion) : '',
    [previous, board.tasks, previousVersion],
  )
  const followUpError = rework
    ? deliveryError || reworkIssue(rework, previous, source)
    : continuedFrom
      ? continuationIssue(previous, board.tasks, source)
      : ''
  const issue = !connected
    ? '请用运行包启动本机服务。'
    : !loaded
      ? '正在连接员工后台…'
      : !employees.length || !team.includes(owner) || active.every((p) => p.id !== owner)
        ? followUp ? '原负责人已离岗，无法继续派工。' : '请选择本单负责人。'
        : !goal.trim() || goal.length > 1200
          ? '请填写 1 至 1,200 字的目标。'
          : source.length > 12000 || (!paid && !source.trim())
            ? '演练需要原文。每单资料上限为 12,000 字。'
            : paid && !gateway()
              ? '请在本机服务配置模型并重启。'
              : paid && aliases.some((r) => !r.alias)
                ? '参与人中有员工未开启模型写稿，或模型不可用。'
                : paid && !remaining(c)
                  ? '公司模型额度不足，请先到秘书简报设置预算。'
                  : memoryIndex.issue ||
                    followUpError ||
                    reviewIssue ||
                    (!paid && employees.some((p) => !p.profile.tools.includes('build_brief'))
                      ? '请为演练参与人开启私聊摘录权限。'
                      : grants.length > 16
                        ? '每单最多选择 16 项工具。'
                        : pluginSelectionIssue(grants))
  useEffect(() => {
    if ((paid || followUp) && (page !== 71 || issue || consent !== signature)) grant('')
  }, [paid, followUp, page, issue, consent, signature])
  // The desk is keyed by company. Ignore an in-flight write after it closes.
  useEffect(
    () => () => {
      seq.current++
    },
    [],
  )
  useEffect(() => {
    if (!connected) return
    let stale = false,
      timer: number,
      timeout: number,
      revision = board.revision,
      pending: AbortController | undefined
    async function refresh() {
      if (!lock.current) {
        const n = ++seq.current
        const ctrl = new AbortController()
        pending = ctrl
        timeout = window.setTimeout(() => ctrl.abort(), 10000)
        try {
          const next:
            | Board68
            | { unchanged: true; revision: string }
            | { sessionsOnly: true; revision: string; sessions: Board68['sessions'] } =
            await callHarness(
              c.id,
              { op: 'read', ifRevision: revision, sessionChanges: true },
              ctrl.signal,
            )
          if (!stale && n === seq.current) {
            if ('unchanged' in next) {
              if (!revision || revision !== next.revision) {
                revision = undefined
                throw Error('看板版本已失效，正在重新读取。')
              }
            } else if ('sessionsOnly' in next) {
              revision = next.revision
              show((current) => ({ ...current, sessions: next.sessions, revision: next.revision }))
            } else {
              revision = next.revision
              show(next)
            }
            ready(true)
            report('')
          }
        } catch (e) {
          if (!stale && n === seq.current) {
            ready(false)
            report(ctrl.signal.aborted ? '读取员工后台超时，请重试。' : (e as Error).message)
          }
        } finally {
          clearTimeout(timeout)
          pending = undefined
        }
      }
      if (!stale) timer = window.setTimeout(refresh, unclosed.length ? 900 : 4500)
    }
    void refresh()
    return () => {
      stale = true
      pending?.abort()
      clearTimeout(timeout)
      clearTimeout(timer)
    }
  }, [c.id, connected, cycle, !!unclosed.length])
  useEffect(() => {
    const sync = () => {
      grant('')
      update((v) => v + 1)
    }
    window.addEventListener('storage', sync)
    window.addEventListener('consors:plugin-change', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('consors:plugin-change', sync)
    }
  }, [])
  const alert = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error) alert.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error])
  function edit() {
    askReplace(undefined)
    grant('')
    mark(true)
    renew(uid())
  }
  function loadDemo(next: Demo) {
    if (busy || paid || followUp || demoTeam.length < 3) return
    const known = demos.some((item) => item.sample.source === source && item.sample.goal === goal)
    if (!replaceSample && !known && (source || goal)) {
      askReplace(next)
      grant('')
      return
    }
    lead(demoTeam[0].id)
    choose(demoTeam.map((member) => member.id))
    setGoal(next.sample.goal)
    setSource(next.sample.source)
    setLimit(next.limit)
    setDemo(next.id)
    edit()
  }
  function resetFollowUp(job?: Job68, draft?: ReworkDraft) {
    // Never spread an earlier order. Only local rehearsals preselect colleagues.
    const person = job?.owner ?? active[0]?.id ?? ''
    link(undefined)
    resetMemory(uid())
    setFollowUp(job ? draft ?? { continuedFrom: job.id } : undefined)
    lead(person)
    choose(
      job?.engine === 'local'
        ? active.filter((s) => job.team.includes(s.id)).map((s) => s.id)
        : [person],
    )
    mode(job?.engine ?? 'local')
    setDemo(job?.negotiation ? 'negotiation' : job?.parallelReviews ? 'parallel' : undefined)
    setLimit(job?.engine === 'local' ? job.limit : 12)
    setGoal(job?.goal ?? '')
    setSource('')
    allow([])
    setAccess(undefined)
    askReplace(undefined)
    grant('')
    mark(!!job)
    renew(uid())
    warn('')
  }
  function leaveFollowUp(target: string) {
    pick(target)
    resetFollowUp()
    navigate?.(72)
  }
  const send: Action = async (data, next) => {
    if (lock.current) return
    if (canWrite && !canWrite() && !['stop', 'revoke'].includes(String(data.op)))
      return warn('存档已过期，请刷新后再操作。')
    if (!connected) {
      if (data.op !== 'preference' || !account) return
      const saved = mutate((current) => {
        const session = employeeSession(current, account.owner)
        if (session?.id !== data.session || (session?.preference || '') !== data.previous)
          throw Error('该会话已有更新，请重新核对偏好。')
        setEmployeePreference(current, account.owner, String(data.text))
      })
      if (saved) {
        warn('')
        next?.()
      } else warn('未能保存，请检查本机存档和已确认偏好。')
      return
    }
    lock.current = true
    working(true)
    warn('')
    const request = ++seq.current
    const checkReceipt = receiptFor(data)
    try {
      if (data.op === 'submit' || data.op === 'continue' || data.op === 'rework')
        localStorage.setItem(marker68(c.id), '1')
      const result = await callHarness(
        c.id,
        data,
        checkReceipt ? AbortSignal.timeout(10000) : undefined,
      )
      if (request !== seq.current) return
      if (checkReceipt) {
        checkReceipt(result)
        // Only a fresh board can report the current work and delivery status.
        ready(false)
      } else {
        show(result)
        ready(true)
      }
      report('')
      next?.()
    } catch (e) {
      if (request !== seq.current) return
      if (checkReceipt) {
        grant('')
        ready(false)
        const hint = data.op === 'wake' ? '核对事件和唤醒状态'
          : data.op === 'acceptDelivery' ? '核对验收结果' : '核对是否已接单'
        warn((e as Error).message + ' 请先刷新员工后台，' + hint + '。')
      } else {
        if (data.op === 'confirm') {
          // A credential-only change can invalidate an approval without
          // changing the work revision. Force one fresh preview after denial.
          show((current) => ({ ...current, revision: undefined }))
          ready(false)
        }
        warn((e as Error).message)
      }
    } finally {
      working(false)
      lock.current = false
      update((x) => x + 1)
    }
  }
  function submit() {
    if (issue || replaceSample || consent !== signature) return
    if (paid && grants.length) {
      // A write in another tab can precede delivery of the storage event.
      let latest
      try {
        latest = toolSelectionKey(imported69(c, sandbox))
      } catch {
        // The previous directory cannot authorize a run if reading failed.
      }
      if (latest !== definitions) {
        allow([])
        grant('')
        return warn('工具版本或授权范围已变化，请重新选择工具并核对本单。')
      }
    }
    const op = rework ? 'rework' : continuedFrom ? 'continue' : 'submit'
    send({ ...order, approved: true, op }, () => {
      pick(id)
      if (followUp) resetFollowUp()
      else {
        resetMemory(uid())
        if (origin) {
          link(undefined)
          setGoal('')
          setSource('')
        }
        renew(uid())
        mark(false)
        grant('')
        allow([])
        setAccess(undefined)
      }
      notify('本机服务已接单，可在员工后台查看进度。')
      navigate?.(72)
    })
  }
  function followUpActions(root: Job68) {
    const shared = {
      root,
      tasks: board.tasks,
      busy: busy || !loaded || !connected,
      available: active.some((person) => person.id === root.owner),
      edited,
      pick,
    }
    const prepared = rework?.reworkOf === root.id && rework.deliveryVersion === root.deliveryVersion
    return (
      <>
        <ContinuationActions
          {...shared}
          prepared={continuedFrom === root.id}
          start={() => {
            if (continuedFrom !== root.id) resetFollowUp(root)
            navigate?.(71)
          }}
        />
        <DeliveryReview
          key={page}
          {...shared}
          prepared={prepared}
          accept={send}
          start={(next) => {
            if (!prepared) resetFollowUp(root, next)
            navigate?.(71)
          }}
        />
      </>
    )
  }
  function teamPicker() {
    return (
      <div className="ws-stack">
        <div className="hr-between">
          <h3>
            <Users size={17} />
            可参与的同事
          </h3>
          <small>
            {employees.length} / {teamLimit} 人
          </small>
        </div>
        <div className="hr-people">
          {active.map((member, i) => {
            const on = team.includes(member.id)
            return (
              <label key={member.id} className={on ? 'hr-selected' : ''}>
                <input
                  type="checkbox"
                  checked={on}
                  aria-label={'允许' + member.name + '参与'}
                  disabled={member.id === owner || (!on && employees.length >= teamLimit) || busy}
                  onChange={() => {
                    if (on && followUp) allow([])
                    choose(toggle(team, member.id))
                    edit()
                  }}
                />
                <span className={'hr-avatar a' + (i % 4)}>{member.name.slice(-1)}</span>
                <div>
                  <b>{member.name}</b>
                  <small>{member.id === owner ? '负责人' : member.role}</small>
                </div>
              </label>
            )
          })}
        </div>
        <p className="ws-muted">
          {parallelDemo || negotiate
            ? '负责人读取原文并汇总。每位同事使用自己的会话，可见本单原文和发给自己的问题。'
            : '负责人可以在名单内选择协作者。委派会共享本单原文、目标和协作消息。每人只使用自己的会话。'}
        </p>
      </div>
    )
  }
  function toolbox() {
    return (
      <div className="ws-stack">
        <div className="hr-between">
          <h3>
            <Backpack size={18} />
            本单工具
          </h3>
          <small>{paid ? grants.length + ' 项扩展已选' : '演练只使用内置工具'}</small>
        </div>
        <p className="ws-muted">
          默认可读取和查找本单资料、查看参与人、请求复核、委派和发送消息。模型可加载选中的技能说明，调用本地插件或向你申请一次
          MCP 操作。
        </p>
        <label>
          <input type="checkbox" checked={sandbox} disabled={!paid || busy}
            onChange={(e) => showSandbox(e.target.checked)} />
          显示服务所在机器的沙箱工具。需管理员启用，每项按人授权、逐次确认。切换后请重选工具。
        </label>
        {sandbox && (
          <p className="ws-muted">
            只用公开网页和可转交给模型的资料。遇到敏感步骤请在「动态浏览器」的专用窗口自行操作，切勿填写密码或验证码。
          </p>
        )}
        {problem && <p className="ws-alert">{problem}</p>}
        {registry.length === 0 && (
          <p>
            暂无扩展。请先在「技能市场」安装并授权技能或 MCP
            工具，或在「插件中心」启用允许转交结果的插件并分配给员工。
          </p>
        )}
        {registry.map((g) => (
          <div className="hr-capability" key={g.id}>
            <span className="hr-meta">
              {g.kind === 'mcp' ? 'MCP' : g.kind === 'skill' ? 'Skill' : '插件'}
            </span>
            <h4>{g.item.name}</h4>
            <p className="ws-muted">{g.about}</p>
            <details>
              <summary>核对定义</summary>
              <pre>{JSON.stringify(g.item, null, 2)}</pre>
            </details>
            <div className="ws-row">
              {employees
                .filter((e) => g.owners.includes(e.id))
                .map((e) => {
                  const k = keyFor(g.id, e.id)
                  return (
                    <label key={e.id}>
                      <input
                        type="checkbox"
                        aria-label={g.item.name + '授权给' + e.name}
                        disabled={!paid || busy}
                        checked={paid && permissions.includes(k)}
                        onChange={() => {
                          edit()
                          allow(toggle(permissions, k))
                        }}
                      />
                      {e.name}
                    </label>
                  )
                })}
              {!g.owners.some((member) => team.includes(member)) && (
                <small>尚未为本单成员分配此工具。</small>
              )}
            </div>
          </div>
        ))}
        <div className="ws-row">
          <button className="ws-btn" onClick={() => navigate?.(14)}>
            打开技能市场
          </button>
          <button className="ws-btn" onClick={() => navigate?.(55)}>
            打开插件中心
          </button>
        </div>
      </div>
    )
  }
  const tabsRow = (
    <div className="hr-tabs">
      {tabs.map((name, i) => (
        <button
          key={name}
          aria-label={'进入' + name}
          aria-current={page === i + 68 ? 'step' : undefined}
          onClick={() => navigate?.(68 + i)}
        >
          {name}
        </button>
      ))}
    </div>
  )
  const enginePicker = (
    <div className="hr-mode">
      {(['local', 'model'] as const).map((m) => (
        <button
          key={m}
          className="ws-btn"
          aria-pressed={engine === m}
          disabled={busy || !!followUp || (!!origin && m === 'local')}
          onClick={() => {
            if (engine !== m) {
              mode(m)
              setDemo(undefined)
              allow([])
              edit()
            }
          }}
        >
          {m === 'local' ? '本地演练' : '员工模型'}
        </button>
      ))}
    </div>
  )
  const notice = {
    previous,
    busy,
    empty: !source,
    copy(text: string) {
      setSource(text)
      edit()
    },
  }
  const draft = (
    <section className="ws-stack">
      <div className="ws-card ws-stack">
        <div className="hr-between">
          <h3>
            <Send size={17} />
            给员工派工
          </h3>
          {enginePicker}
        </div>
        {continuedFrom && (
          <ContinuationNotice
            {...notice}
            cancel={() => leaveFollowUp(continuedFrom)}
            openNext={successor ? () => leaveFollowUp(successor.id) : undefined}
          />
        )}
        {rework && (
          <ReworkNotice
            {...notice}
            draft={rework}
            issue={deliveryError}
            update={(next) => {
              setFollowUp(next)
              edit()
            }}
            cancel={() => leaveFollowUp(rework.reworkOf)}
          />
        )}
        {origin && (
          <div className="hr-capability">
            <b>{workOrigins[origin.kind]}转自主派工 · 待授权</b>
            <p>
              来源 <code>{origin.id}</code>
              。本单独立执行，原任务与审批保持不变。请核对负责人、材料、可联系的同事、工具和整单轮次。
            </p>
            <button
              className="ws-btn"
              disabled={busy}
              onClick={() => {
                link(undefined)
                edit()
              }}
            >
              解除来源关联，保留草稿
            </button>
          </div>
        )}
        <p className="ws-muted">
          {paid
            ? '员工可查看本单同事的工作摘要、拆分任务、邀请协作或同时请 2 至 4 位同事复核。收到邀请的同事可接受、拒绝或提出其他方案。接受后才能在该分项读取本单原文。'
            : followUp
              ? '本地演练使用原单的固定步骤，不调用模型。可重新选择参与的同事。'
              : '本地演练使用固定步骤，不调用模型。默认由一位同事复核，也可任选下列一种模式。'}
        </p>
        {!paid && !followUp && (
          <div className="hr-capability hr-review-mode">
            {demos.map((item) => (
              <div className="hr-between" key={item.id}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={item.label}
                    checked={demo === item.id}
                    disabled={busy}
                    onChange={(e) => {
                      setDemo(e.target.checked ? item.id : undefined)
                      edit()
                    }}
                  />
                  {item.label}
                </label>
                <button
                  className="ws-btn"
                  disabled={busy || replaceSample || demoTeam.length < 3}
                  onClick={() => loadDemo(item)}
                >
                  {item.action}
                </button>
              </div>
            ))}
            <p className="hr-meta">
              {demoTeam.length < 3
                ? '载入示例需要至少 3 名有私聊摘录权限的在岗员工。'
                : '示例使用书店开放日资料、1 名负责人和 2 名同事。载入后仍需授权派工。'}
            </p>
            {pendingSample && (
              <div className="hr-warn" role="alert">
                <p>{pendingSample.action}将替换当前目标、资料、人员和轮次上限。</p>
                <div className="ws-row">
                  <button className="ws-btn" onClick={() => askReplace(undefined)}>
                    保留当前输入
                  </button>
                  <button className="ws-btn" onClick={() => loadDemo(pendingSample)}>
                    确认载入示例
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        <div className="hr-form">
          <label className="ws-field">
            负责人
            <select
              aria-label="工作单负责人"
              value={owner}
              disabled={busy || !!followUp}
              onChange={(e) => {
                lead(e.target.value)
                choose([e.target.value, ...team.filter((id) => id !== e.target.value)].slice(0, 8))
                edit()
              }}
            >
              {followUp && !active.some((s) => s.id === owner) && (
                <option value={owner}>原负责人已离岗</option>
              )}
              {active.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.role}
                </option>
              ))}
            </select>
          </label>
          <label className="ws-field">
            整单决策上限
            <select
              aria-label="整单决策上限"
              value={limit}
              disabled={busy}
              onChange={(e) => {
                setLimit(Number(e.target.value))
                edit()
              }}
            >
              {Array.from(new Set([6, 8, 10, 11, 12, 16, 24, limit])).map((n) => (
                <option value={n} key={n}>
                  {n} 轮 · 包含所有协作
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="ws-field">
          工作目标
          <textarea
            aria-label="工作目标"
            readOnly={!!followUp}
            disabled={busy}
            maxLength={1200}
            value={goal}
            onChange={(e) => {
              setGoal(e.target.value)
              edit()
            }}
            placeholder="描述需要交付的结果"
          />
        </label>
        <label className="ws-field">
          授权资料
          <textarea
            rows={4}
            aria-label="授权资料"
            disabled={busy}
            maxLength={12000}
            value={source}
            onChange={(e) => {
              setSource(e.target.value)
              edit()
            }}
            placeholder="仅粘贴本单成员可以共同查看的资料"
          />
        </label>
        <div className="hr-between">
          <small className="hr-meta">{source.length.toLocaleString()} / 12,000 字</small>
          <button
            className="link"
            disabled={busy}
            onClick={() => {
              setSource('')
              if (!followUp) setGoal('')
              edit()
            }}
          >
            {followUp ? '清空资料' : '清空输入'}
          </button>
        </div>
      </div>
      <div className="ws-card ws-stack">
        {teamPicker()}
        {negotiate && (
          <div className="hr-capability hr-review-mode" role="status">
            <b>协商演练 · 3 人，至少 11 轮</b>
            <p>
              首行写时间地点，名额另起一行写「确认：预约名额为 N
              人。」示例中初稿和确认稿人数不同，负责人只改派名额核对。
            </p>
          </div>
        )}
        {parallelDemo && (
          <div className="hr-capability hr-review-mode" role="status">
            <b>本单复核人 · {reviewers.map((person) => person.name).join('、') || '尚未选择'}</b>
            <p>前 8 条非空行按名单轮流分配，不足时复用已有行。按名单顺序汇总回复。</p>
            {reviewers.length >= 2 && reviewers.length <= 4 && (
              <small className="hr-meta">至少 {minTurns} 轮 · 负责人 4 轮，每位同事 2 轮</small>
            )}
          </div>
        )}
        {paid && (
          <>
            <div className="hr-between">
              <h4>本单扩展 · {grants.length} 项</h4>
              <button className="ws-btn" onClick={() => navigate?.(69)}>
                配置工具授权 <ChevronRight size={15} />
              </button>
            </div>
            {grants.map((g) => (
              <p key={g.id}>
                {g.item.name} · {g.owners.map(names).join('、')}
              </p>
            ))}
            <h4>模型接收范围 · 公司可用 {remaining(c)} 次</h4>
            <MemoryChoice index={memoryIndex} names={names} busy={busy} onChange={edit} />
            {connected && (
              <p className="ws-muted">
                每人可选一条已确认经验，也可不选。授权后由本人按需要调用 recall_experience
                查阅，内容可能发给本人的模型。调用后可在「员工后台 →
                工作记录」核对。更换成员或离开派工页需重新选择。
              </p>
            )}
            {aliases.map((r, i) => (
              <div key={r.owner} className="hr-capability">
                <b>
                  {names(r.owner)} · {r.model || '不可用'}
                </b>
                <p>{r.destination}</p>
                <p className="ws-muted">岗位说明 · {employees[i].profile.system || '默认'}</p>
                <p className="ws-muted">已确认偏好 · {prefs[i].text || '暂未设置'}</p>
                {connected && sessions.has(r.owner) && (
                  <ExperienceChoice
                    key={scope}
                    company={c.id}
                    session={sessions.get(r.owner)!}
                    busy={busy}
                    name={names(r.owner)}
                    value={experience.find((g) => g.owner === r.owner)?.id || ''}
                    choose={(id) => {
                      const next = experience.filter((g) => g.owner !== r.owner)
                      if (id) next.push({ owner: r.owner, session: sessions.get(r.owner)!.id, id })
                      setAccess({ scope, grants: next })
                      edit()
                    }}
                  />
                )}
              </div>
            ))}
            <p className="ws-muted">
              服务会将目标、员工岗位与偏好、工具定义和本单相关历史发送到相应模型。原文、技能内容、工具结果及同事回复可能随后续决策发出。每轮另计公司额度，MCP
              每次执行前单独确认。
            </p>
          </>
        )}
        <p className="ws-muted">
          原文、执行记录和交付保留在本机服务。关闭页面后可继续，服务要保持运行。重启时会恢复可继续的任务，可能使用已授权的剩余额度。
        </p>
        {issue && (
          <p className="ws-alert" role="status">
            {issue}
          </p>
        )}
        <label>
          <input
            type="checkbox"
            aria-label="授权本工作单"
            disabled={!!issue || busy || replaceSample}
            checked={consent === signature}
            onChange={(e) => grant(e.target.checked ? signature : '')}
          />
          已核对人员、资料、工具和上限，允许本机服务
          {paid
            ? '沿用各自已确认的偏好、按需查阅本单所选经验和长期记忆并调用所列模型处理本单'
            : '执行本次零费用演练'}
        </label>
        <div className="ws-row">
          <button
            className="ws-primary"
            disabled={!!issue || busy || replaceSample || consent !== signature}
            onClick={submit}
          >
            <Play size={15} />
            {rework ? '授权并返工' : continuedFrom ? '授权并续办' : '授权并派工'}
          </button>
          <button className="ws-btn" onClick={() => navigate?.(72)}>
            查看后台工作单
          </button>
        </div>
      </div>
    </section>
  )
  return (
    <div
      className="hr-panel ws-stack"
      data-unsaved={edited || Object.keys(drafts).length > 0 || undefined}
    >
      {tabsRow}
      {!connected && page !== 68 && (
        <div className="hr-warn ws-stack">
          <b>后台执行需要本机服务</b>
          <p>
            请在完整运行包目录执行 make start，打开终端显示的网址，进入「经营工作台 →
            自主派工」。Mac 应用可选择「连接本机服务」。需要 MCP 示例时改用 make tools。
          </p>
          <p>当前页面仅供查看。离线公司和本机服务的浏览器存档相互独立。</p>
        </div>
      )}
      {error && (
        <div ref={alert} role="alert" className="hr-warn hr-between">
          {error}
          <button
            className="ws-btn"
            onClick={() => {
              warn('')
              report('')
              if (connected) update((x) => x + 1)
            }}
          >
            {connected ? '重新读取' : '知道了'}
          </button>
        </div>
      )}
      {page === 71 && draft}
      {page === 69 && (
        <section className="ws-card ws-stack">
          <div className="hr-between">
            <h3>
              <Settings2 size={18} />
              工具授权
            </h3>
            {enginePicker}
          </div>
          {teamPicker()}
          {toolbox()}
          <div>
            <button className="ws-primary" onClick={() => navigate?.(71)}>
              回到自主派工
            </button>
          </div>
        </section>
      )}
      {page === 68 && (
        <section className="ws-card ws-stack">
          <h3>
            <CircleDot size={17} />
            员工会话
          </h3>
          <p className="ws-muted">
            私聊、会议、项目返工{connected ? '和自主派工' : ''}沿用同一员工的长期会话。
            同一员工依次决策，不同员工可以并行工作。
          </p>
          {connected && (
            <button className="ws-btn" onClick={() => navigate?.(76)}>
              查看跨入口工作状态
            </button>
          )}
          <div className="hr-people">
            {active.map((s, i) => {
              const ses = sessions.get(s.id)
              return (
                <button
                  key={s.id}
                  className="ws-btn"
                  aria-pressed={selectedEmployee?.id === s.id}
                  onClick={() => select(s.id)}
                >
                  <span className={'hr-avatar a' + (i % 4)}>{s.name.slice(-1)}</span>
                  <span>
                    {s.name}
                    <small>
                      {ses ? ses.turns + ' 轮' : connected && !loaded ? '—' : '尚未接单'}
                    </small>
                  </span>
                </button>
              )
            })}
          </div>
          {!selectedEmployee ? (
            <p>暂无在岗员工。</p>
          ) : connected && !loaded ? (
            <p>{error ? '暂时无法核对会话。' : '正在读取会话…'}</p>
          ) : account ? (
            <Memory
              key={JSON.stringify([c.id, account.owner, account.id])}
              company={c.id}
              tasks={board.tasks}
              canWrite={canWrite}
              onChanged={() => {
                grant('')
                update((n) => n + 1)
              }}
              draft={drafts[account.id]}
              change={(value) =>
                setDrafts((all) => {
                  const copy = { ...all }
                  if (value) copy[account.id] = value
                  else delete copy[account.id]
                  return copy
                })
              }
              session={account}
              connected={connected}
              send={send}
              busy={busy}
            />
          ) : (
            <p>首次接单时创建会话。</p>
          )}
          {roots
            .filter((t) => selectedEmployee && t.team.includes(selectedEmployee.id))
            .map((t) => (
              <button
                className="ws-btn hr-between"
                key={t.id}
                onClick={() => {
                  pick(t.id)
                  navigate?.(72)
                }}
              >
                自主派工 · {t.id.slice(-8)} · {workLabel(t)}
                <ChevronRight size={15} />
              </button>
            ))}
          <div>
            <button className="ws-primary" onClick={() => navigate?.(71)}>
              前往自主派工
            </button>
          </div>
        </section>
      )}
      {(page === 70 || page === 72) && (
        <>
          <section className="hr-head">
            <div>
              <div className="hr-caption">
                {page === 70 ? <MessageCircle size={17} /> : <Clock3 size={17} />}{' '}
                {page === 70 ? '同事协作' : '员工后台'}
              </div>
              <b>
                {unclosed.length} 份未结束 · {waiting.count} 项待处理
              </b>
            </div>
            <div className="ws-row">
              <button
                className="ws-btn"
                disabled={!connected || busy}
                onClick={() => {
                  warn('')
                  update((x) => x + 1)
                }}
              >
                <RefreshCw size={15} />
                刷新进度
              </button>
              <button className="ws-primary" onClick={() => navigate?.(71)}>
                前往自主派工 <ArrowRight size={15} />
              </button>
            </div>
          </section>
          <WakeStats board={board} />
          {selected ? (
            <>
              <div className="hr-between">
                <select
                  aria-label="选择后台工作单"
                  value={selected.id}
                  onChange={(e) => pick(e.target.value)}
                >
                  {roots.map((r) => (
                    <option key={r.id} value={r.id}>
                      {workLabel(waiting.byRoot.get(r.id) ?? r)} ·{' '}
                      {names(r.owner)} · {r.goal.slice(0, 36)} · {r.id.slice(-5)}
                    </option>
                  ))}
                </select>
                <button className="ws-btn" onClick={() => navigate?.(page === 70 ? 72 : 70)}>
                  {page === 70 ? '查看全部记录' : '查看同事协作'}
                </button>
              </div>
              <History
                key={selected.id}
                root={selected}
                state={waiting.byRoot.get(selected.id) ?? selected}
                group={selectedGroup}
                names={names}
                busy={busy}
                send={send}
                conversation={page === 70}
                share={share}
              >
                {selectedGroup.map((job) => (job.wake || job.lastWake) && (
                  <WakeControl
                    key={JSON.stringify([c.id, job.id, job.owner, job.wake?.version])}
                    job={job}
                    name={names(job.owner)}
                    stamp={stamp}
                    busy={busy || !connected || !loaded || !active.some((p) => p.id === job.owner)}
                    send={send}
                  />
                ))}
                {followUpActions(selected)}
              </History>
            </>
          ) : selection && !loaded ? (
            <p role="status">{readError ? '暂时无法核对工作单。' : '正在读取工作单…'}</p>
          ) : selection ? (
            <div className="ws-card ws-stack">
              <p role="status">所选工作单已清除或当前不可见。</p>
              <button className="ws-btn" onClick={() => pick('')}>
                返回工作单列表
              </button>
            </div>
          ) : (
            <div className="ws-card ws-stack">
              <h3>
                <CheckCircle2 size={17} />
                暂无工作单
              </h3>
              <p>从自主派工开始，授权后回来查看员工的决策、工具调用和协作记录。</p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
