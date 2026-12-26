import { useContext, type ReactNode } from 'react'
import { DailyView } from '../hooks/useCompanySurface'
import { supportsEntryWork } from '../../modules/platform/application/workspace'
import { AppearanceEditor } from '../../modules/office/views/AppearanceEditor'
import { changeAppearance } from '../application/formCommands'
import { useLayoutEffect, useRef, useState } from 'react'
import { EmployeeWorkStatus } from '../../modules/employees/views/WorkStatusPanel'
import { StaffChat } from '../../modules/employees/views/StaffChat'
import { EmployeeAssignment } from './OfficeNote'
import { AgentEntry } from '../../modules/employees/views/AgentSettings'
import Avatar from '../../modules/office/views/Avatar'
import { Career } from '../../modules/employees/views/Career'
import { ChevronRight, Heart, MessageCircle, Move, Palette, Pencil } from 'lucide-react'
import { ProjectCard } from '../../modules/collaboration/views/Meeting'
import { Status } from './display'
import { TaskRow } from './Rows'
import { involved, personalities, personality } from '../../../shared/domain/office/people'
import { participant } from '../../../shared/domain/collaboration/project'
import { type ShellState } from '../hooks/useShell'

export function EmployeePage({
  c,
  current,
  interaction,
  duty,
  privateChat,
  staffChat,
  employeeView,
  controls,
  collapsed,
  e,
  enterProject,
  go,
  mutate,
  open,
  operate,
  page,
  projects,
  sessionFor,
  setLook,
  setSelected,
  status,
  showBudget,
  taskPage,
}: { controls?: ReactNode; collapsed?: boolean } & Pick<
  ShellState,
  | 'c'
  | 'current'
  | 'interaction'
  | 'duty'
  | 'privateChat'
  | 'staffChat'
  | 'employeeView'
  | 'e'
  | 'enterProject'
  | 'go'
  | 'mutate'
  | 'open'
  | 'operate'
  | 'page'
  | 'projects'
  | 'sessionFor'
  | 'setLook'
  | 'setSelected'
  | 'status'
  | 'showBudget'
  | 'taskPage'
>) {
  const daily = useContext(DailyView)
  const panel = useRef<HTMLDivElement>(null)
  const [designing, design] = useState('')
  const locked =
    e && (!!sessionFor(e.id) || !!current(e.id)?.work?.plan || !!current(e.id)?.work?.delegation)
  const tracking = employeeView === 'status'
  const profile = employeeView === 'profile'
  const history = employeeView === 'history'
  const chatting = employeeView === 'chat'
  const working = !chatting && !profile && !history && !tracking
  useLayoutEffect(() => {
    const root = panel.current
    if (!root) return
    const scroller = root.closest('.scroller, .employee-scroll')
    if (scroller) scroller.scrollTop = 0
    if (employeeView === 'collaborate') {
      root.querySelector<HTMLSelectElement>('[aria-label="邀请协作同事"]')?.focus()
    }
    if (employeeView === 'file') {
      root.querySelector<HTMLInputElement>('[aria-label="添加便签资料"]')?.click()
    }
  }, [employeeView, e?.id])
  const related = (history || tracking) && e ? c.tasks.filter((task) => involved(task, e.id)) : []
  const [count, show] = useState(6)
  const hasLocal = !!related.length || !!e && projects.some(p => participant(p, e.id))
  const unified = daily && tracking && duty && supportsEntryWork()
  const progress = (inline?: ReadonlyMap<string, number>) => e && (
    <EmployeeWorkStatus
      c={c}
      owner={e.id}
      daily={daily ? { inline, hasLocal } : undefined}
      openTask={taskPage}
      openProject={enterProject}
      openWork={(root) => operate(72, { name: '工作单编号', text: '', workRoot: root })}
      openBudget={showBudget}
      navigate={operate}
    />
  )
  return (
    <>
      {page === 'employee' && e && (
        <div ref={panel}>
          <div className="staff-header">
            <div className="office-person">
              <Avatar look={e.look} appearance={e.appearance} size={controls ? 28 : 46} />
              <div>
                <h2>{e.name}</h2>
                <small>{e.role}</small>
              </div>
              <Status label={status(e.id)} />
              {controls}
            </div>
            <div role="group" className="staff-views" aria-label="员工互动">
              <button
                type="button"
                aria-pressed={chatting}
                onClick={() => interaction.choose(e.id, 'chat')}
              >
                聊天
              </button>
              <button
                type="button"
                aria-pressed={working}
                onClick={() => interaction.choose(e.id, 'task')}
              >
                交代工作
              </button>
              <button
                type="button"
                aria-pressed={tracking}
                onClick={() => interaction.choose(e.id, 'status')}
              >
                进度
              </button>
              <button
                type="button"
                aria-pressed={profile}
                onClick={() => interaction.choose(e.id, 'profile')}
              >
                档案
              </button>
            </div>
          </div>
          {chatting && !collapsed &&
            (interaction.active(e.id) ? (
              <StaffChat
                chat={staffChat(e)}
                assign={interaction.draft(e.id).goal ? undefined : (goal) => {
                  interaction.edit(e.id, { ...interaction.draft(e.id), goal })
                  interaction.choose(e.id, 'task')
                }}
                name={e.name}
                budget={showBudget}
                settings={() => interaction.choose(e.id, 'settings')}
                models={() => operate(33)}
              />
            ) : (
              <p className="description">员工当前不在岗，仍可查看进度与档案。</p>
            ))}
          {(working || (tracking && !collapsed)) && (
            <div className={unified ? 'hr-status employee-progress' : undefined}>
              <EmployeeAssignment
                otherWork={unified ? progress : undefined}
                employeeView={employeeView}
                showBrief={showBudget}
                c={c}
                e={e}
                interaction={interaction}
                duty={duty}
                mutate={mutate}
                privateChat={privateChat}
                operate={operate}
              />
            </div>
          )}
          {(tracking || history) && !collapsed && duty && !unified && progress()}
          {profile && (
            <div className="office-more">
              <button className="custom-look" disabled={locked} onClick={() => design(e.id)}>
                <Palette /> 自定义形象 <ChevronRight />
              </button>
              {designing === e.id && (
                <AppearanceEditor
                  name={e.name}
                  look={e.look}
                  appearance={e.appearance}
                  cancel={() => design('')}
                  apply={(value) => {
                    const saved = mutate(
                      (team) => changeAppearance(team, e.id, value),
                      '员工形象已保存',
                    )
                    if (saved) design('')
                    return saved
                  }}
                />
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
                  ['性格', personalities[personality(e)].name],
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
                  disabled={locked}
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
            </div>
          )}
          {(history || tracking) && (!daily || !duty || hasLocal) && (
            <>
              <div className="sub divider">
                <h3>{duty ? '项目与归档记录' : '任务记录'}</h3>
              </div>
              {projects
                .filter((p) => participant(p, e.id))
                .map((p) => (
                  <ProjectCard c={c} key={p.id} p={p} open={() => enterProject(p.id)} />
                ))}
              {related.slice(0, count).map((v) => (
                <TaskRow key={v.id} v={v} c={c} taskPage={taskPage} />
              ))}
              {related.length > count && (
                <button className="link" onClick={() => show(count + 6)}>
                  更多任务记录
                </button>
              )}
              {!projects.some((p) => participant(p, e.id)) && !related.length && (
                <p className="description">{duty ? '暂无项目或归档文件。' : '还没有任务记录。'}</p>
              )}
            </>
          )}
        </div>
      )}
    </>
  )
}
