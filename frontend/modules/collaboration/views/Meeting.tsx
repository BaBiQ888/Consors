import { staffRecord } from '../../../../shared/domain/office/journal'
import { supportsEntryFeedback } from '../../platform/application/workspace'
import { useEntryMode } from '../../employees/views/EntryMode'
import { SessionNotice } from '../../employees/views/SessionNotice'
import { EntryWork } from '../../employees/views/EntryWork'
import { chatSource, quoteChat, quoted } from '../application/entryNotes'
import { WorkTransfer } from '../../employees/views/WorkTransfer'
import { SystemNotice } from '../../employees/views/AgentSettings'
import { currentVersion, headline } from '../../../../shared/domain/projects/review'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  FileText,
  Flag,
  MessagesSquare,
  Plus,
} from 'lucide-react'
import { VoiceBar } from '../../office/views/VoiceBar'
import Avatar from '../../office/views/Avatar'
import type { Company } from '../../../../shared/domain/office/model'
import { gateway } from '../../employees/application/pi'
import {
  roles,
  duties,
  stages,
  routes,
  meeting,
  running,
  cases,
  requiresCase,
  pauseMeeting,
  interjectProject,
  speak,
  type Question,
  type Project,
  type Role,
} from '../../../../shared/domain/collaboration/project'

type Change = (act: (c: Company, p: Project) => void, message?: string) => boolean
const clock = (n: number) =>
  new Date(n).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })

export function ProjectCard({ c, p, open }: { c: Company; p: Project; open: () => void }) {
  return (
    <button className="project-card" onClick={open} aria-label={'打开项目' + p.title}>
      <div className="line">
        <strong>{p.title}</strong>
        <span className={'phase ' + p.stage}>
          {p.review?.pending ? (p.review.pending.error ? '返工中断' : '返工中') : stages[p.stage]}
        </span>
      </div>
      <div className="line">
        <div className="faces">
          {roles.map((k) => (
            <Avatar key={k} size={25} look={p.members[k].look} appearance={staffRecord(c, p.members[k].id)?.appearance} />
          ))}
        </div>
        <small>
          {p.members.lead.name}负责 · {clock(p.created)}
        </small>
        <ChevronRight size={15} />
      </div>
    </button>
  )
}
export function ProjectEntry({
  p,
  start,
  open,
}: {
  p?: Project
  start: () => void
  open: (id: string) => void
}) {
  const enabled = supportsEntryFeedback()
  return (
    <>
      {p && enabled && (
        <button type="button" className="link shelf-link" onClick={start}>
          <Plus size={16} />新建协作项目
        </button>
      )}
      <button
        className={'project-entry ' + (p?.stage || '')}
        onClick={() => (p ? open(p.id) : start())}
      >
        <span>
          <MessagesSquare size={20} />
        </span>
        <div>
          <strong>
            {!p
              ? '新建协作项目'
              : p.stage === 'decision'
                ? '选题会等你拍板'
                : p.stage === 'meeting'
                  ? '加入选题会'
                  : stages[p.stage]}
          </strong>
          <small>{p ? p.title : enabled ? '交代目标，选择负责人' : '首发文章模板 · 选题会'}</small>
        </div>
        {p ? <ChevronRight size={16} /> : <Plus size={17} />}
      </button>
    </>
  )
}

