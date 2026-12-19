import { useEffect, useState } from 'react'
import { cloudPost, currentSession, type CloudSession } from '../../platform/application/cloud'

export type Tenant = {
  id: string
  name: string
  role: string
  version: number
  permissions: string[]
}
// No tenant or session is persisted. The last explicitly selected organization
// belongs to this signed-in page only. The server authorizes every operation.
const selection = new WeakMap<CloudSession, string>()
export function setTenant(id: string) {
  const account = currentSession()
  if (!account) return
  if (id) selection.set(account, id)
  else selection.delete(account)
  if (typeof window !== 'undefined') window.dispatchEvent(new window.Event('consors:tenant'))
}
export function getTenant() {
  const account = currentSession()
  return account ? (selection.get(account) ?? '') : ''
}
export async function enterprise<T>(
  module: 59 | 60 | 61,
  command: object,
  signal?: AbortSignal,
): Promise<T> {
  const account = currentSession()
  if (!account) throw Error('请先在云端同步中登录。')
  const result = await cloudPost<T>(
    { action: 'enterprise', module, session: account.session, command },
    signal,
  )
  if (signal?.aborted || currentSession() !== account) throw Error('会话已变化，请刷新后重新核对。')
  return result
}

export function useTenants() {
  const [state, update] = useState<{ tenants: Tenant[]; loading: boolean; error: string }>({
    tenants: [],
    loading: true,
    error: '',
  })
  const [tenant, choose] = useState(getTenant)
  const [revision, bump] = useState(0)
  const refresh = () => bump((n) => n + 1)
  const account = currentSession()
  useEffect(() => {
    const change = () => choose(getTenant())
    const reset = () => {
      choose('')
      refresh()
    }
    window.addEventListener('consors:tenant', change)
    window.addEventListener('consors:session', reset)
    return () => {
      window.removeEventListener('consors:tenant', change)
      window.removeEventListener('consors:session', reset)
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    if (!account) {
      choose('')
      update({ tenants: [], loading: false, error: '请先在云端同步中登录。' })
      return
    }
    update((prev) => ({ ...prev, loading: true, error: '' }))
    enterprise<{ tenants: Tenant[] }>(59, { op: 'list' }, controller.signal)
      .then(({ tenants }) => {
        if (controller.signal.aborted || currentSession() !== account) return
        const last = getTenant()
        // Do not switch to another organization silently when access was revoked.
        const next = tenants.some((t) => t.id === last)
          ? last
          : !last && tenants.length === 1
            ? tenants[0].id
            : ''
        if (next !== last) setTenant(next)
        choose(next)
        update({
          tenants,
          loading: false,
          error: last && !next ? '当前组织已不可用，请重新选择。' : '',
        })
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          choose('')
          update({
            tenants: [],
            loading: false,
            error: e instanceof Error ? e.message : '组织列表不可用。',
          })
        }
      })
    return () => controller.abort()
  }, [account, revision])
  return {
    ...state,
    tenant: account && state.tenants.some((x) => x.id === tenant) ? tenant : '',
    select: setTenant,
    refresh,
  }
}
