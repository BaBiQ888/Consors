import { ChevronRight, MessagesSquare } from 'lucide-react'
import { ProjectCard, ProjectEntry, ProjectRoom } from '../../modules/collaboration/views/Meeting'
import { GoalProjectRoom, GoalProjects } from '../../modules/projects/views/GoalProject'
import { empty } from './display'
import { runStatus } from '../../modules/platform/application/duty'
import { type ShellState } from '../hooks/useShell'

export function MeetingPage({
  showProjectBudget,
  askProject,
  c,
  enterProject,
  live,
  open,
  operate,
  page,
  project,
  projectId,
  mutate,
  setTask,
  taskPage,
  projects,
  startProject,
  updateProject,
}: Pick<
  ShellState,
  | 'showProjectBudget'
  | 'askProject'
  | 'c'
  | 'enterProject'
  | 'live'
  | 'open'
  | 'operate'
  | 'page'
  | 'project'
  | 'projectId'
  | 'mutate'
  | 'setTask'
  | 'taskPage'
  | 'projects'
  | 'startProject'
  | 'updateProject'
>) {
  const goal = page === 'room' && c.goalProjects?.find((p) => p.id === projectId)
  const meetings = c.m16?.meetings ?? []
  if (goal) return (
    <GoalProjectRoom openBudget={() => showProjectBudget(goal.id)} key={goal.id} p={goal} c={c} mutate={mutate} openTask={taskPage}
      openFile={(id) => { setTask(id); open('reader') }} />
  )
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
            按目标派工，或开会讨论。选择首发文章模板可以召开选题会。
          </p>
          <GoalProjects c={c} open={enterProject} />
          <div className="sub divider">
            <h3>会议记录</h3>
            <MessagesSquare size={16} />
          </div>
          {meetings.map((m) => (
            <button className="project-card" key={m.id} aria-label={'打开智能会议' + m.title}
              onClick={() => operate(16, {
                name: '会议记录', text: '', transfer: { company: c.id, origin: { kind: 'meeting', id: m.id } },
              })}>
              <strong>{m.title}</strong>
              <span className="line">
                <small>智能会议 · 已处理 {m.issues.filter((issue) => issue.resolution).length}/{m.issues.length} 项议题</small>
                <ChevronRight size={15} />
              </span>
            </button>
          ))}
          {projects.map((p) => (
            <ProjectCard c={c} key={p.id} p={p} open={() => enterProject(p.id)} />
          ))}
          {!projects.length && !meetings.length && empty('暂无会议记录，可邀请同事开会讨论。')}
        </>
      )}
    </>
  )
}
