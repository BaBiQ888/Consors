import { staffRecord } from '../../../../shared/domain/office/journal'
import { participants } from '../../../../shared/domain/office/people'
import { useState } from 'react'
import { ChevronRight, Files, FileText } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import { currentVersion } from '../../../../shared/domain/projects/review'
import { roles } from '../../../../shared/domain/collaboration/project'

type Delivery = {
  id: string
  owner: string
  title: string
  at: number
  info: string
  status: string
  go: () => void
  disabled: boolean
}

export function FileCenter({
  c,
  open,
  privateFile,
  deliveries = [],
  partial,
  concise,
}: {
  deliveries?: Delivery[]
  partial?: boolean
  concise?: boolean
  c: Company
  open: (id: string) => void
  privateFile: (id: string) => void
}) {
  const [query, search] = useState(''),
    [department, choose] = useState(''),
    [state, filter] = useState('')
  // A renamed archive still belongs to the same order. Never match titles
  // or an ID alone across owners, and retain both navigation targets.
  const links = new Map(deliveries.map(row => [row.id, row]))
  const merged = new Set<string>()
  const local = [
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
        key: 'project:' + p.id,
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
      .map((t) => {
        const match = links.get(t.work!.attempt)
        const original = match && t.owner === match.owner &&
          t.work!.sourceName === '已验收工作单 · ' + match.id ? match : undefined
        if (original) merged.add(original.id)
        return {
          key: 'file:' + t.id,
          original,
          id: t.id,
          title: t.title,
          staff: t.work?.plan
            ? participants(t.work.plan)
            : [t.owner, ...(t.work?.collaboration?.workers || [])].map((id) =>
                staffRecord(c, id) ?? { name: '原员工', dept: '' }),
          status: t.state === 'done' && t.fileVersions?.at(-1)?.approved !== false ? '已批准' : '待验收',
          fileVersion: t.fileVersions?.length ?? 1,
          project: c.goalProjects?.find((p) => p.files.includes(t.work!.attempt))?.title,
          info: t.work?.collaboration
            ? '模型协作 · 团队交付'
            : t.work?.delegation
              ? '主管托管 · 团队简报'
              : t.work?.plan
                ? '目标派工 · 团队简报'
                : t.work?.auto
                  ? '自主处理 · Markdown'
                  : '私聊 · Markdown',
          at: t.fileVersions?.at(-1)?.at || t.work?.finished || t.created,
          go: () => privateFile(t.id),
        }
      }),
  ]
  const remote = deliveries.filter(row => !merged.has(row.id)).map(row => {
    const person = staffRecord(c, row.owner)
    return {
      ...row, key: 'order:' + row.id,
      staff: [person ?? { name: '原员工', dept: '' }],
    }
  })
  const entries = [...local, ...remote].sort((a, b) => b.at - a.at)
  const states = [...new Set(['待验收', '已批准', '返工中', '项目记录', ...deliveries.map(r => r.status)])]
  const filtering = !!(query || department || state)
  const tools = !concise || !!entries.length || filtering
  const rows = entries.filter(
    (y) =>
      (!state || state === y.status || ('original' in y && y.original?.status === state)) &&
      (!department || y.staff.some((s) => s.dept === department)) &&
      [y.title, 'original' in y ? y.original?.title : '', 'project' in y ? y.project : '', ...y.staff.map((o) => o.name)]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  return (
    <section className="file-center">
      {tools && <>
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
            {(state && !states.includes(state) ? [...states, state] : states).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </div>
        {!concise && <small>{rows.length} 组文件 · 仅在当前公司可见</small>}
      </>}
      {!rows.length && (filtering || !partial) && (
        <p className="description">
          {filtering ? '没有匹配的记录。' : '交稿和项目文件会显示在这里。'}
        </p>
      )}
      {rows.map((r) => (
        <div key={r.key} className="result-entry">
          <button className={'shelf-row' + ('disabled' in r ? ' task-row' : '')} onClick={r.go}
            disabled={'disabled' in r && r.disabled}>
            {r.info.includes('私聊') ? <FileText size={19} /> : <Files size={19} />}
            <div>
              <strong>{r.title}</strong>
              {!('disabled' in r) && <small>{r.info}{'fileVersion' in r && ' · V' + r.fileVersion}{'project' in r && r.project && ' · ' + r.project}</small>}
              <small>
                {'disabled' in r ? r.info : r.status} · {r.staff.map((s) => s.name).join('、')}
              </small>
            </div>
            <ChevronRight size={15} />
          </button>
          {'original' in r && r.original && (
            <button className="link" disabled={r.original.disabled} onClick={r.original.go}>
              查看原工作单
            </button>
          )}
        </div>
      ))}
    </section>
  )
}
