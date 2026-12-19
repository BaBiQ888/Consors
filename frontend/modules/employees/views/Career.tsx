import { useState } from 'react'
import { Award, BookOpenCheck, ChevronRight, NotebookPen, Undo2 } from 'lucide-react'
import type { Company, Staff, Task } from '../../../../shared/domain/office/model'
import {
  grade,
  grades,
  personalities,
  personality,
  methods,
  skills,
  participants,
  career,
  learn,
  forget,
  type Method,
  type Persona,
} from '../../../../shared/domain/office/people'

type Change = (f: (c: Company) => void, message?: string) => boolean

export function ProfileFields({ staff }: { staff?: Staff }) {
  return (
    <div className="pair">
      <label>
        职级
        <select name="grade" defaultValue={staff ? grade(staff) : '专员'}>
          {grades.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        工作风格
        <select name="persona" defaultValue={staff ? personality(staff) : ''}>
          <option value="">按职位推荐</option>
          {(Object.keys(personalities) as Persona[]).map((k) => (
            <option key={k} value={k}>
              {personalities[k].name}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export function Career({
  c,
  staff: s,
  change,
  view,
}: {
  c: Company
  staff: Staff
  change: Change
  view: (id: string) => void
}) {
  const p = personalities[personality(s)]
  const growth = career(c, s.id)
  const m = s.memory
  const basis = m && c.tasks.find((x) => x.id === m.task)
  const labels = { lead: '负责统筹', ...skills }
  return (
    <section className="career">
      <div className="career-grade">
        <span>
          <Award size={21} />
        </span>
        <div>
          <b>
            Lv.{growth.level}　{growth.label}
          </b>
          <small>
            {growth.total} 单已验收
            {growth.next
              ? ' · 再完成 ' + (growth.next - growth.total) + ' 单升级'
              : ' · 已达最高等级'}
          </small>
        </div>
        <strong>{grade(s)}</strong>
      </div>
      <div className="progress-stripe">
        <i style={{ width: (growth.next ? (100 * growth.total) / growth.next : 100) + '%' }} />
      </div>
      <p>
        <b>{p.name}</b> · {p.habit}
      </p>
      {growth.total > 0 && (
        <div className="skills">
          {(Object.keys(labels) as (keyof typeof labels)[])
            .filter((k) => growth.scores[k] > 0)
            .map((k) => (
              <span key={k}>
                {labels[k]} × {growth.scores[k]}
              </span>
            ))}
        </div>
      )}
      <div className="notebook">
        <h3>
          <BookOpenCheck size={15} />
          个人经验
        </h3>
        {m && basis ? (
          <>
            <p>
              <b>{methods[m.method]}</b>
            </p>
            <button className="link basis" onClick={() => view(basis.id)}>
              来源 · {basis.title}
              <ChevronRight size={14} />
            </button>
            <button
              className="link"
              onClick={() => change((x) => forget(x, s.id), '已移除经验，历史交付不变')}
            >
              <Undo2 size={14} />
              撤销经验
            </button>
          </>
        ) : (
          <p>验收任务后，在任务详情里为这名员工保存一条工作方法。</p>
        )}
      </div>
    </section>
  )
}
export function Teaching({
  c,
  t,
  change,
  open,
}: {
  c: Company
  t: Task
  change: Change
  open: (id: string) => void
}) {
  const people = t.work?.plan
    ? participants(t.work.plan).filter((m) => c.staff.some((s) => s.id === m.id))
    : [t.owner, ...(t.work?.collaboration?.workers || [])].flatMap((id) =>
        c.staff.filter((s) => s.id === id),
      )
  const [id, select] = useState(people[0].id)
  const s = c.staff.find((s) => s.id === id)!
  const [rule, pick] = useState<Method>(s.memory?.method ?? 'concise')
  const same = s.memory?.task === t.id && rule === s.memory?.method
  return (
    <section className="teaching">
      <h3>
        <NotebookPen size={16} />
        交付复盘
      </h3>
      <p>已为 {people.length} 人记入验收经历。可选一条经验，用于此人之后的本地摘录和团队摘编。</p>
      <div className="line">
        <select
          aria-label="复盘员工"
          value={id}
          onChange={(e) => {
            const next = e.target.value
            select(next)
            pick(c.staff.find((v) => v.id === next)?.memory?.method ?? 'concise')
          }}
        >
          {people.map((m) => (
            <option value={m.id} key={m.id}>
              {c.staff.find((s) => s.id === m.id)?.name}
            </option>
          ))}
        </select>
        <select aria-label="复盘经验" value={rule} onChange={(e) => pick(e.target.value as Method)}>
          {(Object.keys(methods) as Method[]).map((k) => (
            <option key={k} value={k}>
              {methods[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="line">
        <button className="link" onClick={() => open(id)}>
          查看档案 <ChevronRight size={14} />
        </button>
        <button
          className="secondary"
          disabled={same}
          onClick={() => change((x) => learn(x, id, t.id, rule), s.name + ' 已记住工作方法')}
        >
          {same ? '已记住' : s.memory ? '替换个人经验' : '记住这条经验'}
        </button>
      </div>
      {s.memory && !same && (
        <small>当前采用「{methods[s.memory.method]}」。替换后仅影响新任务。</small>
      )}
    </section>
  )
}
