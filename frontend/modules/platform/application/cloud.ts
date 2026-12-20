import { cloudRequest, CloudError } from '../../../infrastructure/transport/cloud'
import { backup, restore, type Company } from '../../../../shared/domain/office/model'

export type CloudSession = { session: string; username: string; expires: number }
export type CloudItem = {
  id: string
  name: string
  version: number
  updated: number
  bytes: number
  device?: string
}
// A local copy may be given a suffix to keep local names unique. That suffix
// must never become a remote rename unless the user actually edits the name.
export type CloudLink = Pick<CloudItem, 'id' | 'version'> & { alias?: string; sourceName?: string }
export type CloudPreview = {
  raw: string
  name: string
  bytes: number
  staff: number
  tasks: number
  projects: number
}

export { CloudError }
export { hasCloudService as cloudToken } from '../../../infrastructure/transport/http'

export async function cloudPost<T>(data: object, signal?: AbortSignal): Promise<T> {
  // Bind effects to the command sent, even if a form object is reused after switching account.
  const { action, op, session } = data as { action?: string; op?: string; session?: string }
  const affectsInbox = () =>
    (action === 'jobs' || action === 'collab') && account && account.session === session
  try {
    const result = await cloudRequest<T>(data, signal)
    if (affectsInbox() && op !== 'list' && op !== 'get') announce('consors:inbox')
    return result
  } catch (err) {
    if (err instanceof CloudError) {
      if (affectsInbox() && [403, 404, 409].includes(err.status)) announce('consors:inbox')
      if (err.status === 401 && account && account.session === session) setSession()
    }
    throw err
  }
}

// A session lives only in this page's JS context. Reopening the panel or switching
// company keeps it, but neither company saves nor browser storage carry a token.
function announce(event: string) {
  if (typeof window !== 'undefined') window.dispatchEvent(new window.Event(event))
}
let account: CloudSession | undefined
export function currentSession() {
  if (account && account.expires <= Date.now()) {
    account = undefined
    queueMicrotask(() => announce('consors:session'))
  }
  return account
}
export function setSession(value?: CloudSession) {
  if (value) {
    if (
      typeof value.session !== 'string' ||
      !value.session ||
      typeof value.username !== 'string' ||
      !value.username.trim() ||
      !Number.isSafeInteger(value.expires) ||
      value.expires <= Date.now()
    )
      throw Error('登录信息已过期或不完整，请重新登录。')
    account = { session: value.session, username: value.username, expires: value.expires }
  } else if (account) account = undefined
  else return undefined
  announce('consors:session')
  return account
}

const identifier = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v)
const positive = (v: number) => Number.isSafeInteger(v) && v > 0
export function checkItem(item: CloudItem): CloudItem {
  if (
    !item ||
    !identifier(item.id) ||
    !positive(item.version) ||
    !positive(item.updated) ||
    !positive(item.bytes) ||
    (item.device !== undefined &&
      (typeof item.device !== 'string' || !item.device.trim() || item.device.length > 24)) ||
    typeof item.name !== 'string' ||
    !item.name.trim() ||
    item.name.length > 24
  )
    throw Error('快照信息不完整，请刷新列表。')
  return item
}

// Version ancestry is device-local, independent of a company's portable backup.
// The remote id only works if it also appears in this account's server-side list.
const linkCache = new Map<string, CloudLink>()
const linkKey = (id: string) => 'consors:sync:v1:' + id
export function readLink(id: string): CloudLink | undefined {
  if (linkCache.has(id)) return linkCache.get(id)
  try {
    const data = JSON.parse(localStorage.getItem(linkKey(id)) || 'null')
    if (data && identifier(data.id) && positive(data.version)) {
      const link: CloudLink = { id: data.id, version: data.version }
      if (
        [data.alias, data.sourceName].every(
          (v) => typeof v === 'string' && v.trim() && v.length <= 24,
        )
      ) {
        link.alias = data.alias
        link.sourceName = data.sourceName
      }
      linkCache.set(id, link)
      return link
    }
  } catch {
    // Browser storage may be unavailable, especially for standalone HTML.
  }
}
export function saveLink(id: string, item: CloudItem, local?: Company, sourceName = item.name) {
  checkItem(item)
  const link: CloudLink = { id: item.id, version: item.version }
  if (local?.id === id && local.name !== sourceName) {
    link.alias = local.name
    link.sourceName = sourceName
  }
  linkCache.set(id, link)
  try {
    localStorage.setItem(linkKey(id), JSON.stringify(link))
    return true
  } catch {
    return false
  }
}

