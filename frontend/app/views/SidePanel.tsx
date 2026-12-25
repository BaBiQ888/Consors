import { useContext } from 'react'
import { DailyView } from '../hooks/useCompanySurface'
import { CompanyHome } from './CompanyHome'
import { CompanyResults } from './CompanyResults'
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
  const daily = useContext(DailyView)
  const home = daily && page === 'home'
  const library = daily && page === 'library'
  const heading = home ? '办公室' : library ? '成果' : title
  const ActivePage = pages[page]
  return (
    <aside className="glass" aria-label={heading}>
      <div className="titleline paneltitle">
        {['employee', 'task', 'company', 'room', 'library'].includes(page) && (
          <button className="icon back" title="返回" aria-label="返回" onClick={() => go(daily ? 'home' : navPage)}>
            <ArrowLeft />
          </button>
        )}
        <h2>{heading}</h2>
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
        {home ? (
          <>
            <CompanyHome {...state} />
            <details className="company-manual">
              <summary>手动操作</summary>
              <Dashboard {...state} manual />
              <SideActions {...state} />
            </details>
          </>
        ) : (
          <>
            {library && duty && <CompanyResults key={c.id} c={c} operate={state.operate} />}
            <ActivePage {...state} />
          </>
        )}
      </div>
      {!home && !library && <SideActions {...state} />}
    </aside>
  )
}
