import { type Company, type Save, storeKey } from '../../../shared/domain/office/model'
import { type Dialog } from '../application/routes'
import { SpeechReceipts } from '../../modules/platform/application/speechReceipts'
import { DutyClient, hosted } from '../../modules/platform/application/duty'
import { RevisionQueue } from '../../modules/projects/application/revisions'
import { TeamQueue } from '../../modules/collaboration/application/team'
import { WorkQueue } from '../../modules/employees/application/tasks'
import { type WorkspaceStore, storageMessages } from '../../modules/platform/application/storage'
import { advanceWorkspace, commitCompany } from '../application/transactions'
import { useEffect, useRef, useState } from 'react'
import { useHarnessRestrictions } from '../../modules/employees/hooks/harnessClient'

type Mutate = (f: (c: Company) => void, message?: string) => boolean

export function useSession(storage: WorkspaceStore) {
  const [data, setData] = useState(storage.initial),
    dataRef = useRef(data)
  const c = data.companies.find((x) => x.id === data.active)!
  const [error, setError] = useState('')
  const [saveState, setSaveState] = useState(storage.state)
  const lastState = useRef(storage.state)
  const [showVersions, viewVersions] = useState(storage.state !== 'ready')
  const [proposal, setProposal] = useState<Save>()
  const confirmedReload = useRef(false)
  useEffect(() => {
    if (!proposal) return
    function guard(event: BeforeUnloadEvent) {
      if (confirmedReload.current) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [proposal])
  const volatile = saveState === 'quota' || saveState === 'unavailable'
  const storageWarning = saveState !== 'ready'
  const [modal, setModal] = useState<Dialog | null>(null)
  const [now, tick] = useState(Date.now()),
    [notice, setNotice] = useState('')
  const [revisions] = useState(() => new RevisionQueue())
  const [collaboration] = useState(() => new TeamQueue())
  const [queue] = useState(() => new WorkQueue())
  const timer = useRef(0)
  function toast(msg: string) {
    setNotice(msg)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setNotice(''), 2800)
  }
  function reportStorage() {
    if (lastState.current === storage.state) return
    lastState.current = storage.state
    setSaveState(storage.state)
    if (storage.state !== 'ready') viewVersions(true)
  }
  function canWrite() {
    storage.inspect()
    reportStorage()
    return storage.state === 'ready'
  }
  function save(s: Save, durable = false) {
    const status = storage.persist(s)
    reportStorage()
    if (status !== 'ready') {
      setProposal(storage.rejected)
      viewVersions(true)
      if (durable) throw Error(storageMessages[status])
      if (status !== 'quota' && status !== 'unavailable') return false
    } else {
      setProposal(undefined)
    }
    dataRef.current = s
    setData(s)
    return true
  }
  const [dutyError, setDutyError] = useState('')
  const [duty] = useState(() =>
    hosted()
      ? new DutyClient({ read: () => dataRef.current, save, canWrite, notify: toast }, setDutyError)
      : null,
  )
  useHarnessRestrictions(c, toast)
  const [speeches] = useState(() =>
    duty ? new SpeechReceipts({ read: () => dataRef.current, save, canWrite, notify: toast }) : null,
  )
  const workStore = {
    read: () => dataRef.current,
    save,
    canWrite,
    notify: toast,
    submit: duty?.submit,
  }
  const mutate: Mutate = (fn, msg) => {
    try {
      const team = commitCompany(dataRef.current, c.id, fn, save, Date.now(), !!duty)
      if (!team) return false
      if (team.duty?.pending.length) duty?.check()
      if (team.pendingSpeeches?.length) void speeches?.check()
      setError('')
      if (msg) toast(msg)
      return true
    } catch (err) {
      const text = (err as Error).message
      setError(text)
      if (!modal) toast(text)
      return false
    }
  }
  useEffect(() => {
    const check = () => {
      const tm = Date.now()
      tick(tm)
      if (storage.state !== 'ready') return
      duty?.check()
      void speeches?.check(tm)
      const s = dataRef.current

      const result = advanceWorkspace(s, tm, !!duty)
      if (result && save(result.fresh) && result.message) toast(result.message)
    }
    const observe = () => {
      canWrite()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === storeKey || event.key === null) observe()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', observe)
    window.addEventListener('focus', observe)
    if (canWrite()) save(dataRef.current)
    check()
    const interval = setInterval(check, 1000)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', observe)
      window.removeEventListener('focus', observe)
      speeches?.clear()
      queue.clear()
      collaboration.clear()
      revisions.clear()
      clearInterval(interval)
      clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])

  return {
    data,
    dataRef,
    c,
    error,
    setError,
    saveState,
    showVersions,
    viewVersions,
    proposal,
    confirmedReload,
    volatile,
    storageWarning,
    modal,
    setModal,
    now,
    notice,
    setNotice,
    toast,
    revisions,
    collaboration,
    queue,
    dutyError,
    duty,
    workStore,
    canWrite,
    save,
    mutate,
  }
}
export type Session = ReturnType<typeof useSession>
