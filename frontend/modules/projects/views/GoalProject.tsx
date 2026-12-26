import { useState, type FormEvent } from 'react'
import { ChevronRight, FileText } from 'lucide-react'
import { staffRecord } from '../../../../shared/domain/office/journal'
import { goalInstruction, goalProjectVersion, startGoalProject, type GoalProject } from '../../../../shared/domain/collaboration/project'
import { remaining } from '../../platform/application/duty'
import { GoalManagement, GoalTerms } from './GoalManagement'
import { goalScope } from '../../employees/application/goalScope'
import { readMaterial } from '../../employees/application/readMaterial'
import { EntryArchive } from '../../employees/views/EntryArchive'
import { supportsEntryFeedback, type ModuleProps } from '../../platform/application/workspace'

type ProjectProps = Pick<ModuleProps, 'c' | 'mutate'>

export function GoalProjectForm({
  c, mutate, opened, active, error,
}: ProjectProps & { opened: (id: string) => void; active: boolean; error: string }) {
  const { leads } = goalScope(c, 'mission')
  const [owner, choose] = useState(leads[0]?.id || '')
  const [title, setTitle] = useState('')
  const [goal, setGoal] = useState('')
  const [due, setDue] = useState('')
  const [criteria, setCriteria] = useState('')
  const [material, setMaterial] = useState('')
  const [loading, wait] = useState(false)
  const [issue, report] = useState('')
  async function attach(file: File) {
    wait(true)
    report('')
    try {
      const doc = await readMaterial(file)
      if (doc.text.length > 12000) throw Error('项目资料最多 12,000 字，请精简后再选择。')
      setMaterial(doc.text)
    } catch (e) {
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  function save(event: FormEvent) {
    event.preventDefault()
    if (loading || issue) return
    let id = ''
    if (mutate((live) => {
      if (live.id !== c.id || !goalScope(live, 'mission').members.includes(owner))
        throw Error('负责人已变化，请重新选择。')
      id = startGoalProject(live, { title, goal, owner, material, due: due || undefined, criteria: criteria.trim() || undefined })
    })) opened(id)
  }
  if (!active) return null
  if (!leads.length)
    return <p role="status">请先为在岗员工开启模型写稿权限，再选择项目负责人。</p>
  return (
    <form className="work-form pitch" onSubmit={save}>
      <p className="description">负责人根据目标和进度决定如何完成，按需邀请你授权的同事。</p>
      <label>
        项目标题
        <input required aria-label="项目标题" maxLength={48} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        负责人
        <select aria-label="项目负责人" value={owner} onChange={(e) => choose(e.target.value)}>
          {leads.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.role}</option>)}
        </select>
      </label>
      <label>
        项目目标
        <textarea required rows={3} aria-label="项目目标" maxLength={1100}
          placeholder="希望达成什么？"
          value={goal} onChange={(e) => setGoal(e.target.value)} />
      </label>
      <GoalTerms {...{ due, setDue, criteria, setCriteria }} />
      <label>
        项目资料（可选）
        <textarea rows={3} aria-label="项目资料" maxLength={12000} disabled={loading}
          value={material} onChange={(e) => { setMaterial(e.target.value); report('') }} />
      </label>
      <input type="file" aria-label="选择项目资料" accept=".txt,.md,.markdown" disabled={loading}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void attach(file)
          e.target.value = ''
        }}
      />
      <small>目标和资料会保存在公司存档并随其导出。立项不调用模型，下一步再确认本单参与人、工具和资料。</small>
      {(issue || error) && <p role="alert" className="error">{issue || error}</p>}
      <button className="primary wide"
        disabled={loading || !!issue || !goal.trim() || !title.trim() || !leads.some((p) => p.id === owner)}>
        立项并核对派工
      </button>
    </form>
  )
}

