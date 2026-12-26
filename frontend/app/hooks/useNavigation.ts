import { type Dialog, type ManagerMode, type Page } from '../application/routes'
import { type Seed } from '../../modules/platform/application/workspace'
import { type Signal } from '../../modules/office/application/studio'
import { useState } from 'react'
import { type Session } from './useSession'

export type EmployeeView =
  | 'chat'
  | 'task'
  | 'collaborate'
  | 'file'
  | 'status'
  | 'profile'
  | 'edit'
  | 'history'
export type EmployeeAction =
  | EmployeeView
  | 'preferences'
  | 'relationships'
  | 'settings'
  | 'seat'

export function useNavigation({
  c,
  duty,
  setError,
  setModal,
  setNotice,
}: Pick<Session, 'c' | 'duty' | 'setError' | 'setModal' | 'setNotice'>) {
  const [page, setPage] = useState<Page>('home'),
    [hidden, hide] = useState(false)
  const [meetingCompany, setMeetingCompany] = useState('')
  const meetingLevel = meetingCompany === c.id && page === 'home'
  function switchLevel(meetings: boolean) {
    go('home')
    setManagerPanel(undefined)
    hide(true)
    if (meetings) setMeetingCompany(c.id)
  }
  const [employee, setEmployee] = useState(''),
    [task, setTask] = useState(''),
    [selected, setSelected] = useState('')
  const [acts, setActs] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('全部')
  const [workspace, setWorkspace] = useState<{ id: number; seed?: Seed } | null>(null)
  function operate(id: number, seed?: Seed) {
    setNotice('')
    duty?.check(true)
    setWorkspace({ id, seed })
  }
  const [projectId, setProject] = useState('')
  const [drawing, setDrawing] = useState(false)
  const isBuild = page === 'build'
  const inPlan = isBuild && drawing && !hidden
  function inspect(cue: Signal) {
    switch (cue.action) {
      case 'budget':
        return showBrief()
      case 'task':
        return taskPage(cue.target)
      case 'project':
        return enterProject(cue.target)
      case 'files':
        enterProject(cue.target)
        return viewProjectFiles(cue.target)
    }
  }
  const [managerPanel, setManagerPanel] = useState<{
    mode: ManagerMode
    hasAssistant: boolean
    minimized?: boolean
  }>()
  const [employeeView, setEmployeeView] = useState<EmployeeView>('chat')
  const [employeeMinimized, setEmployeeMinimized] = useState(false)
  const employeePanel = page === 'employee'
  const [employeeRecord, setEmployeeRecord] = useState<'task' | 'room'>()
  function openEmployeeRecord(kind: 'task' | 'room', id: string) {
    if (kind === 'task') setTask(id)
    else setProject(id)
    setEmployeeRecord(kind)
  }
  const open = (d: Dialog | ManagerMode) => {
    if (d === 'assistant' || d === 'managerChat') {
      setMeetingCompany('')
      if (isBuild) go('home')
      if (employeePanel && innerWidth < 720) setEmployeeMinimized(true)
      setManagerPanel(previous => ({ mode: d, hasAssistant: d === 'assistant' || !!previous?.hasAssistant }))
      return
    }
    setError('')
    setModal(d)
  }
  const close = () => {
    setError('')
    setModal(null)
  }
  function go(p: Page) {
    setMeetingCompany('')
    setEmployeeRecord(undefined)
    if (p !== 'build') setDrawing(false)
    setPage(p)
    hide(false)
    setFilter('全部')
    if (p === 'build' && !c.items.some((i) => i.id === selected)) setSelected(c.items[0]?.id || '')
  }
  const [budgetFirst, setBudgetFirst] = useState(false)
  const [budgetTarget, setBudgetTarget] = useState('')
  function showBudget() {
    showProjectBudget('')
  }
  function showProjectBudget(id: string) {
    setBudgetTarget(id)
    setBudgetFirst(true)
    duty?.check(true)
    open('brief')
  }
  function showBrief() {
    setBudgetTarget('')
    setBudgetFirst(false)
    duty?.check(true)
    open('brief')
  }
  function expandEmployee() {
    if (innerWidth < 720) {
      setManagerPanel(previous => previous && !previous.minimized ? { ...previous, minimized: true } : previous)
    }
    setEmployeeMinimized(false)
  }
  function staffPage(id: string, view: EmployeeView = 'chat') {
    expandEmployee()
    if (view === 'edit') setError('')
    setEmployeeView(view)
    setEmployee(id)
    go('employee')
  }
  function taskPage(id: string) {
    setTask(id)
    go('task')
  }
  function enterProject(id: string) {
    setProject(id)
    go('room')
  }
  function viewProjectFiles(id: string) {
    setProject(id)
    open('files')
  }
  const title = {
    library: '文件中心',
    room: '协作项目',
    meeting: '会议室',
    home: '工作室概览',
    team: '员工与部门',
    projects: '项目进度',
    employee: {
      chat: '员工聊天',
      task: '交代工作',
      file: '交资料',
      collaborate: '找人协作',
      status: '工作进度',
      profile: '员工档案',
      edit: '编辑档案',
      history: '任务记录',
    }[employeeView],
    task: '任务详情',
    build: '布置办公室',
    company: '我的公司',
  }[page]
  const navPage =
    page === 'employee'
      ? 'team'
      : page === 'task' || page === 'room' || page === 'library'
        ? 'projects'
        : page === 'company'
          ? 'home'
          : page

  function resetNavigation() {
    setManagerPanel(undefined)
    setWorkspace(null)
    setEmployee('')
    setTask('')
    setProject('')
    setSelected('')
    setActs({})
    close()
    go('home')
  }

  return {
    meetingLevel,
    switchLevel,
    page,
    setPage,
    hidden,
    hide,
    employee,
    employeeView,
    employeePanel,
    expandEmployee,
    employeeRecord,
    openEmployeeRecord,
    setEmployeeRecord,
    employeeMinimized,
    setEmployeeMinimized,
    task,
    setTask,
    selected,
    setSelected,
    acts,
    setActs,
    filter,
    setFilter,
    workspace,
    setWorkspace,
    operate,
    projectId,
    drawing,
    setDrawing,
    isBuild,
    inPlan,
    inspect,
    managerPanel,
    setManagerPanel,
    open,
    close,
    go,
    showBrief,
    showBudget,
    showProjectBudget,
    budgetTarget,
    budgetFirst,
    staffPage,
    taskPage,
    enterProject,
    viewProjectFiles,
    title,
    navPage,
    resetNavigation,
  }
}
export type Navigation = ReturnType<typeof useNavigation>
