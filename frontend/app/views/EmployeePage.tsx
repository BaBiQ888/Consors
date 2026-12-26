import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DailyView } from '../hooks/useCompanySurface'
import { supportsEntryWork } from '../../modules/platform/application/workspace'
import { AppearanceEditor } from '../../modules/office/views/AppearanceEditor'
import { changeAppearance } from '../application/formCommands'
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
import { workLevel } from '../../../shared/domain/office/expansion'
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
  detail,
  collapsed,
  e,
  enterProject,
  go,
  mutate,
  open,
  operate,
  projects,
  sessionFor,
  setSelected,
  status,
  showBudget,
  taskPage,
  companyPorts,
}: { controls: ReactNode; detail?: ReactNode; collapsed: boolean } & Pick<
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
  | 'projects'
  | 'sessionFor'
  | 'setSelected'
  | 'status'
  | 'showBudget'
  | 'taskPage'
  | 'companyPorts'
>) {
  const daily = useContext(DailyView)
  const panel = useRef<HTMLDivElement>(null)
  const [designing, design] = useState('')
  const locked =
    e && (!!sessionFor(e.id) || !!current(e.id)?.work?.plan || !!current(e.id)?.work?.delegation)
  const tracking = employeeView === 'status'
  const profile = employeeView === 'profile' || employeeView === 'edit'
  const history = employeeView === 'history'
  const chatting = employeeView === 'chat'
  const working = !chatting && !profile && !history && !tracking
  useLayoutEffect(() => {
    const root = panel.current
    if (!root) return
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
  if (!e) return null
  return (
    <div ref={panel}>
      <div className="staff-header">
        <div className="office-person">
          <Avatar look={e.look} appearance={e.appearance} size={28} />
          <div>
            <h2 title={e.name}>{e.name}</h2>
            <small>{e.role}</small>
          </div>
          <Status label={status(e.id)} />
          {controls}
        </div>
        <div role="group" className="staff-views" aria-label="员工互动">
          {([
            ['chat', '聊天', chatting],
            ['task', '交代工作', working],
            ['status', '进度', tracking],
            ['profile', '档案', profile],
            ['history', '历史', history],
          ] as const).map(([view, label, active]) => (
            <button key={view} type="button" aria-pressed={active}
              onClick={() => interaction.choose(e.id, view)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {detail ?? (
        <>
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
                companyPorts={companyPorts}
              />
            </div>
          )}
          {tracking && !collapsed && duty && !unified && progress()}
          {profile && (
            <div className="office-more">
              <dl>
                {[
                  ['职位', e.role],
                  ['部门', e.dept],
                  ['性格', personalities[personality(e)].name],
                  ['直属上级', c.staff.find((y) => y.id === e.boss)?.name || 'CEO · 你'],
                  ['专属工位', e.seat],
                  ...(c.m21?.floors.length ? [['常驻楼层', workLevel(c, e.id) + 'F']] : []),
                ].map(([a, b]) => (
                  <div key={a}>
                    <dt>{a}</dt>
                    <dd>{b}</dd>
                  </div>
                ))}
              </dl>
              <div className="pair">
                <button className="secondary" disabled={locked} onClick={() => interaction.choose(e.id, 'edit')}>
                  <Pencil /> 编辑档案
                </button>
                <button className="custom-look" disabled={locked} onClick={() => design(e.id)}>
                  <Palette /> 自定义形象
                </button>
              </div>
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
              <button
                className="secondary wide"
                onClick={() => {
                  go('build')
                  setSelected(e.seat)
                }}
              >
                <Move />
                移动工位
              </button>
            </div>
          )}
          {(history || tracking) && (!daily || !duty || hasLocal) && (
            <>
              <div className="sub divider employee-records">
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
              {!hasLocal && (
                <p className="description">{duty ? '暂无项目或归档文件。' : '还没有任务记录。'}</p>
              )}
            </>
          )}
          {history && !collapsed && duty && progress()}
        </>
      )}
    </div>
  )
}
