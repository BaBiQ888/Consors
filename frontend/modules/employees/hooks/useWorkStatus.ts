import { createContext, useEffect, useState } from 'react'
import { validWorkOrigin, workStates, type WorkDelivery } from '../../../../shared/contracts/work-status'
import { callHarness } from '../../platform/application/workspace'

const limit = 20
const workChange = 'consors:work-change'
export function invalidateWork(company: string, fromDesk = false) {
  window.dispatchEvent(new CustomEvent(workChange, { detail: { company, fromDesk } }))
}
export function listenForWork(company: string, refresh: () => void, entry = false) {
  function sync(event: Event) {
    const update = (event as CustomEvent).detail
    if (update?.company === company && (!entry || update.fromDesk)) refresh()
  }
  window.addEventListener(workChange, sync)
  return () => window.removeEventListener(workChange, sync)
}
const maxPolls = 60
const pollDelay = 5000
const deadline = 10000
const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value)
const validText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 240 && !/[\p{Cc}\p{Cs}]/u.test(value)

export type WorkItem = {
  source: 'duty' | 'harness'
  id: string
  root: string
  owner: string
  kind: string
  label: string
  state: string
  step: string
  reason: string
  next: string
  updated: number
  target?: string
  progress?: string
  trace?: string
  delivery?: WorkDelivery
  origin?: { kind: string; id: string }
}
type Page = { revision: string; items: WorkItem[]; nextCursor: string | null; page: number }
type Read = { page: 1; cursor?: undefined } | { page: number; cursor: string; revision: string }
const invalid = '工作状态响应不匹配，请刷新首屏。'

// Keep only display fields. Unexpected detail, source text and tool input
// must never get into component state, even if an older server includes them.
function project(row: WorkItem, owner?: string) {
  if (!row) throw Error(invalid)
  const {
    source,
    id,
    root,
    owner: worker,
    kind,
    label,
    state,
    step,
    reason,
    next,
    updated,
    progress,
    delivery,
    trace,
    origin,
    target,
  } = row
  if (
    (source !== 'duty' && source !== 'harness') ||
    ![id, root, worker, kind].every(validId) ||
    (owner !== undefined && owner !== worker) ||
    !workStates.includes(state) ||
    ![label, step, reason, next].every(validText) ||
    !label ||
    !step ||
    !Number.isSafeInteger(updated) ||
    updated < 0 ||
    updated > 8640000000000000 ||
    (target !== undefined && !validId(target)) ||
    (trace !== undefined && (typeof trace !== 'string' || !/^[a-f0-9]{32}$/.test(trace))) ||
    (progress !== undefined && !validText(progress)) ||
    (delivery !== undefined && (source !== 'harness' || state !== 'done' || root !== id ||
      !['pending', 'accepted', 'returned', 'none'].includes(delivery))) ||
    (origin !== undefined && !validWorkOrigin(origin))
  )
    throw Error(invalid)
  return {
    source,
    id,
    root,
    owner: worker,
    kind,
    label,
    state,
    step,
    reason,
    next,
    updated,
    progress,
    ...(delivery ? { delivery } : {}),
    ...(trace ? { trace } : {}),
    target,
    origin: origin && { kind: origin.kind, id: origin.id },
  }
}

