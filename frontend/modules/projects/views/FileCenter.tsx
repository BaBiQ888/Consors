import { staffRecord } from '../../../../shared/domain/office/journal'
import { participants } from '../../../../shared/domain/office/people'
import { demoName } from '../../../demos/demo'
import { useState } from 'react'
import { ChevronRight, Files, FileText } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import { currentVersion } from '../../../../shared/domain/projects/review'
import { roles } from '../../../../shared/domain/collaboration/project'

export function FileCenter({
  c,
  open,
  privateFile,
  demo,
  demoExists,
  loading,
}: {
  c: Company
  demo: () => void
  demoExists: boolean
  loading: boolean
  open: (id: string) => void
  privateFile: (id: string) => void
}) {
  const [query, search] = useState(''),
    [department, choose] = useState(''),
    [state, filter] = useState('')
  const entries = [
    ...(c.projects || []).map((p) => {
      const v = currentVersion(p)
      const status = p.review?.pending
        ? '返工中'
        : p.stage === 'archived'
          ? '已批准'
          : p.stage === 'review'
            ? '待验收'
            : '项目记录'
      return {
        id: p.id,
        title: p.title,
        staff: roles.map((r) => p.members[r]),
        status,
        at: v?.at || p.created,
        info: v ? '正文 V' + v.number + ' · 封面 V' + v.cover + ' · 纪要' : '纪要 · 摘录',
        go: () => open(p.id),
      }
    }),
    ...c.tasks
      .filter((t) => t.work?.body)
      .map((t) => ({
        id: t.id,
        title: t.title,
        staff: t.work?.plan
          ? participants(t.work.plan)
          : [t.owner, ...(t.work?.collaboration?.workers || [])].map((id) => staffRecord(c, id)!),
        status: t.state === 'done' ? '已批准' : '待验收',
        info: t.work?.collaboration
          ? '模型协作 · 团队交付'
          : t.work?.delegation
            ? '主管托管 · 团队简报'
            : t.work?.plan
              ? '目标派工 · 团队简报'
              : t.work?.auto
                ? '自主处理 · Markdown'
                : '私聊 · Markdown',
        at: t.work?.finished || t.created,
        go: () => privateFile(t.id),
      })),
  ].sort((a, b) => b.at - a.at)
  const rows = entries.filter(
    (y) =>
      (!state || state === y.status) &&
      (!department || y.staff.some((s) => s.dept === department)) &&
      [y.title, ...y.staff.map((o) => o.name)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  return (
    <section className="file-center">
      <input
        type="search"
        aria-label="搜索文件"
        placeholder="搜索项目名、任务或员工"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="pair">
        <select
          aria-label="文件所属部门"
          value={department}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">所有部门</option>
          {c.depts.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <select aria-label="文件状态" value={state} onChange={(e) => filter(e.target.value)}>
          <option value="">全部状态</option>
          {['待验收', '已批准', '返工中', '项目记录'].map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </div>
      <small>{rows.length} 组文件 · 仅在当前公司可见</small>
      {!rows.length && (
        <p className="description">
          {entries.length
            ? '没有匹配的记录。'
            : '立项后可查看会议纪要。私聊交付的文件也会出现在这里。'}
        </p>
      )}
      {rows.map((r) => (
        <button key={r.id} className="shelf-row" onClick={r.go}>
          {r.info.includes('私聊') ? <FileText size={19} /> : <Files size={19} />}
          <div>
            <strong>{r.title}</strong>
            <small>{r.info}</small>
            <small>
              {r.status} · {r.staff.map((s) => s.name).join('、')}
            </small>
          </div>
          <ChevronRight size={15} />
        </button>
      ))}
      {c.name !== demoName && (
        <div className="demo-review">
          <button className="link" disabled={loading} onClick={demo}>
            {demoExists ? '返回审阅示例' : loading ? '载入中…' : '载入审阅示例'}{' '}
            <ChevronRight size={14} />
          </button>
          <small>
            {demoExists
              ? '进入已创建的示例公司。'
              : '创建独立的四人工作室，体验两轮返工、按版验收和偏好复用。'}
          </small>
        </div>
      )}
    </section>
  )
}
