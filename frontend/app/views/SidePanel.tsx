import { ArrowLeft, PanelRightClose } from 'lucide-react'
import { CompaniesPage } from './CompaniesPage'
import { Dashboard } from './Dashboard'
import { EmployeePage } from './EmployeePage'
import { LayoutPage } from './LayoutPage'
import { LayoutToolbar } from './LayoutToolbar'
import { MeetingPage } from './MeetingPage'
import { type Page } from '../application/routes'
import { ProjectsPage } from './ProjectsPage'
import { type ShellState } from '../hooks/useShell'
import { SideActions } from './SideActions'
import { TaskPage } from './TaskPage'
import { TeamPage } from './TeamPage'

const pages = {
  room: MeetingPage,
  meeting: MeetingPage,
  home: Dashboard,
  company: CompaniesPage,
  team: TeamPage,
  employee: EmployeePage,
  library: ProjectsPage,
  projects: ProjectsPage,
  task: TaskPage,
  build: LayoutPage,
} satisfies Record<Page, React.ComponentType<ShellState>>
export function SidePanel(state: ShellState) {
  const { title, page, navPage, go, duty, dutyError, c, showBrief, hide, inPlan } = state
  const ActivePage = pages[page]
  return (
    <aside className="glass" aria-label={title}>
      <div className="titleline paneltitle">
        {['employee', 'task', 'company', 'room', 'library'].includes(page) && (
          <button className="icon back" title="返回" aria-label="返回" onClick={() => go(navPage)}>
            <ArrowLeft />
          </button>
        )}
        <h2>{title}</h2>
        {duty && page !== 'home' && (
          <button className="link panel-brief" onClick={showBrief}>
            {dutyError
              ? '连接中断'
              : c.duty?.ledger?.jobs.some((x) => x.status === 'budget')
                ? '等待额度'
                : '秘书简报'}
          </button>
        )}
        <button className="icon" onClick={() => hide(true)} aria-label="收起侧栏" title="收起侧栏">
          <PanelRightClose />
        </button>
      </div>
      <LayoutToolbar {...state} />
      <div
        className={'scroller ' + (page === 'room' ? 'room-wrapper' : '')}
        key={JSON.stringify([page, c.id, inPlan, page === 'employee' && state.employee])}
      >
        <ActivePage {...state} />
      </div>
      <SideActions {...state} />
    </aside>
  )
}
