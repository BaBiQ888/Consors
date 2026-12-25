import { useState } from 'react'
import { GoalProjects } from '../../modules/projects/views/GoalProject'
import type { ModuleProps } from '../../modules/platform/application/workspace'
import { TaskRow } from '../views/Rows'

// The server feed covers employee orders and billing. Local projects and
// saved work can exist without a server receipt, including in offline copies.
export function LocalWork({ c, openTask, openProject }: Pick<ModuleProps, 'c' | 'openTask' | 'openProject'>) {
  const [limit, show] = useState(8)
  const projects = c.projects ?? []
  const tasks = c.tasks.filter(t => t.work)
  const total = projects.length + tasks.length
  return (
    <section className="ws-card company-work" aria-label="本地项目与任务">
      <h3>项目与任务</h3>
      {openProject && <GoalProjects c={c} open={openProject} />}
      {openProject && projects.slice(0, limit).map(p =>
        <button key={p.id} className="task-row" onClick={() => openProject(p.id)}>{p.title}</button>)}
      {tasks.slice(0, Math.max(0, limit - projects.length)).map(t =>
        <TaskRow key={t.id} v={t} c={c} taskPage={openTask} />)}
      {total > limit && <button className="link" onClick={() => show(limit + 8)}>查看更多</button>}
      {!total && !c.goalProjects?.length && <p className="ws-muted">本公司尚未保存项目或任务。</p>}
    </section>
  )
}
