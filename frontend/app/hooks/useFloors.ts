import { neighbor } from '../../modules/office/application/floorStack'
import { useLayoutEffect, useState } from 'react'
import type { Company } from '../../../shared/domain/office/model'
import { staffLevel } from '../../../shared/domain/office/expansion'
import type { FloorNavigation } from '../../modules/office/views/floorNavigation'
import type { Navigation } from './useNavigation'

type View = { company: string; level: number; locked: boolean; top: number; meetings?: boolean }
const key = (id: string) => 'consors:floor:v1:' + id

function restore(company: string, top: number): View {
  const initial = { company, top, level: 1, locked: false }
  try {
    const saved = JSON.parse(localStorage.getItem(key(company)) || 'null')
    if (Number.isInteger(saved?.level) && saved.level >= 1 && saved.level <= top)
      return { ...initial, level: saved.level, locked: saved.locked === true,
        meetings: saved.locked === true && saved.meetings === true }
  } catch { /* Private windows can keep the selection in memory. */ }
  return initial
}

export function useFloors(c: Company, { page, employee, go, hide, operate, setWorkspace, meetingLevel, switchLevel }: Pick<
  Navigation, 'page' | 'employee' | 'go' | 'hide' | 'operate' | 'setWorkspace' | 'meetingLevel' | 'switchLevel'
>): FloorNavigation {
  const top = 1 + (c.m21?.floors.length ?? 0)
  const [saved, save] = useState(() => restore(c.id, top))
  const [room, pick] = useState(0)
  const view = saved.company === c.id ? saved : restore(c.id, top)
  const locked = view.locked && view.level <= top
  const level = top > view.top && !locked ? top : Math.min(top, view.level)
  const owner = page === 'employee' && employee ? staffLevel(c, employee) : undefined
  useLayoutEffect(() => {
    if (view.meetings && page === 'home') switchLevel(true)
  }, [c.id])
  useLayoutEffect(() => {
    if (view !== saved || saved.top !== top) save({ company: c.id, level, locked, top })
    try {
      if (top > 1 || locked)
        localStorage.setItem(key(c.id), JSON.stringify({ level, locked, meetings: locked && meetingLevel || undefined }))
      else localStorage.removeItem(key(c.id))
    } catch { /* Storage is optional for this local view preference. */ }
  }, [c.id, level, locked, top, saved, meetingLevel])
  useLayoutEffect(() => {
    if (owner && !locked && owner !== level) save({ company: c.id, level: owner, locked, top })
  }, [c.id, employee, owner, locked])
  function select(next: number) {
    if (!Number.isInteger(next) || next < 1 || next > top || (!meetingLevel && next === level)) return
    if (meetingLevel) switchLevel(false)
    if (page === 'employee' && owner !== next) {
      go('home')
      hide(true)
    }
    save({ company: c.id, top, level: next, locked })
    pick(0)
  }
  return {
    meetings: meetingLevel,
    showMeetings: () => switchLevel(true),
    shift(step) {
      if (locked) return
      const next = neighbor(meetingLevel ? 'meeting' : level, step, top)
      if (next === 'meeting') switchLevel(true)
      else if (next) select(next)
    },
    level: page === 'build' ? 1 : level,
    locked,
    room,
    select,
    toggle: () => save({ company: c.id, level, locked: !locked, top }),
    manage(slot = 0) {
      pick(slot)
      operate(21)
    },
    enter(next) {
      select(next)
      setWorkspace(null)
    },
  }
}