export function linkedSnapshot(c: Company, link?: CloudLink) {
  return prepareSnapshot(
    link?.alias === c.name && link.sourceName ? { ...c, name: link.sourceName } : c,
  )
}

export function pushCommand(session: string, raw: string, link?: CloudLink, target?: CloudItem) {
  if (!link) {
    if (target) throw Error('不能直接覆盖未关联的公司。')
    return { action: 'push', session, raw, base: 0 }
  }
  if (!target || target.id !== link.id) throw Error('当前账号未找到关联快照，请核对账号。')
  if (link.version !== target.version) throw new CloudError('云端版本已变更，请先拉取副本。', 409)
  // Never infer a new base from a list refresh. Only an actual pull/push
  // supplies the new version, otherwise stale clients could overwrite work.
  return { action: 'push', session, raw, id: link.id, base: link.version }
}

const forbidden = new Set([
  'password',
  'passwd',
  'passphrase',
  'token',
  'accesstoken',
  'refreshtoken',
  'session',
  'sessionid',
  'apikey',
  'secret',
  'clientsecret',
  'privatekey',
  'credential',
  'credentials',
  'authorization',
  'bearer',
  'cookie',
  'invite',
  'duty',
  'proto',
  'prototype',
  'constructor',
])

function checkFields(value: unknown, depth = 0) {
  if (!value || typeof value !== 'object') return
  if (depth > 64) throw Error('公司存档嵌套层数过多。')
  for (const [key, entry] of Object.entries(value)) {
    if (forbidden.has(key.toLowerCase().replace(/[-_]/g, '')))
      throw Error('快照包含受限的授权或凭证字段，已停止传输。')
    checkFields(entry, depth + 1)
  }
}

export function inspectSnapshot(raw: string, remote?: CloudItem): CloudPreview {
  if (typeof raw !== 'string') throw Error('无法读取快照。')
  const bytes = new TextEncoder().encode(raw).length
  if (bytes > 8 * 1024 * 1024) throw Error('单份快照最多 8 MiB，请先精简公司资料。')
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    throw Error('快照格式有误，请刷新列表。')
  }
  const company = payload?.company as Company
  if (
    !company ||
    typeof company !== 'object' ||
    Object.keys(payload).length !== 3 ||
    'employeeSessions' in company ||
    'pendingSpeeches' in company ||
    'm22' in company ||
    'm23' in company ||
    'm34' in company ||
    'm35' in company ||
    'm46' in company ||
    (company.m14 !== undefined &&
      (!Array.isArray(company.m14?.installed) ||
        company.m14.installed.some((g) => !Array.isArray(g?.owners) || g.owners.length > 0)))
  )
    throw Error('快照含账号、工具授权或跨公司协作记录等本机专属数据，已停止导入。')
  checkFields(payload)
  // Reuse all module validators and reject snapshots that cannot be restored.
  restore(raw, [])
  if (remote && (remote.name !== company.name || remote.bytes !== bytes))
    throw Error('快照和云端记录不一致，请刷新列表。')
  return {
    raw,
    name: company.name,
    bytes,
    staff: company.staff.length,
    tasks: company.tasks.length,
    projects: (company.projects?.length || 0) + (company.goalProjects?.length || 0) +
      (company.portfolio?.projects.length || 0),
  }
}

export function prepareSnapshot(c: Company): CloudPreview {
  // Never modify the live company's installed grants or its duty ledger.
  const copy = JSON.parse(backup(c))
  delete copy.company.duty
  delete copy.company.m22
  delete copy.company.m23
  for (const grant of copy.company.m14?.installed || []) grant.owners = []
  return inspectSnapshot(JSON.stringify(copy, null, 2))
}

export function exportSnapshot(c: Company) {
  const snap = prepareSnapshot(c)
  const url = URL.createObjectURL(new Blob([snap.raw], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'Consors-' + snap.name.replace(/[\\/:*?"<>|]/g, '-') + '-' + Date.now() + '.json'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
