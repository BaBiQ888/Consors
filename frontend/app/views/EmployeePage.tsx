import { AgentEntry } from '../../modules/employees/views/AgentSettings'
import Avatar from '../../modules/office/views/Avatar'
import { Career } from '../../modules/employees/views/Career'
import { ChevronRight, Heart, MessageCircle, Move, Pencil } from 'lucide-react'
import { ProjectCard } from '../../modules/collaboration/views/Meeting'
import { Status } from './display'
import { TaskRow } from './Rows'
import { involved } from '../../../shared/domain/office/people'
import { participant } from '../../../shared/domain/collaboration/project'
import { type ShellState } from '../hooks/useShell'

export function EmployeePage({
  c,
  current,
  e,
  enterProject,
  go,
  mutate,
  now,
  open,
  operate,
  page,
  projects,
  sessionFor,
  setLook,
  setSelected,
  status,
  taskPage,
}: Pick<
  ShellState,
  | 'c'
  | 'current'
  | 'e'
  | 'enterProject'
  | 'go'
  | 'mutate'
  | 'now'
  | 'open'
  | 'operate'
  | 'page'
  | 'projects'
  | 'sessionFor'
  | 'setLook'
  | 'setSelected'
  | 'status'
  | 'taskPage'
>) {
  return (
    <>
      {page === 'employee' && e && (
        <>
          <div className="identity">
            <Avatar look={e.look} size={74} />
            <h2>{e.name}</h2>
            <div>{e.role}</div>
            <Status label={status(e.id)} />
          </div>
          <AgentEntry staff={e} open={() => open('agentSettings')} />
          {!c.m17?.suspended.includes(e.id) && (
            <button
              className="link shelf-link"
              onClick={() => operate(68, { name: '员工编号', text: e.id })}
            >
              <MessageCircle />
              长期会话与工作偏好
              <ChevronRight />
            </button>
          )}
          <button
            className="link shelf-link"
            onClick={() => operate(20, { name: '员工编号', text: e.id })}
          >
            <Heart />
            生活档案与同事关系
            <ChevronRight />
          </button>
          <Career c={c} staff={e} change={mutate} view={taskPage} />
          <dl>
            {[
              ['部门', e.dept],
              ['直属上级', c.staff.find((y) => y.id === e.boss)?.name || 'CEO · 你'],
              ['专属工位', e.seat],
            ].map(([a, b]) => (
              <div key={a}>
                <dt>{a}</dt>
                <dd>{b}</dd>
              </div>
            ))}
          </dl>
          <div className="pair">
            <button
              className="secondary"
              disabled={
                !!sessionFor(e.id) ||
                !!current(e.id)?.work?.plan ||
                !!current(e.id)?.work?.delegation
              }
              onClick={() => {
                setLook(e.look)
                open('edit')
              }}
            >
              <Pencil />
              编辑档案
            </button>
            <button
              className="secondary"
              onClick={() => {
                go('build')
                setSelected(e.seat)
              }}
            >
              <Move />
              移动工位
            </button>
          </div>
          <div className="sub divider">
            <h3>任务记录</h3>
          </div>
          {projects
            .filter((p) => participant(p, e.id))
            .map((p) => (
              <ProjectCard key={p.id} p={p} open={() => enterProject(p.id)} />
            ))}
          {c.tasks
            .filter((v) => involved(v, e.id))
            .map((v) => (
              <TaskRow key={v.id} v={v} c={c} now={now} taskPage={taskPage} />
            ))}
          {!projects.some((p) => participant(p, e.id)) &&
            !c.tasks.some((v) => involved(v, e.id)) && (
              <p className="description">点“私聊交付”发送资料，可以让员工生成 Markdown 文件。</p>
            )}
        </>
      )}
    </>
  )
}
