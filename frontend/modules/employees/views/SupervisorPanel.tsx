import { staffRecord } from '../../../../shared/domain/office/journal'
import { useState } from 'react'
import { Check, ChevronRight, Network, ArrowRight, MailCheck, MailQuestion } from 'lucide-react'
import { member, skills } from '../../../../shared/domain/office/people'
import { infer } from '../../../../shared/domain/employees/plan'
import { candidates, relations, supervisorReport, supervisors } from '../../../../shared/domain/employees/supervision'
import { gateway } from '../application/pi'
import { supportsEntryFeedback } from '../../platform/application/workspace'
import { hosted } from '../../platform/application/duty'
import { BudgetNote } from '../../platform/views/Briefing'
import { SystemNotice } from './AgentSettings'
import type { Company, Task } from '../../../../shared/domain/office/model'
import Avatar from '../../office/views/Avatar'

export function MissionEntry({ c, start, delegate }: {
  c: Company
  start: () => void
  delegate: () => void
}) {
  const solo = c.staff.length === 1
  if (!c.staff.length || (solo && !supportsEntryFeedback())) return null
  return (
    <div className="assignment-actions">
      {(!solo || supervisors(c).length > 0) && (
        <button className="mission-entry" onClick={delegate} aria-label="主管托管">
          <span>
            <Network size={18} />
          </span>
          <strong>主管托管</strong>
          <ArrowRight size={15} />
        </button>
      )}
      <button className="secondary" onClick={start} aria-label="目标派工">
        目标派工
        <ChevronRight size={15} />
      </button>
    </div>
  )
}

export function useScope(c: Company, retry: Task | undefined, reset: () => void) {
  const leads = supervisors(c)
  const previous = retry?.work?.delegation
  const [id, setId] = useState(previous?.lead.id ?? leads[0]?.id)
  const [roster, setRoster] = useState<string[] | undefined>(previous?.pool.map((v) => v.member.id))
  const [remote, setRemote] = useState(false)
  const lead = leads.find((s) => s.id === id)
  const choices = lead ? candidates(c, lead) : []
  const pool = choices.filter((x) =>
    roster ? roster.includes(x.member.id) : x.relation !== 'partner',
  )
  const d = lead && { lead: member(lead), pool }
  const info = hosted() && lead ? gateway(lead, 'plan_team') : null
  const model = remote && info ? info : null
  const change = (next: string) => {
    reset()
    setId(next)
    setRoster(undefined)
    setRemote(false)
  }
  function toggle(id: string) {
    reset()
    const ids = pool.map((p) => p.member.id)
    setRoster(ids.includes(id) ? ids.filter((k) => k !== id) : [...ids, id])
  }
  return {
    leads,
    lead,
    d,
    choices,
    model,
    info,
    change,
    toggle,
    engine: (v: boolean) => {
      reset()
      setRemote(v)
    },
    stamp: JSON.stringify([d, lead?.role, model?.model, model?.destination, model?.system]),
  }
}

