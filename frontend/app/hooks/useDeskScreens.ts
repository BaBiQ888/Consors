import { useEffect, useMemo, useState } from 'react'
import type { DeskRow } from '../../../shared/contracts/work-status'
import type { Company } from '../../../shared/domain/office/model'
import { staffLevel } from '../../../shared/domain/office/expansion'
import { listenForWork } from '../../modules/employees/hooks/useWorkStatus'
import { callHarness, supportsEntryFeedback } from '../../modules/platform/application/workspace'
import { deskReply, deskWork } from '../../modules/office/application/deskWork'

type Snapshot = { scope: string; rows: DeskRow[]; error?: boolean }

export function useDeskScreens(c: Company, level: number, enabled: boolean, historyOwner?: string) {
  const owners = enabled && supportsEntryFeedback()
    ? c.staff.filter(p => staffLevel(c, p.id) === level).map(p => p.id).sort() : []
  const scope = owners.length ? JSON.stringify([c.id, level, owners, historyOwner]) : ''
  const [snapshot, set] = useState<Snapshot>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!scope) { set(undefined); return }
    const lifetime = new AbortController()
    let timer: number | undefined
    let active = false, dirty = false, revision: string | undefined
    async function read() {
      window.clearTimeout(timer)
      if (document.hidden || lifetime.signal.aborted) return
      if (active) { dirty = true; return }
      active = true
      dirty = false
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(8000)])
      try {
        const reply: unknown = await callHarness(c.id, { op: 'deskScreens', owners, historyOwner, ifRevision: revision }, signal)
        signal.throwIfAborted()
        const data = deskReply(reply, owners, revision, historyOwner)
        if (data) {
          revision = data.revision
          set({ scope, rows: data.rows })
        }
      } catch {
        revision = undefined
        if (!lifetime.signal.aborted) set({ scope, rows: [], error: true })
      } finally {
        active = false
        if (!document.hidden && !lifetime.signal.aborted)
          timer = window.setTimeout(read, dirty ? 300 : revision ? 10000 : 30000)
      }
    }
    const stop = listenForWork(c.id, read)
    document.addEventListener('visibilitychange', read)
    void read()
    return () => {
      lifetime.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', read)
      stop()
    }
  }, [scope, attempt])
  const current = scope && snapshot?.scope === scope ? snapshot : undefined
  const screens = useMemo(() => deskWork(c, current?.rows ?? []), [c, current])
  return { screens, error: !!current?.error, pending: !!scope && !current,
    refresh: scope ? () => { set(undefined); retry(n => n + 1) } : undefined }
}
