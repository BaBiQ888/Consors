import { useContext } from 'react'
import { DailyView } from '../hooks/useCompanySurface'
import { ChevronRight, FilePenLine, FileText, UsersRound } from 'lucide-react'
import { CompanyResults } from './CompanyResults'
import { FileCenter } from '../../modules/projects/views/FileCenter'
import { GoalProjects } from '../../modules/projects/views/GoalProject'
import { MissionEntry } from '../../modules/employees/views/SupervisorPanel'
import { ProjectCard, ProjectEntry } from '../../modules/collaboration/views/Meeting'
import { TaskRow } from './Rows'
import { empty, taskLabel } from './display'
import { type ShellState } from '../hooks/useShell'

export function ProjectsPage({
  c,
  delegate,
  duty,
  enterProject,
  filter,
  go,
  live,
  match,
  mission,
  open,
  operate,
  page,
  projects,
  setFilter,
  setTask,
  startProject,
  taskPage,
  viewProjectFiles,
}: Pick<
  ShellState,
  | 'c'
  | 'delegate'
  | 'duty'
  | 'enterProject'
  | 'filter'
  | 'go'
  | 'live'
  | 'match'
  | 'mission'
  | 'open'
  | 'operate'
  | 'page'
  | 'projects'
  | 'setFilter'
  | 'setTask'
  | 'startProject'
  | 'taskPage'
  | 'viewProjectFiles'
>) {
  const daily = useContext(DailyView)
  return (
    <>
      {!daily && page === 'library' && (
        <button className="link shelf-link" onClick={() => operate(18)}>
          <FilePenLine />
          专业办公
          <ChevronRight />
        </button>
      )}
      {page === 'library' && (daily && duty ? (
        <CompanyResults key={c.id} {...{ c, operate, viewProjectFiles, setTask, open }} />
      ) : (
        <FileCenter key={c.id} concise={daily}
          c={c}
          open={viewProjectFiles}
          privateFile={(id) => {
            setTask(id)
            open('reader')
          }}
        />
      ))}
      {page === 'projects' && (
        <>
          <button className="link shelf-link" onClick={() => operate(13)}>
            <UsersRound />
            团队协作
            <ChevronRight />
          </button>
          <MissionEntry c={c} start={() => mission()} delegate={() => delegate()} />
          <ProjectEntry p={live} start={startProject} open={enterProject} />
          <GoalProjects c={c} open={enterProject} />
          <button className="link shelf-link" onClick={() => go('library')}>
            <FileText />
            文件中心 <ChevronRight />
          </button>
          <div className="tabs">
            {[
              '全部',
              '进行中',
              '待验收',
              '已完成',
              ...(c.tasks.some((task) => !task.work) ? ['历史记录'] : []),
              '待授权',
              '待补资料',
              '失败',
              '已停止',
            ].map((s) => (
              <button key={s} className={filter === s ? 'active' : ''} onClick={() => setFilter(s)}>
                {s}
              </button>
            ))}
          </div>
          {projects.filter(match).map((p) => (
            <ProjectCard c={c} key={p.id} p={p} open={() => enterProject(p.id)} />
          ))}
          {c.tasks
            .filter((v) => filter === '全部' || taskLabel(v) === filter)
            .map((v) => (
              <TaskRow key={v.id} v={v} c={c} taskPage={taskPage} />
            ))}
          {!(filter === '全部' && c.goalProjects?.length) && !projects.some(match) &&
            !c.tasks.some((v) => filter === '全部' || taskLabel(v) === filter) &&
            empty(
              filter === '全部' ? '暂无其他任务' : '暂无' + filter + '的任务',
            )}
        </>
      )}
    </>
  )
}
