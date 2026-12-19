import example from '../../../../shared/plugins/m55-aftercare.json'
import {
  definePlugin,
  formatPlugin,
  parsePlugin,
  runPlugin,
  type Plugin,
  type Permission,
} from '../../../../shared/plugins/m55-sdk.mjs'
import { uid } from '../../../../shared/domain/office/journal'

export { maxInputLength, maxPackageBytes } from '../../../../shared/plugins/m55-sdk.mjs'
const bundled = definePlugin(example)
export const example55 = formatPlugin(bundled)
export function transform55(text: string): string {
  return runPlugin(bundled, text).text
}

type Entry = {
  plugin: Plugin
  status: 'enabled' | 'disabled' | 'revoked'
  owners: string[] | 'legacy'
  previous?: Plugin
}
type Review = '安装' | '升级' | '已安装' | '重新授权' | '回退'
export type Change55 = 'disable' | 'enable' | 'revoke' | 'remove'
export const status55 = { enabled: '已启用', disabled: '已停用', revoked: '已撤权' }
export const permissions55: Record<Permission, string> = {
  'selection.read': '读取本次同意的文本或工作单上获准的资料',
  'result.transfer': '可转交结果至工作流，或由获准员工在本单使用',
  'result.download': '允许手动下载结果文本',
}
export const key55 = (company: string) => 'consors:plugins:v1:' + company
const maxItems = 24
const maxStorage = 500000

function validOwners(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) &&
    ids.length <= 64 &&
    ids.length === new Set(ids).size &&
    [...ids].every((id) => typeof id === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(id))
  )
}

function restore(raw: string | null): Entry[] {
  if (raw === null) return []
  try {
    if (raw.length > maxStorage) throw Error()
    const record = JSON.parse(raw)
    const { revision, items } = record
    if (
      Object.keys(record).length !== 2 ||
      typeof revision !== 'string' ||
      !/^(?:2\.)?[a-z0-9]{1,64}$/.test(revision) ||
      !Array.isArray(items) ||
      items.length > maxItems
    )
      throw Error()
    const legacy = !revision.startsWith('2.')
    const ids = new Set<string>()
    return items.map((item) => {
      const plugin = definePlugin(item.plugin)
      if (
        ids.has(plugin.id) ||
        typeof item.status !== 'string' ||
        !Object.hasOwn(status55, item.status)
      )
        throw Error()
      const previous = Object.hasOwn(item, 'previous') ? definePlugin(item.previous) : undefined
      if (
        Object.keys(item).length !== (legacy ? 2 : previous ? 4 : 3) ||
        (previous &&
          (previous.id !== plugin.id || compareVersion(previous.version, plugin.version) >= 0))
      )
        throw Error()
      const eligible = item.status !== 'revoked' && plugin.permissions.includes('result.transfer')
      const owners = legacy ? (eligible ? 'legacy' : []) : item.owners
      if (
        !(owners === 'legacy' || validOwners(owners)) ||
        (!eligible && owners.length) ||
        (previous && owners === 'legacy')
      )
        throw Error()
      ids.add(plugin.id)
      return { plugin, status: item.status, owners, previous }
    })
  } catch {
    throw Error('插件记录损坏，已阻止加载。请检查本机备份。')
  }
}

function compareVersion(a: string, b: string) {
  const old = b.split('.').map(Number)
  for (const [i, n] of a.split('.').map(Number).entries()) {
    if (n !== old[i]) return n - old[i]
  }
  return 0
}

