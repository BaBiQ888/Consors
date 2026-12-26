import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { AttentionContext } from '../../employees/hooks/useWorkStatus'
import { Bell } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import {
  CloudError,
  cloudPost,
  cloudToken,
  currentSession,
  setSession,
  type CloudSession,
} from '../../platform/application/cloud'
import {
  accountNotices,
  companyNotices,
  workNotices,
  entries,
  keyPrefix,
  type Entry,
  type Notice,
  type RemoteNotice,
} from '../application/inbox'

// Office, workspace and inbox share one subscription, one poll and one read cache.
const listeners = new Set<() => void>()
let revision = 0
const snapshot = () => revision
function emit() {
  revision++
  listeners.forEach((listener) => listener())
}

const historyLimit = 16384
const cache = new Map<string, Set<string>>()
const temporary = new Set<string>()
function markers(scope: string) {
  const known = cache.get(scope)
  if (known) return known
  const values = new Set<string>()
  try {
    const raw = JSON.parse(localStorage.getItem(scope) ?? '[]')
    if (Array.isArray(raw)) {
      for (const id of raw.slice(-historyLimit))
        if (typeof id === 'string' && /^[a-f0-9]{16}$/.test(id)) values.add(id)
    }
  } catch {
    temporary.add(scope)
  }
  cache.set(scope, values)
  return values
}

function syncMarkers(event: StorageEvent) {
  if (event.key && !event.key.startsWith(keyPrefix)) return
  for (const key of cache.keys())
    if ((!event.key || event.key === key) && !temporary.has(key)) cache.delete(key)
  emit()
}

export function mark(items: Entry[], read: boolean) {
  const changed = new Set<string>()
  for (const item of items) {
    const values = markers(item.scope)
    if (read === values.has(item.id)) continue
    if (read) values.add(item.id)
    else values.delete(item.id)
    changed.add(item.scope)
  }
  for (const scope of changed) {
    try {
      const values = [...markers(scope)].slice(-historyLimit)
      cache.set(scope, new Set(values))
      localStorage.setItem(scope, JSON.stringify(values))
      temporary.delete(scope)
    } catch {
      temporary.add(scope)
    }
  }
  if (changed.size) emit()
  return items.every(item => !temporary.has(item.scope) && markers(item.scope).has(item.id) === read)
}

let owner: CloudSession | undefined
let remote: Notice[] = []
let issue = ''
let request: AbortController | undefined
let expiry: number | undefined, poll: number | undefined
let optIn: { company: string; seen: Set<string>; initialized: boolean } | undefined
let received = false

function session() {
  return cloudToken() ? currentSession() : undefined
}

function onSession() {
  const next = session()
  if (owner === next) return
  request?.abort()
  request = undefined
  window.clearTimeout(expiry)
  window.clearTimeout(poll)
  owner = next
  remote = []
  received = false
  issue = ''
  optIn = undefined
  if (next) {
    // Never depend on the poll interval to hide an expired account.
    const expire = () => {
      const remaining = next.expires - Date.now()
      if (remaining <= 0) onSession()
      else expiry = window.setTimeout(expire, Math.min(remaining, 2147483647))
    }
    expire()
    poll = window.setTimeout(refresh, 2500)
  }
  emit()
}

export async function refresh() {
  onSession()
  const account = owner
  if (!account || !listeners.size) return
  window.clearTimeout(poll)
  request?.abort()
  const active = new AbortController()
  request = active
  const deadline = window.setTimeout(() => active.abort(), 12000)
  emit()
  try {
    const result = await cloudPost<{ items: RemoteNotice[] }>(
      { action: 'inbox', session: account.session },
      active.signal,
    )
    if (request !== active || session() !== account) return
    remote = accountNotices(account.username, result.items)
    received = true
    issue = ''
    return remote.length
  } catch (error) {
    if (request !== active || session() !== account) return
    remote = []
    if (error instanceof CloudError && (error.status === 401 || error.status === 403)) {
      setSession()
      onSession()
      return
    }
    issue = '暂时无法读取账号消息，已隐藏上次结果。请稍后重试。'
  } finally {
    window.clearTimeout(deadline)
    if (request === active) {
      request = undefined
      onSession()
      if (owner === account) poll = window.setTimeout(refresh, 20000)
      emit()
    }
  }
}

function subscribe(f: () => void) {
  listeners.add(f)
  if (listeners.size === 1) {
    window.addEventListener('consors:session', onSession)
    window.addEventListener('consors:inbox', refresh)
    window.addEventListener('storage', syncMarkers)
    window.addEventListener('focus', refresh)
    onSession()
  }
  return () => {
    listeners.delete(f)
    if (listeners.size) return
    window.removeEventListener('consors:session', onSession)
    window.removeEventListener('consors:inbox', refresh)
    window.removeEventListener('storage', syncMarkers)
    window.removeEventListener('focus', refresh)
    request?.abort()
    request = owner = optIn = undefined
    remote = []
    issue = ''
    received = false
    window.clearTimeout(expiry)
    window.clearTimeout(poll)
  }
}

