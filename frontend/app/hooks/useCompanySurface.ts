import { createContext, useState } from 'react'

const preference = 'consors:office:full-interface:v1'
export const DailyView = createContext(true)

export function useCompanySurface() {
  const [daily, select] = useState(() => {
    try {
      return localStorage.getItem(preference) !== '1'
    } catch {
      return true
    }
  })
  function toggle() {
    select(!daily)
    try {
      if (daily) localStorage.setItem(preference, '1')
      else localStorage.removeItem(preference)
    } catch {
      // A browser refusing preference writes can still change views in memory.
    }
  }
  return { daily, toggle }
}
