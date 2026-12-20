import { useLayoutEffect, useRef, useState } from 'react'
import type { Task } from '../../../../shared/domain/office/model'
import { staffRecord } from '../../../../shared/domain/office/journal'
import {
  goalProjectVersion, manageGoalProject, type GoalChange, type GoalProject,
} from '../../../../shared/domain/collaboration/project'
import { goalScope } from '../../employees/application/goalScope'
import { checkGoalProject } from '../../employees/hooks/entryClient'
import { pendingId } from '../../employees/hooks/entryConsent'
import type { ModuleProps } from '../../platform/application/workspace'

export function GoalTerms({ due, setDue, criteria, setCriteria }: {
  due: string
  setDue: (value: string) => void
  criteria: string
  setCriteria: (value: string) => void
}) {
  return (
    <>
      <label>
        截止日期（可选）
        <input type="date" aria-label="项目截止日期" value={due}
          min="1000-01-01" max="9999-12-31" onChange={(e) => setDue(e.target.value)} />
      </label>
      <label>
        验收条件（可选）
        <textarea aria-label="项目验收条件" rows={2} maxLength={320} value={criteria}
          placeholder="交付时要核对哪些内容？" onChange={(e) => setCriteria(e.target.value)} />
      </label>
    </>
  )
}

const labels = { active: '未结束或待核账', review: '待验收', help: '需要帮助' }
type Snapshot = Awaited<ReturnType<typeof checkGoalProject>>

export function GoalManagement({ c, p, mutate, files, onChange }: Pick<ModuleProps, 'c' | 'mutate'> & {
  p: GoalProject
  files: Task[]
  onChange: () => void
}) {
  const [expanded, show] = useState(false)
  const [owner, choose] = useState(p.owner)
  const [due, setDue] = useState(p.due ?? '')
  const [criteria, setCriteria] = useState(p.criteria ?? '')
  const [snapshot, display] = useState<Snapshot>()
  const [busy, wait] = useState(false)
  const [issue, report] = useState('')
  const [count, more] = useState(6)
  const request = useRef<AbortController | null>(null)
  const { leads } = goalScope(c, 'mission')
  const archived = p.archivedAt !== undefined
  const blocked = !snapshot || snapshot.rows.some((row) => row.state !== 'help')
  const changed = owner !== p.owner || due !== (p.due ?? '') || criteria.trim() !== (p.criteria ?? '')
  const scope = JSON.stringify([c.id, 'team', p.id, null])
  useLayoutEffect(() => () => request.current?.abort(), [])

  async function check(change?: GoalChange) {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    wait(true)
    report('')
    try {
      const result = await checkGoalProject(c.id, p.id, controller.signal)
      if (controller.signal.aborted) return
      display(result)
      if (pendingId(scope)) {
        display(undefined)
        return report('请先在派工区核对上一单的接单回执。')
      }
      if (!change) return
      if (result.revision !== snapshot?.revision)
        return report('工作状态已变化，请重新核对后再确认。')
      if (change !== 'reopen' && blocked) return
      if (mutate((live) => {
        const current = live.goalProjects?.find((item) => item.id === p.id)
        if (live.id !== c.id || !current || current.files.length !== files.length)
          throw Error('交付文件已变化，请重新核对。')
        if (typeof change !== 'string' && !goalScope(live, 'mission').members.includes(change.owner))
          throw Error('负责人权限已变化，请重新选择。')
        manageGoalProject(live, p.id, goalProjectVersion(p), change)
      }, '已更新目标项目')) onChange()
      else report('未能更新，请核对项目、日期和目标总长度。')
    } catch {
      if (controller.signal.aborted) return
      display(undefined)
      report('未能核对项目工作，请检查服务连接和版本后重试。')
    } finally {
      request.current = null
      if (!controller.signal.aborted) wait(false)
    }
  }

  return (
    <div className="ws-stack">
      <button className="link" type="button" aria-expanded={expanded} disabled={busy}
        onClick={() => { show(!expanded); if (!expanded) void check() }}>
        {expanded ? '收起项目设置' : '项目设置与交接'}
      </button>
      {expanded && (
        <fieldset className="ws-stack" disabled={busy}>
          <legend>核对工作和文件</legend>
          {busy && <small role="status">正在核对项目工作…</small>}
          {issue && <small role="alert">{issue}</small>}
          {snapshot && (
            <>
              <small>需关注 {snapshot.rows.length} 单 · 已存文件 {files.length} 份</small>
              {snapshot.rows.map((row) => (
                <small key={row.id}>{staffRecord(c, row.owner)?.name} · {labels[row.state]} · {row.id.slice(-8)}</small>
              ))}
              {files.slice(0, count).map((file) => (
                <small key={file.id}>{file.title} · {staffRecord(c, file.owner)?.name}</small>
              ))}
              {files.length > count && <button type="button" className="link"
                onClick={() => more(count + 6)}>更多交接文件</button>}
              {blocked && !archived && <small>请先处理未结束的工作、回执和待验收交稿，再更改项目。</small>}
            </>
          )}
          <button className="link" type="button" onClick={() => void check()}>重新核对工作</button>
          {archived ? (
            <button type="button" className="secondary" disabled={!snapshot}
              onClick={() => void check('reopen')}>恢复项目</button>
          ) : (
            <>
              <label>
                负责人
                <select aria-label="变更项目负责人" value={owner} onChange={(e) => choose(e.target.value)}>
                  {!leads.some((s) => s.id === owner) && <option value={owner} disabled>请选择在岗负责人</option>}
                  {leads.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.role}</option>)}
                </select>
              </label>
              <GoalTerms {...{ due, setDue, criteria, setCriteria }} />
              <small>请先另存需要的验收稿。修改后须重新授权，旧工作和文件保留原署名，不转交材料权限。归档只收起项目。</small>
              <button type="button" className="primary" disabled={blocked || !changed || !leads.some((s) => s.id === owner)}
                onClick={() => void check({ owner, due: due || undefined, criteria: criteria.trim() || undefined })}>
                {owner === p.owner ? '保存项目设置' : '确认交接并保存'}
              </button>
              <button type="button" className="secondary" disabled={blocked || changed}
                onClick={() => void check('archive')}>归档项目</button>
            </>
          )}
        </fieldset>
      )}
    </div>
  )
}
