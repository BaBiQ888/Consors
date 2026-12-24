import { showroom } from '../../modules/office/application/showroom/world'
import { useOfficeInteraction } from './useOfficeInteraction'
import { type EventHooks, office } from '../../modules/office/application/office'
import { type Mode, lightKey, loadLight, periodAt } from '../../modules/office/application/studio'
import { type Room } from '../../../shared/domain/office/rooms'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Session } from './useSession'
import { type Assignments } from './useAssignments'
import { type EmployeeAction, type Navigation } from './useNavigation'
import { type Overview } from './useOverview'
import { type Layout } from './useLayout'

export function useScene({
  c,
  employee,
  employeeView,
  current,
  sessionFor,
  setLook,
  operate,
  open,
  go,
  hide,
  inPlan,
  isBuild,
  item,
  modal,
  move,
  now,
  occupied,
  page,
  selected,
  setActs,
  setPage,
  setSelected,
  showVersions,
  staffPage,
  toast,
  workspace,
}: Pick<
  Session & Navigation & Overview & Layout & Assignments,
  | 'c'
  | 'employee'
  | 'employeeView'
  | 'current'
  | 'sessionFor'
  | 'setLook'
  | 'operate'
  | 'open'
  | 'go'
  | 'hide'
  | 'inPlan'
  | 'isBuild'
  | 'item'
  | 'modal'
  | 'move'
  | 'now'
  | 'occupied'
  | 'page'
  | 'selected'
  | 'setActs'
  | 'setPage'
  | 'setSelected'
  | 'showVersions'
  | 'staffPage'
  | 'toast'
  | 'workspace'
>) {
  const [zoom, setZoom] = useState(1),
    [cameraRoom, setCameraRoom] = useState<Room>('all'),
    [tags, setTags] = useState(true)
  const [show, setShow] = useState(() => window.location.hash === '#showroom')
  const [demoPhase, setDemoPhase] = useState('')
  const inStudio = show && !isBuild && !inPlan && c.staff.length <= 6
  useEffect(() => {
    if (show && c.staff.length > 6) {
      setShow(false)
      toast('样板间最多展示六人，已切回原办公室')
    }
  }, [show, c.staff.length])
  function switchStudio() {
    if (!inStudio && c.staff.length > 6)
      return toast('样板间最多可展示六人，当前公司请使用自由布置的办公室')
    setShow(!inStudio)
  }
  const [areaId, setAreaId] = useState('')
  const board = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null),
    pins = useRef<HTMLDivElement>(null)
  const world = useRef<ReturnType<typeof office> | null>(null)
  const gestures = useOfficeInteraction(
    c,
    world,
    staffPage,
    toast,
    JSON.stringify([
      page,
      employee,
      employeeView,
      modal,
      !!workspace,
      showVersions,
      isBuild,
      inPlan,
      inStudio,
    ]),
    page === 'home',
  )
  function choose(id: string, action: EmployeeAction) {
    const person = c.staff.find((s) => s.id === id)
    if (!person) return
    if (action === 'preferences' || action === 'relationships') {
      operate(action === 'preferences' ? 68 : 20, { name: '员工编号', text: id })
    } else if (action === 'seat') {
      go('build')
      setSelected(person.seat)
    } else if (action === 'edit' || action === 'settings') {
      if (
        action === 'edit' &&
        (sessionFor(id) || current(id)?.work?.plan || current(id)?.work?.delegation)
      ) {
        toast('员工正在协作，结束后再编辑档案。')
        return
      }
      staffPage(id, 'profile')
      if (action === 'settings') open('agentSettings')
      else {
        setLook(person.look)
        open('edit')
      }
    } else if (action === 'task' && page === 'home' && gestures.draft().goal.trim()) {
      gestures.give(id)
    } else {
      gestures.setReview('')
      staffPage(id, action)
    }
  }
  const interaction = { ...gestures, choose }
  const day = new Date(now)
  const [mode, setMode] = useState(loadLight)
  const period = periodAt(mode, day.getHours())
  function selectLight(m: Mode) {
    setMode(m)
    try {
      localStorage.setItem(lightKey, m)
    } catch {
      toast('光照设置仅在本次打开期间有效')
    }
  }
  const callbacks = useRef<EventHooks>(null!)
  callbacks.current = {
    beginStaff: interaction.begin,
    move,
    zoom: setZoom,
    message: toast,
    activity: (id, text) => setActs((v) => ({ ...v, [id]: text })),
    pick(s) {
      if (s.kind === 'staff') interaction.visit(s.id)
      if (s.kind === 'item') {
        const staff = occupied(s.id)
        if (isBuild) {
          setSelected(s.id)
          hide(false)
        } else if (staff) interaction.visit(staff.id)
        else {
          setSelected(s.id)
          setPage('build')
          hide(false)
        }
      }
    },
  }
  useLayoutEffect(() => {
    const hooks: EventHooks = {
      beginStaff: (event, id) => callbacks.current.beginStaff?.(event, id),
      pick: (s) => callbacks.current.pick(s),
      move: (i) => callbacks.current.move(i),
      zoom: setZoom,
      room: (key, id) => {
        setCameraRoom(key)
        setAreaId(id)
      },
      message: toast,
      activity: (i, s) => callbacks.current.activity(i, s),
    }
    setDemoPhase('')
    setCameraRoom('all')
    setAreaId('')
    setZoom(1)
    const stage = inStudio && showroom(canvas.current!, pins.current!, hooks, setDemoPhase)
    if (inStudio && !stage) {
      setShow(false)
      toast('此设备暂不支持 WebGL 2，已返回原办公室')
    }
    const scene = stage || office(canvas.current!, pins.current!, hooks)
    world.current = scene
    return () => scene.dispose()
  }, [inStudio, c.id])
  useLayoutEffect(() => {
    world.current?.update({
      c,
      period,
      build: isBuild,
      planning: inPlan,
      selected,
      focus: page === 'employee' ? employee : '',
    })
  }, [c, period, isBuild, inPlan, selected, page, employee, inStudio])
  useEffect(() => {
    function key(evt: KeyboardEvent) {
      if (
        (evt.target instanceof Element && evt.target.matches('textarea,input,select')) ||
        modal ||
        showVersions ||
        workspace ||
        evt.metaKey ||
        evt.ctrlKey ||
        evt.altKey
      )
        return
      const dirs: Record<string, [number, number]> = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      }
      if (inPlan) return
      if (isBuild && item && dirs[evt.key]) {
        evt.preventDefault()
        const [dx, dz] = dirs[evt.key]
        move({ ...item, x: item.x + dx * 0.25, z: item.z + dz * 0.25 })
      }
      if (evt.key === 'Escape') go('home')
      if (evt.key === '0') world.current?.control('reset')
      if (evt.key === '+' || evt.key === '=') world.current?.control('plus')
      if (evt.key === '-') world.current?.control('minus')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return {
    inStudio,
    switchStudio,
    demoPhase,
    interaction,
    canvas,
    board,
    pins,
    world,
    zoom,
    cameraRoom,
    tags,
    setTags,
    areaId,
    day,
    mode,
    period,
    selectLight,
  }
}
export type Scene = ReturnType<typeof useScene>
