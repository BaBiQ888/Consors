import { createContext } from 'react'

export type FloorNavigation = {
  meetings: boolean
  showMeetings: () => void
  shift: (step: number) => void
  level: number
  locked: boolean
  toggle: () => void
  select: (level: number) => void
  room: number
  manage: (room?: number) => void
  enter: (level: number) => void
}

export const FloorContext = createContext<FloorNavigation | null>(null)
