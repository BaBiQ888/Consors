import { desktopClient } from '../../../infrastructure/transport/desktop'
import { firstSave, interrupt, restore, storeKey, uid, type Company, type Save } from '../../../../shared/domain/office/model'
import { inspectSnapshot, prepareSnapshot, type CloudPreview } from './cloud'

export type StorageState = 'ready' | 'readonly' | 'conflict' | 'damaged' | 'unavailable' | 'quota'
export const storageMessages = {
  ready: '本页可以保存。',
  readonly: '另一页正在编辑，当前页面只读。请先关闭编辑页，再重新载入。',
  conflict: '其他页面已更改或清除了存档。本页已停止写入，以免覆盖新内容。',
  damaged: '现有存档无法读取。已保留原始数据并停止写入，请先下载可用备份。',
  unavailable: '浏览器无法访问本地存储。当前内容仅在本页保留，请及时下载。',
  quota: '本地空间不足，最新修改尚未写入。请下载副本，清理旧备份后重试。',
}

export function readWorkspace(raw: string): Save {
  const state = JSON.parse(raw) as Save
  if (
    !Array.isArray(state?.companies) ||
    !state.companies.some((c) => c?.id === state.active) ||
    new Set(state.companies.map((c) => c.id)).size !== state.companies.length
  )
    throw Error('工作区格式无效')
  for (const company of state.companies) {
    if (!/^[a-zA-Z0-9]{1,64}$/.test(company?.id) || typeof company?.id !== 'string')
      throw Error('公司编号无效')
    // Run the same domain checks as import, but keep the original identity,
    // local grants and outstanding acknowledgements on the real workspace.
    restore(JSON.stringify({ format: 'consors-company', version: 1, company }), [])
    interrupt(company)
  }
  return state
}

// Use a single writer across tabs. The byte-for-byte comparison also detects a
// legacy editor, cleared site data and changes in browsers without Web Locks.
export class WorkspaceStore {
  readonly initial: Save
  private basis: string | null = null
  state: StorageState = 'ready'
  rejected?: Save

  constructor(
    private readonly area: () => Storage,
    editable = true,
  ) {
    try {
      this.basis = area().getItem(storeKey)
    } catch {
      this.state = 'unavailable'
    }
    try {
      this.initial = this.basis === null ? firstSave() : readWorkspace(this.basis)
    } catch {
      this.initial = firstSave()
      this.state = 'damaged'
    }
    if (!editable && this.state === 'ready') this.state = 'readonly'
  }

  release() {
    if (this.state !== 'damaged') this.state = 'readonly'
  }

  inspect(): StorageState {
    if (this.state !== 'ready' && this.state !== 'quota') return this.state
    try {
      desktopClient?.workspace.inspect()
      if (this.area().getItem(storeKey) !== this.basis) this.state = 'conflict'
    } catch {
      this.state = 'unavailable'
    }
    return this.state
  }

  persist(next: Save): StorageState {
    const serialized = JSON.stringify(next)
    this.inspect()
    if (this.state === 'ready' || this.state === 'quota') {
      try {
        if (serialized !== this.basis) {
          this.area().setItem(storeKey, serialized)
          if (this.area().getItem(storeKey) !== serialized) throw Error('未能回读存档。')
          desktopClient?.workspace.saved(serialized)
        }
        this.basis = serialized
        this.state = 'ready'
        this.inspect()
      } catch (e) {
        this.state = (e as Error)?.name === 'SecurityError' ? 'unavailable' : 'quota'
      }
    }
    if (this.state === 'ready') this.rejected = undefined
    else if (serialized !== this.basis && this.state !== 'damaged') this.rejected = next
    return this.state
  }
}

export function startWorkspace(render: (store: WorkspaceStore) => void) {
  const storage = () => window.localStorage
  const fallback = () => render(new WorkspaceStore(storage))
  let locks: LockManager
  try {
    locks = navigator.locks
  } catch {
    return fallback()
  }
  if (!locks) return fallback()
  // All synchronous saves and the server handoff happen inside the lease.
  // Back/forward cache can resurrect a document after its lease has ended.
  let started = false
  void locks
    .request(storeKey, { ifAvailable: true }, (lock) => {
      started = true
      const store = new WorkspaceStore(storage, !!lock)
      render(store)
      if (!lock) return
      return new Promise<void>((resolve) => {
        window.addEventListener(
          'pagehide',
          () => {
            store.release()
            resolve()
          },
          { once: true },
        )
      })
    })
    .catch(() => {
      // Some local-file origins expose navigator.locks but reject requests.
      if (!started) fallback()
    })
}

export const versionPrefix = 'consors:version:v1:'
const maxVersions = 12
type Version = { key: string; timestamp: number; preview?: CloudPreview }
export function versions(area: Storage): Version[] {
  const records: Version[] = []
  for (let i = 0; i < area.length; i++) {
    const key = area.key(i)
    if (!key?.startsWith(versionPrefix)) continue
    const stamp = Number(key.slice(versionPrefix.length).split(':')[0])
    const timestamp =
      Number.isSafeInteger(stamp) && stamp > 0 && stamp <= 8640000000000000 ? stamp : 0
    const raw = area.getItem(key)
    try {
      if (raw !== null) records.push({ key, timestamp, preview: inspectSnapshot(raw) })
    } catch {
      records.push({ key, timestamp })
    }
  }
  return records.sort((a, b) => b.timestamp - a.timestamp)
}

// Explicit snapshots only. Never retain deleted material in hidden rotating
// backups or mix device credentials with portable company records.
export function saveVersion(area: Storage, company: Company) {
  const snapshot = prepareSnapshot(company)
  if (versions(area).length >= maxVersions)
    throw Error('已保存 12 份本地版本。请下载并移除不再需要的版本。')
  const key = versionPrefix + Date.now() + ':' + uid()
  if (area.getItem(key) !== null) throw Error('编号冲突，请重试。')
  try {
    area.setItem(key, snapshot.raw)
  } catch {
    throw Error('本地版本未写入，请下载 JSON 副本或清理旧版本。')
  }
  return key
}

export function readVersion(area: Storage, key: string) {
  if (!key.startsWith(versionPrefix)) throw Error('版本编号无效。')
  const raw = area.getItem(key)
  if (!raw) throw Error('版本已移除，请重新打开版本列表。')
  return inspectSnapshot(raw)
}
