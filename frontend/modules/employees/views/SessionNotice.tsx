import { useEffect, useState } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import { hosted } from '../../platform/application/duty'
import { callHarness } from '../../platform/application/workspace'
import type { Session68 } from '../hooks/harnessClient'
import { WorkStatus } from './WorkStatus'

const origins = {
  private: '私聊',
  agent: '私聊 · 自主处理',
  audit: '私聊 · 资料核查',
  reply: '会议发言',
  revision: '项目返工',
  article: '项目写稿',
  cover: '项目封面',
  mission: '团队任务',
  delegate: '委派任务',
  team: '团队协作',
  harness: '自主派工',
}

export function SessionSummary({ session }: { session?: Session68 }) {
  if (!session) return <span>首次接单时创建会话。</span>
  const kind = session.lastKind
  return (
    <div className="hr-session-summary">
      <div>
        会话 <code>{session.id}</code>
      </div>
      <div>
        累计 {session.turns} 轮
        {kind && Object.hasOwn(origins, kind) && (
          <> · 最近工作 {origins[kind as keyof typeof origins]}</>
        )}
      </div>
      <div>已确认偏好 · {session.preference || '暂未设置'}</div>
    </div>
  )
}

type Person = Pick<Company['staff'][number], 'id' | 'name'>

// This notice also appears inside the group-message and revision forms.
// Reading status must never submit a message, grant, or pending revision.
function StatusPicker({ c, people }: { c: Company; people: Person[] }) {
  const [owner, choose] = useState('')
  return (
    <>
      <div className="hr-status-picker">
        {people.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-expanded={owner === id}
            onClick={() => choose(owner === id ? '' : id)}
          >
            {owner === id ? '收起' : '查看'}
            {people.length > 1 && name + '的'}工作状态
          </button>
        ))}
      </div>
      {owner && <WorkStatus c={c} owner={owner} />}
    </>
  )
}

function Summaries({ people, rows }: { people: Person[]; rows?: Session68[] }) {
  return (
    <div className="hr-session-list">
      {people.map((person) => (
        <div key={person.id}>
          {people.length > 1 && <strong>{person.name}</strong>}
          <SessionSummary session={rows?.find((s) => s.owner === person.id)} />
        </div>
      ))}
    </div>
  )
}

function RemoteSummary({ company, people }: { company: string; people: Person[] }) {
  // The parent keys this request by company and ordered employee IDs. A render
  // caused by editing the form must not restart the same request.
  const [owners] = useState(() => people.map((p) => p.id))
  const [result, setResult] = useState<Session68[] | 'error'>()
  useEffect(() => {
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => {
      ctrl.abort()
      setResult('error')
    }, 10000)
    callHarness(company, { op: 'sessions', owners }, ctrl.signal)
      .then(({ sessions }: { sessions: Session68[] }) => {
        if (!ctrl.signal.aborted) setResult(sessions.filter((s) => owners.includes(s.owner)))
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResult('error')
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [company, owners])
  if (!result) return <span role="status">正在读取会话…</span>
  if (result === 'error') return <span role="status">未能读取会话，请收起后重试。</span>
  return <Summaries people={people} rows={result} />
}

type NoticeProps = { c: Company; owner: string | string[]; kind: keyof typeof origins }
export function SessionNotice({ c, owner, kind }: NoticeProps) {
  const [expanded, toggle] = useState(false)
  const ids = typeof owner === 'string' ? [owner] : owner
  const people = c.staff.filter((s) => ids.includes(s.id))
  if (!people.length) return null
  const name = people.length === 1 ? people[0].name : '各位发言人'
  const remote = hosted()
  return (
    <div className="hr-session-note">
      <details onToggle={(ev) => toggle(ev.currentTarget.open)}>
        <summary>
          {origins[kind]} · 查看{name}的长期会话
        </summary>
        {expanded &&
          (remote ? (
            <>
              <RemoteSummary key={JSON.stringify([c.id, ...ids])} company={c.id} people={people} />
              <StatusPicker
                key={JSON.stringify([c.id, kind, people.map((p) => p.id)])}
                c={c}
                people={people}
              />
            </>
          ) : (
            <Summaries people={people} rows={c.employeeSessions} />
          ))}
      </details>
      <span>
        {remote ? '调用模型时会附上已确认偏好。' : '偏好和轮次保存在本机工作区。'}原文仅限本单。
      </span>
    </div>
  )
}
