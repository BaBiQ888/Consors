import { fileKey, type DeskFile } from '../../modules/office/application/deskWork'
import { useDeskScreens } from './useDeskScreens'
import type { PatrolTarget } from '../../modules/office/application/patrolAim'
import { travelKeys } from '../../modules/office/application/patrol'
import { staffLevel } from '../../../shared/domain/office/expansion'
import { selectedAmenity } from '../../../shared/domain/office/floor'
import { useOfficeInteraction } from './useOfficeInteraction'
import { useFloors } from './useFloors'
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
  mutate,
  meetingLevel,
  switchLevel,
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
  setWorkspace,
  showVersions,
  staffPage,
  toast,
  workspace,
}: Pick<
  Session & Navigation & Overview & Layout & Assignments,
  | 'c'
  | 'mutate'
  | 'meetingLevel'
  | 'switchLevel'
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
  | 'setWorkspace'
  | 'showVersions'
  | 'staffPage'
  | 'toast'
  | 'workspace'
>) {
  const [zoom, setZoom] = useState(1),
    [cameraRoom, setCameraRoom] = useState<Room>('all'),
    [tags, setTags] = useState(true)
  const [inStudio, setInStudio] = useState(false)
  const [demoPhase, setDemoPhase] = useState('')
  const [areaId, setAreaId] = useState('')
  const board = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null),
    pins = useRef<HTMLDivElement>(null)
  const world = useRef<ReturnType<typeof office> | null>(null)
  const floors = useFloors(c, { page, employee, go, hide, operate, setWorkspace, meetingLevel, switchLevel })
  const scope = c.id + '/' + floors.level
  const [walk, setWalk] = useState('')
  const [thirdPerson, setThirdPerson] = useState(false)
  function switchView() { setThirdPerson(previous => !previous) }
  const [monitor, setMonitor] = useState<{ scope: string; owner: string; file?: string }>()
  const [nearby, setNearby] = useState<PatrolTarget>()
  const [conversation, setConversation] = useState<{ owner: string; topic?: { key: string; title: string; step: string } }>()
  const speaker = conversation?.owner
  function speak(owner: string) { setConversation(owner ? { owner } : undefined) }
  const [lockedMouse, setMouse] = useState(false)
  const available = !isBuild && !meetingLevel && !modal && !workspace && !showVersions
  const walking = available && inStudio && walk === scope
  const viewing = available && monitor?.scope === scope && c.staff.some(p =>
    p.id === monitor.owner && staffLevel(c, p.id) === floors.level) ? monitor.owner : ''
  const talking = walking && !viewing && c.staff.some(p => p.id === speaker &&
    staffLevel(c, p.id) === floors.level) ? speaker ?? '' : ''
  const feed = useDeskScreens(c, floors.level, walking || !!viewing, viewing || undefined)
  function inspectDesk(owner: string) {
    if (owner) setMonitor({ scope, owner, file: owner === talking ? conversation?.topic?.key : undefined })
  }
  function discuss(file: DeskFile) {
    if (!viewing || !walking || !world.current?.canDiscuss(viewing)) return false
    closeDesk()
    setConversation({ owner: viewing, topic: { key: fileKey(file), title: file.title, step: file.step } })
    return true
  }
  function closeDesk() { setMonitor(undefined) }
  function togglePatrol() {
    if (!available || !inStudio || gestures.carried) return
    closeDesk()
    setWalk(walking ? '' : scope)
  }
  useLayoutEffect(() => {
    if (speaker && !talking) speak('')
    if (!walking && walk) setWalk('')
    if (!viewing && monitor) closeDesk()
  }, [walking, viewing, scope, available, speaker, talking])
  const gestureScope = (meetings: boolean) => JSON.stringify([
    c.id, meetings ? 'home' : page, employee, employeeView, floors.level, meetings,
    modal, !!workspace, showVersions, isBuild, inPlan, inStudio, walking, viewing,
  ])
  const gestures = useOfficeInteraction(
    c, world, mutate, staffPage, toast, gestureScope(meetingLevel), page === 'home',
    { scope: gestureScope(true), enter: floors.showMeetings },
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
      staffPage(id, action === 'edit' ? 'edit' : 'profile')
      if (action === 'settings') open('agentSettings')
      else setLook(person.look)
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
    inspectDesk,
    shiftFloor: step => { if (!gestures.carried) floors.shift(step) },
    beginStaff: interaction.begin,
    move,
    zoom: setZoom,
    message: toast,
    activity: (id, text) => setActs((v) => ({ ...v, [id]: text })),
    pick(s) {
      if (!isBuild && s.id === c.id) {
        if (s.kind === 'manager') open('managerChat')
        if (s.kind === 'managerDesk') open('assistant')
      }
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
      inspectDesk: owner => callbacks.current.inspectDesk?.(owner),
      nearby: setNearby,
      speak,
      lockedMouse: setMouse,
      leavePatrol: () => setWalk(''),
      shiftFloor: step => callbacks.current.shiftFloor?.(step),
      beginStaff: (event, id) => callbacks.current.beginStaff?.(event, id),
      pick: (s) => callbacks.current.pick(s),
      move: (i) => callbacks.current.move(i),
      zoom: setZoom,
      room: (key, id) => {
        setCameraRoom(key)
        setAreaId(id)
      },
      message: toast,
      preview: setDemoPhase,
      activity: (i, s) => callbacks.current.activity(i, s),
    }
    setDemoPhase('')
    setNearby(undefined)
    setMouse(false)
    setCameraRoom('all')
    setAreaId('')
    setZoom(1)
    const scene = office(canvas.current!, pins.current!, hooks)
    setInStudio(scene.enhanced)
    world.current = scene
    return () => scene.dispose()
  }, [c.id])
  useLayoutEffect(() => {
    world.current?.update({
      c,
      screens: feed.screens,
      walking, thirdPerson,
      reading: !!viewing || !!talking,
      talking,
      level: floors.level,
      locked: floors.locked,
      period,
      build: isBuild,
      planning: inPlan || meetingLevel,
      meetings: meetingLevel,
      selected,
      focus: page === 'employee' ? employee : '',
    })
  }, [c, period, isBuild, inPlan, meetingLevel, selected, page, employee, floors.level, floors.locked, walking, thirdPerson, viewing, talking, feed.screens])
  useEffect(() => {
    function key(evt: KeyboardEvent) {
      if (
        meetingLevel || talking || evt.defaultPrevented || evt.isComposing ||
        (evt.target instanceof HTMLElement && evt.target.isContentEditable) ||
        (evt.target instanceof Element && evt.target.matches('textarea,input,select')) ||
        modal ||
        showVersions ||
        workspace ||
        evt.metaKey ||
        evt.ctrlKey ||
        evt.altKey
      )
        return
      const key = evt.key.toLowerCase()
      if (key === 'v' && available && inStudio) {
        evt.preventDefault()
        if (!evt.repeat) togglePatrol()
        return
      }
      if (viewing) {
        if (key === 'escape') { evt.preventDefault(); closeDesk() }
        return
      }
      if (walking) {
        if (travelKeys.includes(key)) world.current?.travel(key, true)
        else if (key === 'escape') togglePatrol()
        else if (key === '0') world.current?.control('reset')
        else if (key === 'c' && !evt.repeat) switchView()
        else if (key === 'f' && !evt.repeat) world.current?.toggleMouse()
        else if (key === 'e' && !evt.repeat) world.current?.inspectNearby()
        else return
        evt.preventDefault()
        return
      }
      const dirs: Record<string, [number, number]> = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      }
      if (inPlan) return
      if (!isBuild && !floors.locked && !interaction.carried &&
          (evt.key === 'PageUp' || evt.key === 'PageDown') &&
          !(evt.target instanceof Element && evt.target.closest('aside, .head-panel, .floor-menu, dialog'))) {
        evt.preventDefault()
        floors.shift(evt.key === 'PageUp' ? 1 : -1)
        return
      }
      const moving = selectedAmenity(selected, c.layout) ?? item
      if (isBuild && moving && dirs[evt.key]) {
        evt.preventDefault()
        const [dx, dz] = dirs[evt.key]
        move({ ...moving, x: moving.x + dx * 0.25, z: moving.z + dz * 0.25 })
      }
      if (evt.key === 'Escape') go('home')
      if (evt.key === '0') world.current?.control('reset')
      if (evt.key === '+' || evt.key === '=') world.current?.control('plus')
      if (evt.key === '-') world.current?.control('minus')
    }
    function release(evt: KeyboardEvent) {
      if (walking) world.current?.travel(evt.key.toLowerCase(), false)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', release)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', release)
    }
  })

  return {
    patrol: { walking, thirdPerson, switchView, viewing, inspectDesk, closeDesk, togglePatrol, nearby, feed, talking, speak, lockedMouse,
      discuss, topic: conversation?.topic, selectedFile: monitor?.file },
    floors,
    inStudio,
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
