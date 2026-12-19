import { BriefButton } from '../../modules/platform/views/Briefing'
import {
  Building2,
  ChevronRight,
  Clock3,
  FileText,
  Heart,
  PanelsTopLeft,
  Plus,
  UserRoundPlus,
} from 'lucide-react'
import { DeliveryResume } from '../../modules/projects/views/DeliveryHub'
import { MissionEntry, SupervisorInbox } from '../../modules/employees/views/SupervisorPanel'
import { NextOrder } from '../../modules/office/views/Industry'
import { ProjectEntry } from '../../modules/collaboration/views/Meeting'
import { StaffRow, TaskRow } from './Rows'
import { clock } from './display'
import { type ShellState } from '../hooks/useShell'

export function Dashboard({
  active,
  c,
  delegate,
  duty,
  dutyError,
  enterProject,
  expansion,
  featured,
  go,
  growth,
  hasGrowth,
  hire,
  loadingDemo,
  mission,
  note,
  now,
  open,
  operate,
  page,
  setFilter,
  showBrief,
  speaker,
  staffPage,
  startProject,
  status,
  taskPage,
}: Pick<
  ShellState,
  | 'active'
  | 'c'
  | 'delegate'
  | 'duty'
  | 'dutyError'
  | 'enterProject'
  | 'expansion'
  | 'featured'
  | 'go'
  | 'growth'
  | 'hasGrowth'
  | 'hire'
  | 'loadingDemo'
  | 'mission'
  | 'note'
  | 'now'
  | 'open'
  | 'operate'
  | 'page'
  | 'setFilter'
  | 'showBrief'
  | 'speaker'
  | 'staffPage'
  | 'startProject'
  | 'status'
  | 'taskPage'
>) {
  return (
    <>
      {page === 'home' && (
        <>
          <div className="stats">
            <button onClick={() => go('team')}>
              <b>{c.staff.length}</b>员工
            </button>
            <button onClick={() => go('team')}>
              <b>{c.depts.length}</b>部门
            </button>
            <button
              onClick={() => {
                go('projects')
                setFilter('进行中')
              }}
            >
              <b>{active}</b>进行中
            </button>
          </div>
          <button className="ws-home" onClick={() => operate(12)}>
            <PanelsTopLeft size={19} />
            <strong>经营工作台</strong>
            <small>计划 · 协作 · 分析</small>
            <ChevronRight size={15} />
          </button>
          <div className="ws-growth">
            <button
              type="button"
              onClick={() =>
                operate(20, speaker ? { name: '员工编号', text: speaker.id } : undefined)
              }
              title="员工生活"
            >
              <Heart size={15} />
              <span>{speaker && note ? speaker.name + ' · ' + note.text : '员工生活'}</span>
            </button>
            <button type="button" onClick={() => operate(21)}>
              <Building2 size={15} />
              楼层
            </button>
            <button
              type="button"
              onClick={growth ? () => operate(23) : expansion}
              disabled={loadingDemo}
            >
              {growth ? '协作订单' : hasGrowth ? '回到示例' : '成长示例'}
              <ChevronRight size={13} />
            </button>
          </div>
          <DeliveryResume c={c} open={operate} />
          <NextOrder c={c} open={operate} taskPage={taskPage} />
          {duty && <BriefButton c={c} error={dutyError} open={showBrief} />}
          <SupervisorInbox c={c} open={taskPage} />
          {c.staff.length >= 2 && (
            <MissionEntry start={() => mission()} delegate={() => delegate()} />
          )}
          {c.staff.length >= 4 && (
            <ProjectEntry p={featured} start={startProject} open={enterProject} />
          )}
          <div className="sub">
            <h3>团队成员</h3>
            <button className="link" onClick={() => hire()}>
              <UserRoundPlus />
              招聘员工
            </button>
          </div>
          {c.staff.slice(0, 5).map((p) => (
            <StaffRow key={p.id} p={p} status={status} staffPage={staffPage} />
          ))}
          {c.staff.length > 5 && (
            <button className="link" onClick={() => go('team')}>
              查看全部 {c.staff.length} 人 <ChevronRight />
            </button>
          )}
          {!c.staff.length && (
            <div className="intro">
              先成立部门，再招聘员工。你也可以先招一位直属 CEO 的员工。
              <button className="link" onClick={() => open('department')}>
                <Plus />
                创建部门
              </button>
            </div>
          )}
          {((c.projects?.length || 0) > 0 || c.tasks.some((t) => t.work?.body)) && (
            <button className="link shelf-link" onClick={() => go('library')}>
              <FileText />
              文件中心 <ChevronRight />
            </button>
          )}
          {c.tasks.length > 0 && (
            <>
              <div className="sub divider">
                <h3>最新项目</h3>
                <button className="link" onClick={() => go('projects')}>
                  全部
                  <ChevronRight />
                </button>
              </div>
              <TaskRow
                v={c.tasks.find((t) => t.state === 'review') || c.tasks[0]}
                c={c}
                now={now}
                taskPage={taskPage}
              />
            </>
          )}
          <div className="sub divider">
            <h3>工作室动态</h3>
            <Clock3 className="faint" size={16} />
          </div>
          {c.events.slice(0, 4).map((v, i) => (
            <div className="event" key={i}>
              <time>{clock(v.time)}</time>
              <div>{v.text}</div>
            </div>
          ))}
        </>
      )}
    </>
  )
}