function supported() {
  return (
    typeof window.Notification === 'function' &&
    typeof Notification.requestPermission === 'function'
  )
}

async function toggle(company: string, items: Entry[]) {
  if (optIn) {
    optIn = undefined
    emit()
    return '本页系统提醒已关闭。'
  }
  if (!supported()) return '此浏览器不支持系统提醒。'
  const before = session()
  let permission = Notification.permission
  try {
    if (permission === 'default') permission = await Notification.requestPermission()
  } catch {
    return '浏览器未授权系统提醒。'
  }
  if (permission !== 'granted') return '系统提醒未开启，可在浏览器的网站权限中允许通知。'
  if (before !== session() || !listeners.size) return '账号已切换，请重新开启。'
  optIn = { company, seen: new Set(items.map((i) => i.id)), initialized: received }
  emit()
  return '已开启本页系统提醒，仅提示新增数量。'
}

function alertNew(company: string, items: Entry[]) {
  if (!optIn) return
  if (optIn.company !== company || !supported() || Notification.permission !== 'granted') {
    optIn = undefined
    emit()
    return
  }
  let count = 0
  for (const item of items) {
    if (
      !item.read &&
      !optIn.seen.has(item.id) &&
      (item.destination.kind !== 'remote' || optIn.initialized)
    )
      count++
    optIn.seen.add(item.id)
  }
  if (received) optIn.initialized = true
  if (count) {
    try {
      new Notification('Consors 消息中心', {
        body: '有 ' + count + ' 条新消息，打开工作台查看。',
        tag: 'consors-inbox',
      })
    } catch {
      optIn = undefined
      emit()
    }
  }
}

export function useInbox(c: Company) {
  const version = useSyncExternalStore(subscribe, snapshot)
  const account = session()
  const active = account && account === owner
  const attention = useContext(AttentionContext)
  const orders = attention?.page?.items
  const attentionNotice = attention?.pending && (!attention.page || attention.error)
    ? '正在同步工作待办…'
    : attention?.error ? '工作待办未更新' : ''
  const local = useMemo(() => [...companyNotices(c), ...workNotices(c, orders ?? [])], [c, orders])
  const items = useMemo(
    () => entries([...local, ...(active ? remote : [])], markers),
    [local, active, version],
  )
  return {
    items,
    attention,
    attentionNotice,
    account,
    loading: !!active && !!request,
    issue: active ? issue : '',
    supported: supported(),
    enabled: optIn?.company === c.id && account === owner,
    toggle: () => toggle(c.id, items),
    async toggleWithReceipt() {
      const message = await toggle(c.id, items)
      return { message, enabled: optIn?.company === c.id && session() === owner }
    },
    temporary: items.some((item) => temporary.has(item.scope)),
  }
}

export function AttentionSync() {
  const attention = useContext(AttentionContext)
  const [retried, retry] = useState(false)
  const error = attention?.error
  useEffect(() => {
    if (!retried || error) return
    const timer = window.setTimeout(() => retry(false), 5000)
    return () => window.clearTimeout(timer)
  }, [retried, error])
  if (!attention) return null
  if (!error) return retried && <p role="status">工作待办已同步。</p>
  return (
    <p role={attention.pending ? 'status' : 'alert'}>
      {attention.pending ? '正在同步工作待办…' : (
        <>
          {retried ? '重新同步失败。' : '工作待办同步失败。'}{error}
          {attention.page && '当前显示上次同步的待办。'}
        </>
      )}
      <button type="button" className="link" disabled={attention.pending}
        onClick={() => { retry(true); attention.refresh() }}>重新同步</button>
    </p>
  )
}

export default function M42Bell({
  c,
  open,
  compact,
}: {
  c: Company
  open: () => void
  compact?: boolean
}) {
  const { items, attentionNotice } = useInbox(c)
  const unread = items.filter((i) => !i.read).length
  useEffect(() => {
    if (!compact) alertNew(c.id, items)
  }, [c.id, items, compact])
  const label = ['打开消息中心', (unread || !attentionNotice) && unread + ' 条未读', attentionNotice]
    .filter(Boolean).join('，')
  return (
    <button
      type="button"
      className={compact ? 'icon m42-bell m42-compact' : 'glass icon m42-bell'}
      aria-label={label}
      title={label}
      onClick={open}
    >
      <Bell size={compact ? 17 : 19} />
      {unread > 0 && <span aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </button>
  )
}
