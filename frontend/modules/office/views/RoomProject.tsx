import { useState } from 'react'
import { bindProject, projectRooms, type ProjectRoom } from '../../../../shared/domain/office/projectRooms'
import { startGoalProject } from '../../../../shared/domain/collaboration/project'
import { GoalProjectRoom } from '../../projects/views/GoalProject'
import type { ModuleProps } from '../../platform/application/workspace'

type Props = Pick<ModuleProps, 'c' | 'mutate' | 'openBudget'> & { room: ProjectRoom; openFile: (id: string) => void }

export function RoomProject({ c, room, mutate, openFile, openBudget }: Props) {
  const existing = c.goalProjects?.find(p => p.id === room.project)
  const [owner, choose] = useState(room.members[0])
  const [title, rename] = useState(room.name)
  const [goal, describe] = useState('')
  const [link, select] = useState('')
  const [unlinking, confirm] = useState(false)
  const available = (c.goalProjects ?? []).filter(p =>
    p.archivedAt === undefined && !projectRooms(c).some(r => r.project === p.id))
  if (existing) return <div className="room-work">
    {!room.members.includes(existing.owner) && <p role="status">请将项目负责人加入本组，或在项目中更换负责人。</p>}
    <GoalProjectRoom {...{ c, mutate, openTask: openFile, openFile, openBudget }} p={existing} />
    {unlinking ? <div className="room-line">
      <button onClick={() => confirm(false)}>取消</button>
      <button onClick={() => {
        if (mutate(team => bindProject(team, room.id, ''))) confirm(false)
      }}>仅解除关联，保留项目</button>
    </div> : <button className="link" onClick={() => confirm(true)}>解除项目关联</button>}
  </div>
  if (!room.members.length) return <p className="room-empty">先邀请项目组成员，再一起立项。</p>
  const lead = room.members.includes(owner) ? owner : room.members[0]
  return <form className="room-form" onSubmit={e => {
    e.preventDefault()
    mutate(team => {
      const id = link || startGoalProject(team, { title, owner: lead, goal, material: '' })
      bindProject(team, room.id, id)
    }, link ? '已关联项目' : '已建立项目，可核对派工')
  }}>
    {available.length > 0 && <label>项目来源
      <select aria-label="关联已有项目" value={link} onChange={e => select(e.target.value)}>
        <option value="">新建目标项目</option>
        {available.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
      </select>
    </label>}
    {link ? <small>关联前请将项目负责人加入本组。项目目标会用于本组后续讨论。</small> : <>
      <label>项目名称<input required maxLength={48} value={title} onChange={e => rename(e.target.value)} /></label>
      <label>项目负责人
        <select aria-label="项目组负责人" value={lead} onChange={e => choose(e.target.value)}>
          {room.members.map(id => <option key={id} value={id}>{c.staff.find(s => s.id === id)?.name}</option>)}
        </select>
      </label>
      <label>共同目标<textarea required maxLength={1100} rows={3} value={goal} onChange={e => describe(e.target.value)}
        placeholder="这组人要一起完成什么？" /></label>
    </>}
    <button className="primary" disabled={!link && (!title.trim() || !goal.trim())}>
      {link ? '关联项目' : '创建项目'}
    </button>
  </form>
}
