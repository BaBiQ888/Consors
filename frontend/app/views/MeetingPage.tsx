import { ChevronRight, MessagesSquare } from 'lucide-react'
import { ProjectCard, ProjectEntry, ProjectRoom } from '../../modules/collaboration/views/Meeting'
import { empty } from './display'
import { runStatus } from '../../modules/platform/application/duty'
import { type ShellState } from '../hooks/useShell'

export function MeetingPage({
  askProject,
  c,
  enterProject,
  live,
  open,
  operate,
  page,
  project,
  projects,
  startProject,
  updateProject,
}: Pick<
  ShellState,
  | 'askProject'
  | 'c'
  | 'enterProject'
  | 'live'
  | 'open'
  | 'operate'
  | 'page'
  | 'project'
  | 'projects'
  | 'startProject'
  | 'updateProject'
>) {
  return (
    <>
      {page === 'room' && project && (
        <ProjectRoom
          c={c}
          key={project.id}
          status={runStatus(c, project.attempt || project.reply?.id)}
          p={project}
          ask={askProject}
          change={updateProject}
          cancel={() => open('stopProject')}
          decide={() => open('choice')}
          files={() => open('files')}
          recap={() => operate(26, { name: '项目编号', text: project.id })}
        />
      )}
      {page === 'meeting' && (
        <>
          <ProjectEntry p={live} start={startProject} open={enterProject} />
          <button className="link shelf-link" onClick={() => operate(16)}>
            <MessagesSquare />
            智能会议
            <ChevronRight />
          </button>
          <p className="description">
            选题会立项后可留言或授权员工发言。由 CEO 拍板派工。
          </p>
          <div className="sub divider">
            <h3>会议记录</h3>
            <MessagesSquare size={16} />
          </div>
          {projects.map((p) => (
            <ProjectCard key={p.id} p={p} open={() => enterProject(p.id)} />
          ))}
          {!projects.length && empty('创建一个项目，邀请团队到会议桌旁讨论')}
        </>
      )}
    </>
  )
}
