import { useState } from 'react'
import { BookOpen, Check, ChevronRight } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import type { Project } from '../../../../shared/domain/collaboration/project'
import {
  activePreference,
  preferenceSource,
  openings,
  instruction,
  type Version,
  type Opening,
  type Preference,
} from '../../../../shared/domain/projects/review'

export function PreferenceNote({ c, rule }: { c: Company; rule: Preference }) {
  const origin = c.projects?.find((x) => x.id === rule.origin)
  const v = origin?.review?.versions[rule.version - 1]
  return (
    <details className="preference-note">
      <summary>
        {rule.dept} · {openings[rule.style]}
        {rule.revoked !== undefined ? '（已撤销）' : ''}
      </summary>
      <p>{instruction[rule.style]}</p>
      <small>来源 {preferenceSource(c, rule)}</small>
      {v?.feedback && <p>原批注　{v.feedback.note}</p>}
    </details>
  )
}
export function PreferenceProposal({
  c,
  p,
  v,
  confirm,
  revoke,
}: {
  c: Company
  p: Project
  v: Version
  confirm: (style: Opening) => void
  revoke: (id: string) => void
}) {
  const [style, pick] = useState<Opening>(v.feedback?.action === 'summary' ? 'summary' : 'question')
  const [skip, setSkip] = useState(false)
  const dept = p.members.editor.dept
  const saved = activePreference(c, dept)
  if (saved?.origin === p.id && saved.version === v.number)
    return (
      <section className="memory-offer">
        <strong>
          <Check size={16} /> 已保存给{dept}
        </strong>
        <PreferenceNote c={c} rule={saved} />
        <button className="link danger" onClick={() => revoke(saved.id)}>
          撤销偏好
        </button>
      </section>
    )
  if (skip)
    return (
      <button className="link" onClick={() => setSkip(false)}>
        设置部门开头偏好
      </button>
    )
  return (
    <section className="memory-offer">
      <strong>
        <BookOpen size={17} />
        {p.members.secretary.name} · 要给{dept}记住一种开头写法吗？
      </strong>
      {v.feedback && (
        <p>
          V{v.number} 的批注　{v.feedback.note}
        </p>
      )}
      <div className="line">
        <select
          aria-label="部门开头偏好"
          value={style}
          onChange={(e) => pick(e.target.value as Opening)}
        >
          <option value="question">问题开场</option>
          <option value="summary">要点先行</option>
        </select>
        <button className="link" onClick={() => setSkip(true)}>
          暂不记住
        </button>
        <button className="primary" onClick={() => confirm(style)}>
          确认记住
        </button>
      </div>
      <small>
        {instruction[style]} {saved ? '将取代「' + openings[saved.style] + '」。' : ''}
        仅影响此后新建的同部门项目，不共享原稿或批注。
      </small>
    </section>
  )
}
export function DepartmentPreference({
  c,
  dept,
  source,
  revoke,
}: {
  c: Company
  dept: string
  source: (id: string) => void
  revoke: (id: string) => void
}) {
  const rule = activePreference(c, dept)
  if (!rule) return null
  return (
    <div className="department-preference">
      <PreferenceNote c={c} rule={rule} />
      <div className="line">
        <button className="link" onClick={() => source(rule.origin)}>
          查看来源项目 <ChevronRight size={14} />
        </button>
        <button className="link danger" onClick={() => revoke(rule.id)}>
          撤销偏好
        </button>
      </div>
    </div>
  )
}
