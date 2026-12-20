import { useOfficeInteraction } from './useOfficeInteraction'
import { type EventHooks, office } from '../../modules/office/application/office'
import { type Mode, lightKey, loadLight, periodAt } from '../../modules/office/application/studio'
import { type Room } from '../../../shared/domain/office/rooms'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type Session } from './useSession'
import { type Navigation } from './useNavigation'
import { type Overview } from './useOverview'
import { type Layout } from './useLayout'

export function useScene({
  c,
  employee,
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
  Session & Navigation & Overview & Layout,
  | 'c'
  | 'employee'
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
  const [areaId, setAreaId] = useState('')
  const board = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null),
    pins = useRef<HTMLDivElement>(null)
  const world = useRef<ReturnType<typeof office> | null>(null)
  const interaction = useOfficeInteraction(
    c,
    world,
    staffPage,
    toast,
    JSON.stringify([page, employee, modal, !!workspace, showVersions, isBuild, inPlan]),
    page === 'home',
  )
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
      if (s.kind === 'staff') staffPage(s.id)
      if (s.kind === 'item') {
        const staff = occupied(s.id)
        if (isBuild) {
          setSelected(s.id)
          hide(false)
        } else if (staff) staffPage(staff.id)
        else {
          setSelected(s.id)
          setPage('build')
          hide(false)
        }
      }
    },
  }
  useLayoutEffect(() => {
    world.current = office(canvas.current!, pins.current!, {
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
    })
    return () => world.current?.dispose()
  }, [])
  useLayoutEffect(() => {
    world.current?.update({
      c,
      period,
      build: isBuild,
      planning: inPlan,
      selected,
      focus: page === 'employee' ? employee : '',
    })
  }, [c, period, isBuild, inPlan, selected, page, employee])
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
