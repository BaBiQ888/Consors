import { ArrowLeft, Minus, X } from 'lucide-react'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { HeadPoint } from '../../modules/office/application/office'
import Avatar from '../../modules/office/views/Avatar'
import type { ShellState } from '../hooks/useShell'
import { EmployeePage } from './EmployeePage'
import { ManagerPanel } from './ManagerPanel'
import { MeetingPage } from './MeetingPage'
import { OfficeForm } from './OfficeForm'
import { SideActions } from './SideActions'
import { TaskPage } from './TaskPage'

type Card = RefObject<HTMLDivElement | null>
type Anchor = { box: HTMLElement; x: number; y: number; width: number; start: number }

// Project first, then fit both cards into the visible part of the office.
// A nameplate may be hidden during a meeting or when labels are switched off.
function layout(canvas: HTMLCanvasElement, tags: boolean, panels: [Card, HeadPoint | undefined][]) {
  const rect = canvas.getBoundingClientRect()
  const view = window.visualViewport
  const left = (view?.offsetLeft ?? 0) + 8
  const top = (view?.offsetTop ?? 0) + (innerWidth < 720 && (view?.height ?? innerHeight) > 630 ? 104 : 8)
  const edge = Math.min(left + (view?.width ?? innerWidth) - 16, rect.left + rect.width - 6)
  const base = Math.min(top + (view?.height ?? innerHeight) - 16, rect.top + rect.height)
  const anchors: Anchor[] = []
  for (const [ref, point] of panels) {
    const box = ref.current
    if (!box) continue
    const width = box.offsetWidth
    const x = point && point.x >= 0 ? rect.left + point.x : -1
    const y = rect.top + (point?.y ?? 0)
    const visible = x >= left && x <= edge && y >= top && y <= base
    const above = y - (tags ? 41 : 12)
    const below = y + 66
    const enough = box.classList.contains('employee-panel') ? 184 : 204
    const side = !visible ? 'edge' : above - top >= enough || above - top >= base - below ? 'above' : 'below'
    const space = side === 'above' ? above - top : side === 'below' ? base - below : base - top - 74
    const height = Math.min(base - top, Math.max(164, space), 460)
    box.style.setProperty('--room', height + 'px')
    box.dataset.side = side
    box.toggleAttribute('data-tight', height < 260 && width >= 320)
    const start = Math.max(left, Math.min(visible ? x - width / 2 : edge - width, edge - width))
    anchors.push({ box, x, y: side === 'above' ? above : side === 'below' ? below : top + 74, width, start })
  }
  const [first, second] = anchors.sort((a, b) => a.x - b.x)
  if (second && first.width + second.width + 12 <= edge - left) {
    const overlap = first.start + first.width + 12 - second.start
    if (overlap > 0) {
      first.start = Math.max(left, Math.min(first.start - overlap / 2, edge - second.width - 12 - first.width))
      second.start = first.start + first.width + 12
    }
  } else if (second) {
    // A collapsed button must not land on the other person's input on a phone.
    const [small, large] = first.width < second.width ? [first, second] : [second, first]
    if (large.box.dataset.side === 'above' && small.box.dataset.side === 'above') {
      small.y += (tags ? 41 : 12) + 66
      small.box.dataset.side = 'below'
    } else if (large.box.dataset.side !== 'above') {
      small.y = top
      small.box.dataset.side = 'edge'
    }
  }
  for (const { box, x, y, width, start } of anchors) {
    const height = box.offsetHeight
    const anchor = box.dataset.side === 'above' ? y - height : y
    box.style.left = start + 'px'
    box.style.top = Math.max(top, Math.min(anchor, base - height)) + 'px'
    box.style.setProperty('--tip', Math.max(18, Math.min(x - start, width - 18)) + 'px')
  }
}

