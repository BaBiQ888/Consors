import { randomBytes } from 'node:crypto'
import { CloudError, check, MiB, integer, type Clock } from '../domain/cloud.ts'
import type { openSessions } from './sessions.ts'
import { inspect, type Snapshot, type SnapshotRepository } from '../domain/snapshot.ts'
const identifier = () => randomBytes(16).toString('hex')
const describe = ({ device, ...item }: Snapshot) => (device ? { ...item, device } : item)

export function openSnapshots(
  store: SnapshotRepository,
  clock: Clock,
  sessions: Pick<ReturnType<typeof openSessions>, 'authorize' | 'device'>,
) {
  function push(data: Record<string, unknown>, owner: string) {
    const { base, raw, retain, session } = data
    const isNew = data.id === undefined
    check(integer(base) && base >= 0 && (!isNew || base === 0))
    check(retain === undefined || typeof retain === 'boolean')
    const id = isNew ? identifier() : data.id
    check(typeof id === 'string' && typeof session === 'string')
    const { name, bytes } = inspect(raw)
    check(typeof raw === 'string')
    // The write lock covers both the per-owner quota check and compare-and-swap.
    return store.write(() => {
      check(sessions.authorize(session) === owner, 401, '会话已失效，请重新登录。')

      const old = isNew ? undefined : store.current(owner, id)
      if (!isNew) check(old, 404, '找不到该公司存档。')
      check((old?.version ?? 0) === base, 409, '云端已有新版本，请先拉取副本再核对。')

      const totals = store.totals(owner)
      check(!isNew || totals.count < 32, 413, '每个账号最多同步 32 家公司。')
      check(
        totals.bytes - (old?.bytes ?? 0) + bytes <= 64 * MiB,
        413,
        '账号存档总量不得超过 64 MiB。',
      )
      const version = base + 1
      const updated = clock()

      const device = sessions.device(session)
      check(
        store.save({
          owner,
          id,
          base,
          name,
          version,
          updated,
          bytes,
          raw,
          retain,
          device,
        }),
        409,
        '版本冲突，请先拉取新版本。',
      )
      return { item: describe({ id, name, version, updated, bytes, device }) }
    })
  }

  return function request(data: Record<string, unknown>, owner: string) {
    if (data.action === 'list') return { items: store.list(owner).map(describe) }
    const validId = typeof data.id === 'string' && /^[0-9a-f]{32}$/.test(data.id)
    if (data.action === 'push') {
      check(data.id === undefined || validId)
      return push(data, owner)
    }
    if (data.action === 'pull' || data.action === 'history' || data.action === 'revision')
      check(validId)
    if (typeof data.id !== 'string') throw new CloudError(400, '不支持的同步操作。')
    if (data.action === 'history') {
      const current = store.current(owner, data.id)
      check(current, 404, '找不到该公司存档。')
      const rows = store.history(owner, data.id)
      return { items: rows.map(describe), current: current.version }
    }
    if (data.action === 'revision') {
      check(integer(data.version) && data.version > 0)

      const row = store.revision(owner, data.id, data.version)
      check(row, 404, '找不到这份历史版本。请保留本地副本。')
      const { raw, ...item } = row
      return { item: describe(item), raw }
    }
    if (data.action === 'pull') {
      const row = store.pull(owner, data.id)
      check(row, 404, '找不到该公司存档。')
      const { raw, ...item } = row
      return { item: describe(item), raw }
    }
    throw new CloudError(400, '不支持的同步操作。')
  }
}
