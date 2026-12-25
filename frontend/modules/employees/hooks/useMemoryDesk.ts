import { useEffect, useRef, useState } from 'react'
import { type MemoryLayer, validMemoryList } from '../../../../shared/contracts/memory'
import { callHarness } from '../../platform/application/workspace'

export type MemoryEntry = {
  id: string
  title: string
  text: string
  updated: number
  source?: string
  layer?: MemoryLayer
}
export type Directory = { owner: string; session: string; revision: string; entries: MemoryEntry[] }
export type MemoryChange =
  | {
      op: 'saveMemory'
      revision: string
      id?: string
      title: string
      text: string
      source?: string
      layer?: MemoryLayer
      compress?: true
    }
  | { op: 'forgetMemory'; revision: string; id: string }

// A write returns a new list. Check the one requested change and the other
// rows before displaying success, including when the server assigned the id.
export function matches(previous: Directory, next: Directory, change: MemoryChange) {
  if (previous.revision !== change.revision || next.revision === previous.revision) return false
  const rows = new Map(next.entries.map((entry) => [entry.id, entry]))
  const original = previous.entries.find((entry) => entry.id === change.id)
  if (change.id && !original) return false
  for (const entry of previous.entries) {
    if (entry.id === change.id) continue
    const row = rows.get(entry.id)
    if (
      !row ||
      row.title !== entry.title ||
      row.text !== entry.text ||
      row.source !== entry.source ||
      (row.layer ?? 'personal') !== (entry.layer ?? 'personal') ||
      row.updated !== entry.updated
    )
      return false
    rows.delete(entry.id)
  }
  if (change.op === 'forgetMemory') return rows.size === 0
  const [saved] = rows.values()
  return (
    rows.size === 1 &&
    (!change.id || saved.id === change.id) &&
    saved.title === change.title &&
    saved.text === change.text &&
    (saved.layer ?? 'personal') === (change.layer ?? original?.layer ?? 'personal') &&
    saved.source === (change.source ?? original?.source)
  )
}

export function useMemoryDesk(company: string, owner: string, session: string, onChanged: () => void) {
  const [directory, show] = useState<Directory>()
  const [pending, setPending] = useState(false)
  const [error, warn] = useState('')
  const active = useRef<AbortController | undefined>(undefined)
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = undefined
    },
    [company, owner, session],
  )

  async function request(change?: MemoryChange) {
    if (active.current || (change && (!directory || error || change.revision !== directory.revision)))
      return false
    const ctrl = new AbortController()
    active.current = ctrl
    setPending(true)
    // A delete or a competing write may already have taken effect.
    // Only repopulate the view after validating the fresh directory.
    show(undefined)
    warn('')
    const timeout = window.setTimeout(() => {
      ctrl.abort()
      active.current = undefined
      setPending(false)
      warn('请求超时，请重新读取长期记忆核对结果。')
      if (change) onChanged()
    }, 10000)
    const clear = () => clearTimeout(timeout)
    ctrl.signal.addEventListener('abort', clear, { once: true })
    try {
      const command = change ? { ...change, approved: true } : { op: 'memory' }
      const next = await callHarness(company, { ...command, owner, session }, ctrl.signal)
      if (active.current !== ctrl) return false
      if (!validMemoryList(next, owner, session)) throw Error('记忆清单与当前员工会话不匹配。')
      if (change && (!directory || !matches(directory, next, change)))
        throw Error('无法核对本次记忆变更。')
      show(next)
      warn('')
      if (directory && directory.revision !== next.revision) onChanged()
      return true
    } catch (e) {
      if (active.current === ctrl) {
        warn((e as Error).message + ' 请重新读取长期记忆核对结果。')
        if (change) onChanged()
      }
      return false
    } finally {
      clear()
      ctrl.signal.removeEventListener('abort', clear)
      if (active.current === ctrl) {
        active.current = undefined
        setPending(false)
      }
    }
  }
  return { directory, error, pending, request }
}