function Handoffs({ c, p }: { c: Company; p: Project }) {
  const v = currentVersion(p)
  const { editor, designer } = p.tasks || {}
  const tasks = [
    { key: 'secretary', from: p.sourceName, output: '资料摘录与立项单', done: true },
    {
      key: 'lead',
      from: '立项单和选题会',
      output: p.decision ? '决议 · ' + routes[p.decision.route] : '等待 CEO 确定方向',
      done: !!p.decision,
    },
    {
      key: 'editor',
      from: '会议决定与授权摘录',
      output: v
        ? '正文 V' + v.number
        : editor?.output
          ? '正文.md'
          : p.tasks
            ? '撰写正文'
            : '等待派工',
      done: !!editor?.output,
    },
    {
      key: 'designer',
      from: editor?.output
        ? '正文.md · ' + (v ? headline(v.body) : designer?.output || '标题已交接')
        : '等待编辑的正文标题',
      output: v ? '封面 V' + v.cover : designer?.output ? '封面.png' : '排版封面',
      done: !!designer?.output,
    },
  ] as const
  return (
    <div className="handoffs">
      <p>{p.goal}</p>
      <small>截止 · {p.due}　仅送审，不发布</small>
      {p.decision && (
        <div className="verdict">
          <b>已选 · {routes[p.decision.route]}</b>
          <p>{p.decision.reason}</p>
          {p.decision.evidence && <small>{p.decision.evidence}</small>}
        </div>
      )}
      {tasks.map(({ key, from, output, done }, i) => {
        const s = p.members[key],
          job = key === 'editor' || key === 'designer' ? p.tasks?.[key] : null
        return (
          <div key={key} className="handoff">
            <Avatar look={s.look} appearance={staffRecord(c, s.id)?.appearance} size={32} />
            <div>
              <strong>
                {s.name} · {duties[key]}
              </strong>{' '}
              <small>{s.dept}</small>
              <p>{from}</p>
              <p>
                <ArrowRight size={13} /> {output}
              </p>
              {job && (
                <details>
                  <summary>执行记录 · {job.attempts} 次</summary>
                  <small>
                    任务 {job.id}
                    <br />
                    输入 {job.input}
                    <br />
                    {job.finished ? '提交于 ' + clock(job.finished) : '尚未提交'}
                  </small>
                </details>
              )}
            </div>
            {done ? <CheckCircle2 size={17} /> : <small>{i + 1}</small>}
          </div>
        )
      })}
      <small>
        {p.engine || '正文未提交'} ·{' '}
        {p.usage
          ? '输入 ' + (p.usage.input ?? '未知') + ' / 输出 ' + (p.usage.output ?? '未知') + ' Token'
          : '发言用量见群聊记录'}
      </small>
    </div>
  )
}
type RoomProps = {
  c: Company
  status?: { label: string; text: string }
  p: Project
  ask: (q: Question) => boolean
  change: Change
  decide: () => void
  cancel: () => void
  files: () => void
  recap: () => void
}
export function ProjectRoom({
  c,
  p,
  status,
  ask,
  change,
  decide,
  cancel,
  files,
  recap,
}: RoomProps) {
  const [tab, setTab] = useState('群聊')
  const [target, to] = useState<Role | 'all'>('all'),
    [challenge, setChallenge] = useState(false),
    [msg, setMsg] = useState('')
  const feed = useRef<HTMLDivElement>(null)
  const isMeeting = meeting(p)
  const speaker = p.members[target === 'all' ? 'lead' : target].id
  const owner = p.stage === 'meeting' ? speaker : p.members.lead.id
  const entry = chatSource(c, p)
  const info = gateway(
    c.staff.find((s) => s.id === speaker),
    'meeting',
  )
  const [useModel, setModel] = useState(false)
  const mode = useEntryMode('群聊留言或单次发言', () => setModel(false), {
    enabled: isMeeting && !!entry.members.length,
    initialLegacy: true,
  })
  useLayoutEffect(() => {
    if (tab === '群聊' && feed.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [tab, p.posts.length])
  function send(ev: FormEvent) {
    ev.preventDefault()
    if (mode.autonomous || p.reply) return
    const call = useModel && p.stage === 'meeting'
    if (
      call
        ? ask({ message: msg, target, challenge })
        : change((c, v) =>
            speak(
              c,
              v,
              Date.now(),
              msg,
              p.stage === 'decision' ? 'all' : target,
              p.stage === 'meeting' && challenge,
            ),
          )
    ) {
      setMsg('')
      setChallenge(false)
      setModel(false)
    }
  }
  return (
    <div className="meeting-room">
      <div className="line">
        <strong title={p.title}>{p.title}</strong>
        <span className={'phase ' + p.stage}>
          {p.review?.pending ? (p.review.pending.error ? '返工中断' : '返工中') : stages[p.stage]}
        </span>
      </div>
      <div className="line room-meta">
        <small>
          {p.members.lead.name}主持 · 选题会
        </small>
        {running(p) && (
          <button className="link danger" onClick={cancel}>
            取消项目
          </button>
        )}
      </div>
      <div className="engines">
        {['群聊', '分工'].map((k) => (
          <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {k}
          </button>
        ))}
        <button onClick={files}>
          <FileText size={15} />
          文件
        </button>
        {p.review && (p.stage === 'review' || p.stage === 'archived') && (
          <button aria-label="项目复盘" onClick={recap}>
            复盘
          </button>
        )}
      </div>
      <div className="room-feed" ref={feed}>
        {tab === '群聊' ? (
          <div role="log" aria-label="项目群聊">
            {isMeeting && requiresCase(p) && !cases(p).length && (
              <p className="description">
                目标要求真实案例，资料中没有可核对的候选。请补充使用场景、结果和出处。
              </p>
            )}
            {isMeeting && !p.posts.length && (
              <p className="description">暂无群聊消息。{mode.autonomous ? '授权后由员工自主处理。' : '可以留言，或由 CEO 直接拍板。'}</p>
            )}
            {p.posts.map((m, i) => {
              const who = m.by === 'CEO' ? null : p.members[m.by]
              return (
                <div key={i} className={'post ' + (who ? '' : 'mine')}>
                  {who && m.model && <Avatar look={who.look} appearance={staffRecord(c, who.id)?.appearance} size={30} />}
                  <div>
                    <small>
                      {who && !m.model && '项目记录 · '}{who?.name || '我 · CEO'}　{clock(m.time)}
                      {m.model && (
                        <>
                          <br />
                          {m.model} · 输入 {m.usage?.input ?? '未知'} / 输出{' '}
                          {m.usage?.output ?? '未知'}
                        </>
                      )}
                    </small>
                    <p>{m.text}</p>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <Handoffs c={c} p={p} />
        )}
        {p.error && (p.stage === 'failed' || isMeeting) && (
          <p className="error" role="alert">
            {p.error}
          </p>
        )}
      </div>
      {status ? (
        <p className="description" role="status">
          {status.label} · {status.text}
        </p>
      ) : (
        p.reply && (
          <p className="description" role="status">
            {p.members[p.reply.by].name}正在使用 {p.reply.model} 准备发言…
          </p>
        )
      )}
      {isMeeting && tab === '群聊' && (
        <VoiceBar
          key={JSON.stringify([c.id, p.id])}
          company={c.id}
          room={'project/' + p.id}
          listeners={roles.map((role) => p.members[role].id)}
          limit={260}
          canSubmit={!msg.trim()}
          replyApproved={!!(!p.reply && !mode.autonomous && useModel && p.stage === 'meeting')}
          draft={(text) => {
            if (msg.trim() || p.reply) return false
            setModel(false)
            setMsg(text)
            return true
          }}
          submit={async (text) => {
            const ok = !p.reply && !mode.autonomous && useModel && p.stage === 'meeting'
              ? ask({ message: text, target, challenge })
              : change((_c, live) => interjectProject(live, Date.now(), text))
            if (!ok) throw Error()
            setModel(false)
            setChallenge(false)
            return undefined
          }}
        />
      )}
      {isMeeting && !p.reply && tab === '群聊' && (
        <form className="chat-input" onSubmit={send}>
          {mode.choice}
          {p.stage === 'meeting' ? (
            <div className="line">
              <select
                aria-label="点名"
                value={target}
                onChange={(e) => {
                  to(e.target.value as Role | 'all')
                  setModel(false)
                }}
              >
                <option value="all">{mode.autonomous ? '由主持人负责' : '全体'}</option>
                {roles.map((k) => (
                  <option key={k} value={k}>
                    @{p.members[k].name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-pressed={challenge}
                onClick={() => {
                  setChallenge(!challenge)
                  setModel(false)
                }}
              >
                请反驳
              </button>
            </div>
          ) : (
            <small>{mode.autonomous ? '由主持人接单，拍板仍由你决定。' : '讨论已暂停。可补充留言，或直接拍板。'}</small>
          )}
          <div className="line">
            <input
              aria-label="群聊消息"
              maxLength={260}
              value={msg}
              onChange={(e) => {
                setMsg(e.target.value)
                setModel(false)
              }}
              placeholder={mode.autonomous ? '写下工作目标，留空则沿用项目目标' :
                p.stage === 'meeting' ? '向参会人提问或补充意见…' : '留言写入会议纪要…'}
            />
            {!mode.autonomous && (
              <button className="primary" aria-label="发送消息" disabled={!msg.trim()}>
                <ArrowUp size={17} />
              </button>
            )}
          </div>
          {!mode.autonomous && p.stage === 'meeting' && !useModel && (
            <small>仅保存你的留言。{info ? '如需员工回复，请授权本次模型发言。' : '该员工尚无可用模型。'}</small>
          )}
          {!mode.autonomous && p.stage === 'meeting' && <SessionNotice c={c} owner={speaker} kind="reply" />}
          {!mode.autonomous && p.stage === 'meeting' && <SystemNotice system={info?.system} />}
          {!mode.autonomous && info && p.stage === 'meeting' && (
            <label className="grant reply-consent">
              <input
                type="checkbox"
                checked={useModel}
                onChange={(e) => setModel(e.target.checked)}
              />
              允许{p.members[target === 'all' ? 'lead' : target].name}调用一次 {info.model}
              。将发送本条消息、目标和摘录至 {info.destination}，可能计费。
            </label>
          )}
        </form>
      )}
      {tab === '群聊' && (
        <EntryWork
          {...entry}
          readOnly={mode.followOnly}
          c={c}
          owner={owner}
          goal={
            (challenge && p.stage === 'meeting' ? '请反驳并说明依据 · ' : '') +
            (msg.trim() || p.goal)
          }
          blocked={
            entry.blocked ||
            (!entry.members.includes(owner)
              ? '请点名有会议发言和模型写稿权限的项目成员。'
              : undefined)
          }
          applyLabel="引用到群聊（含编号最多 260 字）"
          applied={(item) => quoted(p.posts, item.id)}
          onApply={(item) => {
            if (!change((team, live) => quoteChat(team, live, entry.versionKey, item)))
              throw Error('群聊已变化或保存失败，请重新核对。')
            setModel(false)
          }}
        />
      )}
      {tab === '群聊' && isMeeting && !p.reply && (
        <WorkTransfer
          c={c}
          owner={owner}
          origin={{ kind: 'chat', id: p.id }}
          goal={p.goal}
          label="最后一条群聊消息"
          material={p.posts.at(-1)?.text}
        />
      )}
      <div className="pair room-actions">
        {p.stage === 'meeting' && (
          <button
            disabled={!!p.reply}
            className="secondary"
            onClick={() => change((c, v) => pauseMeeting(c, v, Date.now()))}
          >
            结束讨论
          </button>
        )}
        {isMeeting && (
          <button className="primary" disabled={!!p.reply} onClick={decide}>
            <Flag size={16} />
            CEO 拍板
          </button>
        )}
        {p.stage === 'failed' && (
          <button className="primary" onClick={decide}>
            重试交付
          </button>
        )}
        {!isMeeting && p.stage !== 'failed' && (
          <button className="primary" onClick={files}>
            <FileText size={16} />
            {p.tasks?.designer.output ? '查看交付' : '查看纪要'}
          </button>
        )}
      </div>
    </div>
  )
}
