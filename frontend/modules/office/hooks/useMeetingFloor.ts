import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import type { ProjectRoom } from '../../../../shared/domain/office/projectRooms'
import { floorView, meetingPlan, overview } from '../application/meetingPlan'
import type { office } from '../application/office'

export function useMeetingFloor(
  world: RefObject<ReturnType<typeof office> | null>, c: Company,
  rooms: readonly ProjectRoom[], selected: number, blocked: boolean,
) {
  const stage = useRef<HTMLDivElement>(null)
  const [size, resize] = useState({ width: window.innerWidth, height: window.innerHeight })
  const [lens, position] = useState(overview)
  const plan = useMemo(() => meetingPlan(rooms.length), [rooms.length])
  const view = useMemo(() => floorView(plan, size, lens, plan.bays[selected]), [plan, size, lens, selected])
  const pan = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null)
  const signature = JSON.stringify(rooms.map(r => [r.id, r.layout, r.board, r.plants, r.color, r.members.map(id => {
    const p = c.staff.find(person => person.id === id)
    return [id, p?.look, p?.appearance]
  })]))
  useLayoutEffect(() => {
    const el = stage.current!
    function measure() {
      if (el.clientWidth && el.clientHeight) resize({ width: el.clientWidth, height: el.clientHeight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    const scene = world.current
    return () => { observer.disconnect(); scene?.releaseMeetings() }
  }, [world])
  useLayoutEffect(() => {
    world.current?.paintMeetings(c, rooms, plan, view)
  }, [world, view, plan, signature])
  // Zoom around the pointer, except when the open room needs the space above it.
  function zoom(factor: number, x = size.width / 2, y = size.height / 2) {
    position(old => {
      const actual = Math.min(old.zoom, view.limit)
      const next = Math.min(view.limit, Math.max(0.72, actual * factor))
      const k = next / actual
      return { zoom: next, dx: old.dx * k + (x - size.width / 2) * (1 - k),
        dy: old.dy * k + (y - (size.height - 34) / 2) * (1 - k) }
    })
  }
  useEffect(() => {
    const el = stage.current!
    function wheel(e: WheelEvent) {
      if (blocked) return
      e.preventDefault()
      zoom(Math.exp(-Math.max(-0.22, Math.min(0.22, e.deltaY * 0.002))), e.clientX, e.clientY)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [size, view.limit, blocked])
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (blocked || e.button !== 0 || e.isPrimary === false || pan.current ||
        (e.target as Element).closest('button')) return
    pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const p = pan.current
    if (!p || p.id !== e.pointerId || blocked) return
    const x = e.clientX - p.x, y = e.clientY - p.y
    if (!p.moved && Math.hypot(x, y) < 5) return
    p.x = e.clientX
    p.y = e.clientY
    p.moved = true
    position(old => ({ ...old, dx: old.dx + x, dy: old.dy + y }))
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    if (!pan.current || e.pointerId !== pan.current.id) return false
    move(e)
    const tap = !blocked && !pan.current.moved
    pan.current = null
    return tap
  }
  function cancel() { pan.current = null }
  return { stage, view, plan, zoom, percent: Math.round(view.px / view.fit * 100), begin, move, end, cancel,
    closest: lens.zoom >= view.limit, farthest: lens.zoom <= 0.72,
    home: () => position(overview) }
}
