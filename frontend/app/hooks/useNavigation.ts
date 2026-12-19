import { type Dialog, type Page } from '../application/routes'
import { type Seed } from '../../modules/platform/application/workspace'
import { type Signal } from '../../modules/office/application/studio'
import { useState } from 'react'
import { type Session } from './useSession'

export function useNavigation({
  c,
  duty,
  setError,
  setModal,
  setNotice,
}: Pick<Session, 'c' | 'duty' | 'setError' | 'setModal' | 'setNotice'>) {
  const [page, setPage] = useState<Page>('home'),
    [hidden, hide] = useState(false)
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
  const [demoCompare, setDemoCompare] = useState(false)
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
  const open = (d: Dialog) => {
    setError('')
    setModal(d)
  }
  const close = () => {
    setError('')
    setModal(null)
    setDemoCompare(false)
  }
  function go(p: Page) {
    if (p !== 'build') setDrawing(false)
    setPage(p)
    hide(false)
    setFilter('全部')
    if (p === 'build' && !c.items.some((i) => i.id === selected)) setSelected(c.items[0]?.id || '')
  }
  function showBrief() {
    duty?.check(true)
    open('brief')
  }
  function staffPage(id: string) {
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
    employee: '员工档案',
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
    page,
    setPage,
    hidden,
    hide,
    employee,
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
    demoCompare,
    setDemoCompare,
    projectId,
    drawing,
    setDrawing,
    isBuild,
    inPlan,
    inspect,
    open,
    close,
    go,
    showBrief,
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