function pageFor(
  response: unknown,
  request: Read,
  previous: Page | undefined,
  owner?: string,
): Page {
  if (!response || typeof response !== 'object') throw Error(invalid)
  const { version, revision, items, nextCursor, more, unchanged } = response as Record<
    string,
    unknown
  >
  if (version !== 1 || typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision))
    throw Error(invalid)
  if (request.cursor && request.revision !== revision) throw Error('工作列表已变化')
  if (
    unchanged === true &&
    request.page === 1 &&
    previous?.page === 1 &&
    previous.revision === revision &&
    items === undefined &&
    nextCursor === undefined &&
    more === undefined
  )
    return previous
  if (
    unchanged !== undefined ||
    !Array.isArray(items) ||
    items.length > limit ||
    typeof more !== 'boolean' ||
    (more
      ? typeof nextCursor !== 'string' ||
        nextCursor.length > 768 ||
        !/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(nextCursor) ||
        !items.length ||
        nextCursor === request.cursor
      : nextCursor !== null)
  )
    throw Error(invalid)
  const rows = items.map((item) => project(item, owner))
  if (new Set(rows.map((item) => item.source + ':' + item.id)).size !== rows.length)
    throw Error(invalid)
  return {
    revision,
    items: rows,
    nextCursor: typeof nextCursor === 'string' ? nextCursor : null,
    page: request.page,
  }
}

// Mounted with a company/employee key. No shared cache. Pagination replaces
// the visible page, never appends observations from different revisions.
export function useWorkStatus(company: string, owner?: string, attention = false) {
  const [page, show] = useState<Page>()
  const [pending, setPending] = useState(true)
  const [error, warn] = useState('')
  const [polling, auto] = useState(false)
  const [request, read] = useState<Read>({ page: 1 })
  useEffect(() => listenForWork(company, () => read({ page: 1 })), [company])
  useEffect(() => {
    let active: AbortController | undefined
    let timer: number | undefined
    let timeout: number | undefined
    let remaining = maxPolls
    let previous = request.page === 1 && page?.page === 1 && !error ? page : undefined
    let scheduled = false
    function schedule() {
      if (!scheduled || document.hidden) return
      timer = window.setTimeout(refresh, attention ? 15000 : pollDelay)
    }
    function visibility() {
      window.clearTimeout(timer)
      schedule()
    }
    function fail(message: string) {
      active = undefined
      warn(message)
      setPending(false)
      auto(false)
    }
    async function refresh() {
      if (active) return
      scheduled = false
      const controller = new AbortController()
      active = controller
      setPending(true)
      timeout = window.setTimeout(() => {
        controller.abort()
        fail('读取工作状态超时，请刷新首屏。')
      }, deadline)
      try {
        const result = await callHarness(
          company,
          {
            op: 'workStatus',
            ...(attention ? { attention: true } : {}),
            owner,
            limit,
            cursor: request.cursor,
            ifRevision: previous?.revision,
          },
          controller.signal,
        )
        if (controller.signal.aborted) return
        const next = pageFor(result, request, previous, owner)
        previous = next
        show(next)
        warn('')
        scheduled =
          request.page === 1 &&
          remaining-- > 0 &&
          (attention ||
            next.items.some((item) =>
              ['queued', 'running', 'waiting', 'approval', 'budget', 'uncertain'].includes(item.state),
            ))
        auto(scheduled)
        schedule()
      } catch (e) {
        if (!controller.signal.aborted)
          fail(
            attention && e instanceof Error && e.message.includes('工作状态筛选')
              ? '本机服务未接受待办筛选。请核对前后端版本，若刚更新过，请重启本机后端后再试。'
              : e instanceof Error && e.message === invalid
                ? invalid
                : request.cursor
                  ? '工作列表可能已变化，请刷新首屏后重新翻页。'
                  : '无法读取工作状态，请检查本机服务后刷新首屏。',
          )
      } finally {
        window.clearTimeout(timeout)
        if (active === controller) {
          active = undefined
          setPending(false)
        }
      }
    }
    auto(false)
    void refresh()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.clearTimeout(timer)
      window.clearTimeout(timeout)
      active?.abort()
    }
  }, [company, owner, request, attention])
  return {
    page,
    pending,
    error,
    polling,
    refresh: () => {
      setPending(true)
      read({ page: 1 })
    },
    next: () => {
      if (page?.nextCursor && !error && !pending)
        read({ page: page.page + 1, cursor: page.nextCursor, revision: page.revision })
    },
  }
}

export const AttentionContext = createContext<ReturnType<typeof useWorkStatus> | null>(null)
