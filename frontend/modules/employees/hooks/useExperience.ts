import { isExperienceText, deliveredSource } from '../../../../shared/contracts/experience'
import { useEffect, useRef, useState } from 'react'
import { callHarness } from '../../platform/application/workspace'
import type { WorkJob, SessionView } from './harnessClient'

export type ExperienceGrant = { owner: string; session: string; id: string }
type Method = { source: string; text: string; kind: 'manual' | 'proposal' }
type Entry = ExperienceGrant & Method & { created: number }
type Command =
  | { op: 'experience' }
  | ({ op: 'remember'; approved: true } & Method)
  | { op: 'forget'; approved: true; id: string }

export function validMethod(text: unknown): text is string {
  return isExperienceText(text)
}

export function proposals(task: WorkJob) {
  if (task.engine !== 'model') return []
  return task.history.flatMap((e) => {
    if (
      e.type !== 'tool' ||
      e.name !== 'propose_experience' ||
      !e.call ||
      !e.args ||
      typeof e.args !== 'object'
    )
      return []
    return 'text' in e.args && validMethod(e.args.text) ? [e.args.text] : []
  })
}

export function completedSources(tasks: WorkJob[], { owner, id }: SessionView) {
  const jobs = new Map(tasks.map((t) => [t.id, t]))
  return tasks.filter((t) => deliveredSource(jobs, t, owner, id)).reverse()
}

// Key both consumers by company, employee and session. No request on mount
// or on board refresh, and no method text in company state or the order.
export function useExperience(company: string, { owner, id }: SessionView) {
  const [entries, setEntries] = useState<Entry[]>()
  const [forgotten, setForgotten] = useState<string[]>([])
  const [error, warn] = useState('')
  const [pending, setPending] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    [company, owner, id],
  )

  async function request(command: Command) {
    if (active.current) return false
    const ctrl = new AbortController()
    active.current = ctrl
    setPending(true)
    warn('')
    const timer = window.setTimeout(() => ctrl.abort(), 10000)
    const cancelTimer = () => clearTimeout(timer)
    ctrl.signal.addEventListener('abort', cancelTimer, { once: true })
    try {
      const result = await callHarness(company, { ...command, owner, session: id }, ctrl.signal)
      if (ctrl.signal.aborted) throw Error()
      const rows: Entry[] = result?.entries
      const removed: string[] = result?.forgotten ?? []
      if (!Array.isArray(removed) || removed.some((source) => typeof source !== 'string'))
        throw Error('经验来源清单错误，请重新读取。')
      if (
        !Array.isArray(rows) ||
        rows.length > 12 ||
        rows.some(
          (r) =>
            !r ||
            r.owner !== owner ||
            r.session !== id ||
            typeof r.id !== 'string' ||
            !r.id ||
            typeof r.source !== 'string' ||
            !Number.isSafeInteger(r.created) ||
            !['manual', 'proposal'].includes(r.kind) ||
            !validMethod(r.text),
        )
      )
        throw Error('经验与当前会话不匹配，请重新读取。')
      setEntries(rows)
      setForgotten(removed)
      return true
    } catch (e) {
      if (ctrl === active.current)
        warn(ctrl.signal.aborted ? '请求超时，请重新读取经验核对结果。' : (e as Error).message)
      return false
    } finally {
      cancelTimer()
      ctrl.signal.removeEventListener('abort', cancelTimer)
      if (ctrl === active.current) {
        active.current = null
        setPending(false)
      }
    }
  }
  return { entries, forgotten, error, pending, request }
}