export function SupervisorCard({
  c,
  scope,
  goal,
  retry,
}: {
  c: Company
  scope: ReturnType<typeof useScope>
  goal: string
  retry?: Task
}) {
  const { lead, leads, d, info, model, choices } = scope
  const requested = infer(goal)
  return (
    <section className="plan-card delegation-card">
      <div className="line">
        <h3>
          <Network size={16} />
          交给哪位主管？
        </h3>
        <small>{model ? '模型分工一次 · 本地摘录' : '本地规则 · 无模型调用'}</small>
      </div>
      <div className="supervisor-select">
        {lead && <Avatar look={lead.look} appearance={lead.appearance} size={34} />}
        <select
          aria-label="托管主管"
          value={lead?.id ?? ''}
          onChange={(e) => scope.change(e.target.value)}
        >
          {!lead && (
            <option value="" disabled>
              请重新选择空闲主管
            </option>
          )}
          {leads.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.dept} · {s.role}
            </option>
          ))}
        </select>
      </div>
      {info && (
        <div className="plan-options">
          <button type="button" aria-pressed={!model} onClick={() => scope.engine(false)}>
            本地规则
          </button>
          <button type="button" aria-pressed={!!model} onClick={() => scope.engine(true)}>
            主管模型 · 1 次
          </button>
        </div>
      )}
      <div className="line">
        <h3>允许调度的员工</h3>
        <small>已选 {d?.pool.length ?? 0} 人</small>
      </div>
      <div className="candidate-list">
        {choices.map(({ member: m, relation }) => {
          const s = c.staff.find((s) => s.id === m.id)!
          const on = !!d?.pool.some((p) => p.member.id === m.id)
          return (
            <button
              type="button"
              key={m.id}
              aria-pressed={on}
              aria-label={'允许调度' + m.name}
              onClick={() => scope.toggle(m.id)}
            >
              <Avatar look={s.look} appearance={s.appearance} size={29} />
              <span>
                <b>{m.name}</b>
                <small>
                  {m.dept} · {s.role}
                </small>
              </span>
              <small>{relations[relation]}</small>
              <i>{on && <Check size={13} />}</i>
            </button>
          )
        })}
      </div>
      {!choices.length && <p>请先安排一位空闲同事，并为其开启「私聊摘录」权限。</p>}
      <p>仅显示空闲且有摘录权限的员工。执行期间会预留勾选的人选，跨部门协作需单独勾选。</p>
      <div className="dispatch-scope">
        {model ? (
          <>
            <b>
              {model.model} · {model.destination}
            </b>
            <p>
              模型从要点、行动、风险、标题中选择交付项和执行人。发送目标、主管岗位、系统提示词、候选编号、协作关系和匹配分数。附件留在本机。请勿在目标中填入敏感原文。
            </p>
            <SystemNotice system={model.system} />
            <BudgetNote c={c} target={retry?.id} />
          </>
        ) : (
          <>
            <b>{requested.length ? '将拆成 ' + requested.length + ' 项工作' : '按关键词推荐分工'}</b>
            <p>
              {requested.length
                ? requested.map((k) => skills[k]).join(' · ')
                : '请在目标中写明要点、行动、风险或标题。'}
            </p>
            <p>优先安排直属下属。按岗位、经验和工作量选人，跨部门优先找有相关专长的同事。</p>
          </>
        )}
      </div>
    </section>
  )
}

export function SupervisorInbox({ c, open }: { c: Company; open: (id: string) => void }) {
  const [index, setIndex] = useState(0)
  const list = c.tasks
    .filter((t) => t.work?.delegation && ['review', 'blocked', 'failed'].includes(t.state))
    .sort(
      (a, b) =>
        Number(a.state === 'review') - Number(b.state === 'review') ||
        (b.work?.finished ?? 0) - (a.work?.finished ?? 0),
    )
  if (!list.length) return null
  const i = index % list.length,
    task = list[i],
    r = supervisorReport(task)!
  const lead = task.work!.delegation!.lead
  return (
    <section className={'supervisor-inbox' + (task.state === 'review' ? '' : ' issue')}>
      <div className="line">
        <h3>
          {task.state === 'review' ? <MailCheck size={16} /> : <MailQuestion size={16} />}主管汇报
        </h3>
        {list.length > 1 && (
          <button
            className="link"
            onClick={() => setIndex((i + 1) % list.length)}
            aria-label="下一份汇报"
          >
            {i + 1} / {list.length} <ChevronRight />
          </button>
        )}
      </div>
      <button
        className="report-preview"
        onClick={() => open(task.id)}
        aria-label={'查看' + lead.name + '的汇报'}
      >
        <Avatar look={staffRecord(c, lead.id)?.look ?? 0} appearance={staffRecord(c, lead.id)?.appearance} size={34} />
        <span>
          <b>
            {lead.name} · {r.title}
          </b>
          <small>{task.title}</small>
        </span>
        <ChevronRight size={16} />
      </button>
    </section>
  )
}

export function SupervisorMessage({ task, listen }: { task: Task; listen: () => void }) {
  const w = task.work!,
    d = w.delegation!,
    r = supervisorReport(task)
  if (!r) return null
  return (
    <div className="supervisor-message">
      <strong>{d.lead.name} 向你汇报</strong>
      <small>
        {r.title} · {w.engine === 'model' ? '模型分工' : '本地分工'}
      </small>
      <p>{r.detail}</p>
      {r.attention && <blockquote>{r.attention}</blockquote>}
      {task.state !== 'done' && (
        <button className="link" onClick={listen}>
          听主管汇报 <ArrowRight size={14} />
        </button>
      )}
    </div>
  )
}