// Each snapshot owns its approvals. Re-read storage immediately before every use.
// Do not store input, output, execution permits or the user's installation draft.
export function open55(
  company: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
) {
  if (!company.trim()) throw Error('请选择公司。')
  const key = key55(company)
  const snapshot = storage.getItem(key)
  const entries = restore(snapshot)
  function fresh() {
    if (storage.getItem(key) !== snapshot) throw Error('插件状态已变更，请刷新并重新授权。')
  }
  function get(id: string) {
    fresh()
    const entry = entries.find((item) => item.plugin.id === id)
    if (!entry) throw Error('插件未安装。')
    return entry
  }
  function save(next: Entry[]) {
    if (next.length > maxItems) throw Error('每家公司最多安装 24 个插件。')
    // Older clients must reject this revision instead of granting the tool
    // to every employee when they encounter the new allow-list.
    const value = JSON.stringify({ revision: '2.' + uid(), items: next })
    if (value.length > maxStorage) throw Error('插件与回退记录过多，请先卸载不用的插件。')
    fresh()
    try {
      storage.setItem(key, value)
      if (typeof window !== 'undefined' && storage === window.localStorage)
        window.dispatchEvent(new Event('consors:plugin-change'))
    } catch {
      throw Error('插件状态未保存，请检查本机存储空间和浏览器权限。')
    }
  }
  function review(mode: Review, plugin: Plugin, old?: Entry) {
    return {
      mode,
      plugin: definePlugin(plugin),
      previous: old?.plugin.version,
      added: plugin.permissions.filter((p) => !old?.plugin.permissions.includes(p)),
      removed: old?.plugin.permissions.filter((p) => !plugin.permissions.includes(p)) ?? [],
      confirm(approved: boolean) {
        fresh()
        if (mode === '已安装') return plugin.id
        if (approved !== true) throw Error('请先同意本版权限。')
        const previous = mode === '升级' ? old?.plugin : mode === '重新授权' ? old?.previous : undefined
        save([
          ...entries.filter((item) => item !== old),
          { plugin, status: 'enabled', owners: [], previous },
        ])
        return plugin.id
      },
    }
  }
  function inspect(source: string) {
    fresh()
    const plugin = parsePlugin(source)
    const old = entries.find((item) => item.plugin.id === plugin.id)
    const diff = old ? compareVersion(plugin.version, old.plugin.version) : 1
    if (diff < 0) throw Error('不允许降级，请检查已安装版本。')
    if (old && !diff && formatPlugin(old.plugin) !== formatPlugin(plugin))
      throw Error('同版本内容不同，请提升版本后重新检查。')
    const mode = !old ? '安装' : diff ? '升级' : old.status === 'revoked' ? '重新授权' : '已安装'
    return review(mode, plugin, old)
  }
  function rollback(id: string) {
    const current = get(id)
    if (!current.previous) throw Error('没有可回退的版本。')
    return review('回退', current.previous, current)
  }
  function setOwners(id: string, owners: string[], roster: string[]) {
    const current = get(id)
    if (current.status !== 'enabled' || !current.plugin.permissions.includes('result.transfer'))
      throw Error('仅已启用且允许转交结果的插件可分配给员工。')
    if (!validOwners(roster) || !validOwners(owners) || owners.some((id) => !roster.includes(id)))
      throw Error('员工名单无效，请核对当前公司的在职员工。')
    save(entries.map((item) => (item === current ? { ...item, owners: [...owners] } : item)))
  }
  function change(id: string, action: Change55) {
    const current = get(id)
    if (action === 'remove') return save(entries.filter((item) => item !== current))
    const status =
      action === 'revoke'
        ? 'revoked'
        : action === 'disable' && current.status === 'enabled'
          ? 'disabled'
          : action === 'enable' && current.status === 'disabled'
            ? 'enabled'
            : undefined
    if (!status) throw Error('无法切换当前状态。撤销授权后需重新检查并授权。')
    const owners = status === 'revoked' ? [] : current.owners
    save(entries.map((item) => (item === current ? { ...item, status, owners } : item)))
  }
  function authorize(id: string, text: string, approved: boolean) {
    const { plugin, status } = get(id)
    if (status !== 'enabled') throw Error('插件已停用或撤权。')
    if (approved !== true) throw Error('请先授权本次运行。')
    let used = false
    return function execute() {
      if (used) throw Error('本次授权已使用，请重新授权。')
      used = true
      fresh()
      const output = runPlugin(plugin, text)
      return {
        ...output,
        release(permission: Exclude<Permission, 'selection.read'>) {
          fresh()
          if (
            !output.text ||
            !['result.transfer', 'result.download'].includes(permission) ||
            !plugin.permissions.includes(permission)
          )
            throw Error('结果为空或未授权该操作。')
          return output.text
        },
      }
    }
  }

  return {
    entries: entries.map(({ plugin, status, owners, previous }) => ({
      plugin: definePlugin(plugin),
      status,
      owners: owners === 'legacy' ? undefined : [...owners],
      previous: previous?.version,
    })),
    inspect,
    rollback,
    setOwners,
    change,
    authorize,
    exportPlugin: (id: string) => formatPlugin(get(id).plugin),
  }
}
export type Center55 = ReturnType<typeof open55>
