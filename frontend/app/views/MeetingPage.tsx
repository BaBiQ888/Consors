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
  now,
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
  | 'now'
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
          now={now}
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
            每场选题会都有四名成员。达到讨论上限后等 CEO 拍板，不会自动派工。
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
