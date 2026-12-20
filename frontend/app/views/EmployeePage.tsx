import { useState } from 'react'
import { EmployeeWorkStatus } from '../../modules/employees/views/WorkStatusPanel'
import { EmployeeConversation } from './OfficeNote'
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
  assign,
  current,
  interaction,
  duty,
  privateChat,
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
  showBrief,
  taskPage,
}: Pick<
  ShellState,
  | 'c'
  | 'assign'
  | 'current'
  | 'interaction'
  | 'duty'
  | 'privateChat'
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
  | 'showBrief'
  | 'taskPage'
>) {
  const [tracking, track] = useState(false)
  const related = c.tasks.filter((task) => !!e && involved(task, e.id))
  const [count, show] = useState(6)
  return (
    <>
      {page === 'employee' && e && (
        <>
          <div className="office-person">
            <Avatar look={e.look} size={46} />
            <div>
              <h2>{e.name}</h2>
              <small>{e.role}</small>
            </div>
            <Status label={status(e.id)} />
          </div>
          <EmployeeConversation
            c={c}
            e={e}
            interaction={interaction}
            duty={duty}
            mutate={mutate}
            privateChat={privateChat}
            operate={operate}
          />
          {duty && (
            <details
              className="office-more"
              onToggle={(ev) => {
                if (ev.currentTarget === ev.target) track(ev.currentTarget.open)
              }}
            >
              <summary>查看{e.name}的全部工作状态</summary>
              {tracking && (
                <EmployeeWorkStatus
                  c={c}
                  owner={e.id}
                  openTask={taskPage}
                  openProject={enterProject}
                  openWork={(root) => operate(72, { name: '工作单编号', text: '', workRoot: root })}
                  openBudget={showBrief}
                  navigate={operate}
                />
              )}
            </details>
          )}
          <details className="office-more" key={e.id}>
            <summary>员工档案与设置</summary>
            {!current(e.id) && !sessionFor(e.id) && interaction.active(e.id) && (
              <button
                className="link"
                aria-label={'给' + e.name + '派发任务'}
                onClick={() => assign(e.id)}
              >
                演示任务
              </button>
            )}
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
          </details>
          <div className="sub divider">
            <h3>任务记录</h3>
          </div>
          {projects
            .filter((p) => participant(p, e.id))
            .map((p) => (
              <ProjectCard key={p.id} p={p} open={() => enterProject(p.id)} />
            ))}
          {related.slice(0, count).map((v) => (
            <TaskRow key={v.id} v={v} c={c} now={now} taskPage={taskPage} />
          ))}
          {related.length > count && (
            <button className="link" onClick={() => show(count + 6)}>
              更多任务记录
            </button>
          )}
          {!projects.some((p) => participant(p, e.id)) && !related.length && (
            <p className="description">还没有任务记录。</p>
          )}
        </>
      )}
    </>
  )
}