function EmployeePanel({ state, box, hidden }: { state: ShellState; box: Card; hidden: boolean }) {
  const { e, pins, go, hide, employeeView, employeeMinimized: minimized, setEmployeeMinimized } = state
  const id = e?.id
  const record = state.employeeRecord
  const editing = employeeView === 'edit'
  const scroll = useRef<HTMLDivElement>(null)
  const returnTo = useRef(0)
  function openRecord(kind: 'task' | 'room', target: string) {
    if (!record) returnTo.current = scroll.current?.scrollTop ?? 0
    state.openEmployeeRecord(kind, target)
  }
  const taskPage = (target: string) => openRecord('task', target)
  const enterProject = (target: string) => openRecord('room', target)
  function back() {
    if (editing && id) state.staffPage(id, 'profile')
    else state.setEmployeeRecord(undefined)
  }
  function close() {
    go('home')
    hide(true)
    const pin = Array.from(pins.current?.querySelectorAll<HTMLElement>('[data-office-owner]') ?? [])
      .find(el => el.dataset.officeOwner === id)
    if (pin && !pin.hidden) pin.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    returnTo.current = 0
  }, [employeeView])
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = record ? 0 : returnTo.current
  }, [employeeView, record])
  useLayoutEffect(() => {
    if (hidden || (minimized && document.activeElement?.closest('.manager-panel'))) return
    const target = minimized ? '.employee-restore' : editing ? 'form input[name="name"]'
      : record ? '.employee-back' : employeeView === 'chat' ? '#employee-message'
      : employeeView === 'task' ? '#employee-goal' : employeeView === 'collaborate' ? 'select' : ''
    const field = (target && box.current?.querySelector<HTMLElement>(target)) ||
      box.current?.querySelector<HTMLElement>('.staff-views [aria-pressed="true"]')
    field?.focus({ preventScroll: true })
  }, [box, hidden, id, employeeView, minimized, record, editing])
  if (!e) return null
  const returnLabel = employeeView === 'history' ? '历史记录' : state.title
  const detail = (editing || record) && (
    <div className="employee-detail">
      <button type="button" className="link employee-back" onClick={back}>
        <ArrowLeft size={14} />{editing ? '取消编辑' : '返回' + returnLabel}
      </button>
      {editing && <OfficeForm {...state} modal="edit" editing={e} />}
      {record === 'task' && (state.t ? (
        <>
          <TaskPage {...state} page="task" key={state.task} />
          <SideActions {...state} page="task" />
        </>
      ) : <p className="description">找不到这条任务记录。</p>)}
      {record === 'room' && (state.project || state.c.goalProjects?.some(p => p.id === state.projectId) ? (
        <MeetingPage {...state} page="room" taskPage={taskPage} enterProject={enterProject} />
      ) : <p className="description">找不到这条项目记录。</p>)}
    </div>
  )
  return (
    <div ref={box} role="dialog" aria-label={e.name + ' · ' + state.title} hidden={hidden}
      className={'head-panel employee-panel' + (minimized ? ' minimized' : '')}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return
        if (event.target instanceof Element && event.target.closest('dialog')) return
        event.preventDefault()
        if (detail && !minimized) back()
        else close()
      }}>
      {minimized && (
        <button type="button" className="employee-restore" onClick={state.expandEmployee}>
          <Avatar look={e.look} appearance={e.appearance} size={24} />展开{e.name}
        </button>
      )}
      <div ref={scroll} className="employee-scroll" hidden={minimized}>
        <EmployeePage {...state} taskPage={taskPage} enterProject={enterProject} detail={detail} collapsed={minimized} controls={
          <div className="employee-controls">
            <button type="button" aria-label="收起员工小窗" title="收起" onClick={() => setEmployeeMinimized(true)}><Minus /></button>
            <button type="button" aria-label="关闭员工小窗" title="关闭" onClick={close}><X /></button>
          </div>
        } />
        {!detail && <SideActions {...state} taskPage={taskPage} enterProject={enterProject} />}
      </div>
    </div>
  )
}

export function HeadPanels({ state }: { state: ShellState }) {
  const manager = useRef<HTMLDivElement>(null)
  const employee = useRef<HTMLDivElement>(null)
  const { canvas, world, tags, managerPanel, employeePanel, employeeMinimized, setEmployeeMinimized } = state
  const owner = employeePanel ? state.e?.id : undefined
  const hidden = !!(state.modal || state.workspace || state.showVersions || state.isBuild ||
    state.patrol.walking || state.patrol.viewing)
  useLayoutEffect(() => {
    const surface = canvas.current
    if (!surface || !world.current || hidden) return
    let points: [Card, HeadPoint | undefined][] = []
    const position = () => layout(surface, tags, points)
    const unsubscribe = world.current.watchHeads(owner, (boss, staff) => {
      points = [[manager, boss], [employee, staff]]
      position()
    })
    const resize = new ResizeObserver(position)
    if (manager.current) resize.observe(manager.current)
    if (employee.current) resize.observe(employee.current)
    const resized = () => {
      if (innerWidth < 720 && owner && managerPanel && !managerPanel.minimized && !employeeMinimized) {
        setEmployeeMinimized(true)
      }
      position()
    }
    window.addEventListener('resize', resized)
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', position)
    viewport?.addEventListener('scroll', position)
    return () => {
      unsubscribe()
      resize.disconnect()
      window.removeEventListener('resize', resized)
      viewport?.removeEventListener('resize', position)
      viewport?.removeEventListener('scroll', position)
    }
  }, [canvas, world, tags, hidden, managerPanel, owner, employeeMinimized, setEmployeeMinimized])
  return (
    <>
      {managerPanel && <ManagerPanel state={state} panel={managerPanel} box={manager} hidden={hidden} />}
      {owner && <EmployeePanel key={owner} state={state} box={employee} hidden={hidden} />}
    </>
  )
}