export function GoalProjects({ c, open }: Pick<ModuleProps, 'c'> & { open: (id: string) => void }) {
  const [limit, more] = useState(6)
  const [archived, showArchived] = useState(false)
  const all = c.goalProjects ?? []
  const list = all.filter((p) => (p.archivedAt !== undefined) === archived)
  if (!all.length) return null
  return (
    <section aria-label="目标项目">
      <h3>目标项目</h3>
      {(archived || all.length > list.length) && (
        <button className="link" type="button" onClick={() => { showArchived(!archived); more(6) }}>
          {archived ? '返回当前项目' : '查看已归档项目（' + (all.length - list.length) + '）'}
        </button>
      )}
      {list.slice(0, limit).map((p) => (
        <button key={p.id} className="project-card" onClick={() => open(p.id)} aria-label={'打开项目' + p.title}>
          <strong>{p.title}</strong>
          <span className="line">
            <small>{staffRecord(c, p.owner)?.name}负责{archived ? ' · 已归档' : ' · 查看进度'}{p.due && ' · 截止 ' + p.due}{p.files.length > 0 && ' · 已存文件 ' + p.files.length}</small>
            <ChevronRight size={15} />
          </span>
        </button>
      ))}
      {list.length > limit && <button className="link" onClick={() => more(limit + 6)}>更多目标项目</button>}
    </section>
  )
}

export function GoalProjectRoom({
  c, p, mutate, openBudget, openTask, openFile,
}: ProjectProps & Pick<ModuleProps, 'openTask' | 'openBudget'> & { p: GoalProject; openFile: (id: string) => void }) {
  const [assigning, assign] = useState(!p.files.length)
  const [limit, more] = useState(6)
  const room = c.m21?.projectRooms?.find(r => r.project === p.id)
  const eligible = goalScope(c, 'mission').members
  const members = room ? eligible.filter(id => room.members.includes(id)) : eligible
  const key = goalProjectVersion(p)
  const saved = new Set(p.files)
  const files = saved.size ? c.tasks.filter((t) => t.work && saved.has(t.work.attempt)) : []
  const archived = p.archivedAt !== undefined
  const enabled = !archived && members.includes(p.owner)
  const limitSet = c.duty?.ledger?.limits[p.id]
  return (
    <section className="work-form goal-project" aria-label="目标项目">
      <h3>{p.title}</h3>
      {room && <small>{room.name} · {room.members.length} 人项目组</small>}
      <small>{staffRecord(c, p.owner)?.name}负责</small>
      <p className="description">{p.goal}</p>
      {p.due && <p>截止日期 · <time dateTime={p.due}>{p.due}</time></p>}
      {p.criteria && <p className="description">验收条件 · {p.criteria}</p>}
      {supportsEntryFeedback() && (
        <>
          <button type="button" className="link" onClick={openBudget}>
            项目预算与用量 · {limitSet ? '上限 ' + limitSet.calls + ' 次' : '沿用公司额度'}
            {c.duty?.ledger && ' · 可用 ' + remaining(c, p.id) + ' 次'}
          </button>
          <GoalManagement key={JSON.stringify([c.id, key, archived, files.length])} {...{ c, p, mutate, files }}
            onChange={() => assign(false)} />
        </>
      )}
      {p.material && (
        <details>
          <summary>查看项目资料 · 每次派工需单独勾选</summary>
          <div className="entry-result">{p.material}</div>
        </details>
      )}
      {files.slice(0, limit).map((t) => (
        <button key={t.id} className="link shelf-link" onClick={() => openTask(t.id)}>
          <FileText size={16} />{t.title}<ChevronRight size={16} />
        </button>
      ))}
      {files.length > limit && <button className="link" onClick={() => more(limit + 6)}>更多已存文件</button>}
      {!supportsEntryFeedback() ? <p role="status">连接支持自主执行的本机服务后，可核对工作进度和派工。</p> : (
        <>
          {archived ? <small>项目已归档，恢复后可继续派工。</small> : enabled ? (
            <button className="link" aria-expanded={assigning} onClick={() => assign(!assigning)}>
              {assigning ? '收起派工，只看进度' : '核对派工'}
            </button>
          ) : <small>负责人已离岗或权限发生变化，请先核对员工档案。</small>}
          <EntryArchive
            c={c}
            mutate={mutate}
            openFile={openFile}
            origin={{ kind: 'team', id: p.id }}
            versionKey={key}
            verifyCurrent={(live) => live.goalProjects?.some((row) => row.id === p.id && goalProjectVersion(row) === key) ?? false}
            owner={p.owner}
            members={members}
            goal={goalInstruction(p)}
            material={p.material}
            blocked={archived ? '请先恢复项目。' : undefined}
            readOnly={!assigning || !enabled}
            office={{ submitted: () => assign(false) }}
          />
        </>
      )}
    </section>
  )
}
