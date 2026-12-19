import { ChevronRight, Clock3, FilePenLine, FileText, UsersRound } from 'lucide-react'
import { FileCenter } from '../../modules/projects/views/FileCenter'
import { MissionEntry } from '../../modules/employees/views/SupervisorPanel'
import { ProjectCard, ProjectEntry } from '../../modules/collaboration/views/Meeting'
import { TaskRow } from './Rows'
import { demoName } from '../../demos/demo'
import { empty, taskLabel } from './display'
import { type ShellState } from '../hooks/useShell'

export function ProjectsPage({
  c,
  data,
  delegate,
  demo,
  enterProject,
  filter,
  go,
  live,
  loadingDemo,
  match,
  mission,
  now,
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
  | 'data'
  | 'delegate'
  | 'demo'
  | 'enterProject'
  | 'filter'
  | 'go'
  | 'live'
  | 'loadingDemo'
  | 'match'
  | 'mission'
  | 'now'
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
  return (
    <>
      {page === 'library' && (
        <button className="link shelf-link" onClick={() => operate(18)}>
          <FilePenLine />
          专业办公
          <ChevronRight />
        </button>
      )}
      {page === 'library' && (
        <FileCenter
          c={c}
          demo={demo}
          demoExists={data.companies.some((y) => y.name === demoName)}
          loading={loadingDemo}
          open={viewProjectFiles}
          privateFile={(id) => {
            setTask(id)
            open('reader')
          }}
        />
      )}
      {page === 'projects' && (
        <>
          <button className="link shelf-link" onClick={() => operate(13)}>
            <UsersRound />
            团队协作
            <ChevronRight />
          </button>
          {c.staff.length >= 2 && (
            <MissionEntry start={() => mission()} delegate={() => delegate()} />
          )}
          <ProjectEntry p={live} start={startProject} open={enterProject} />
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
              '已暂停',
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
          <p className="demo-note">
            <Clock3 size={16} />
            私聊任务按执行结果交付，演示任务每轮 45 秒
          </p>
          {projects.filter(match).map((p) => (
            <ProjectCard key={p.id} p={p} open={() => enterProject(p.id)} />
          ))}
          {c.tasks
            .filter((v) => filter === '全部' || taskLabel(v) === filter)
            .map((v) => (
              <TaskRow key={v.id} v={v} c={c} now={now} taskPage={taskPage} />
            ))}
          {!projects.some(match) &&
            !c.tasks.some((v) => filter === '全部' || taskLabel(v) === filter) &&
            empty(
              filter === '全部' ? '点击“私聊交付”，从一份参考资料开始' : '暂无' + filter + '的任务',
            )}
        </>
      )}
    </>
  )
}
