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

type Entry = { plugin: Plugin; status: 'enabled' | 'disabled' | 'revoked' }
export type Change55 = 'disable' | 'enable' | 'revoke' | 'remove'
export const status55 = { enabled: '已启用', disabled: '已停用', revoked: '已撤权' }
export const permissions55: Record<Permission, string> = {
  'selection.read': '每次同意后读取本页选定文本',
  'result.transfer': '允许手动转交结果至 M56',
  'result.download': '允许手动下载结果文本',
}
export const key55 = (company: string) => 'consors:plugins:v1:' + company
const maxItems = 24

function restore(raw: string | null): Entry[] {
  if (raw === null) return []
  try {
    if (raw.length > 500000) throw Error()
    const { revision, items } = JSON.parse(raw)
    if (
      typeof revision !== 'string' ||
      !/^[a-z0-9]{1,64}$/.test(revision) ||
      !Array.isArray(items) ||
      items.length > maxItems
    )
      throw Error()
    const ids = new Set<string>()
    return items.map((item) => {
      const plugin = definePlugin(item.plugin)
      if (
        ids.has(plugin.id) ||
        typeof item.status !== 'string' ||
        !Object.hasOwn(status55, item.status)
      )
        throw Error()
      ids.add(plugin.id)
      return { plugin, status: item.status }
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
    fresh()
    if (next.length > maxItems) throw Error('每家公司最多安装 24 个插件。')
    try {
      storage.setItem(key, JSON.stringify({ revision: uid(), items: next }))
      if (typeof window !== 'undefined' && storage === window.localStorage)
        window.dispatchEvent(new Event('consors:plugin-change'))
    } catch {
      throw Error('插件状态未保存，请检查本机存储空间和浏览器权限。')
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
    return {
      mode,
      plugin: definePlugin(plugin),
      previous: old?.plugin.version,
      added: plugin.permissions.filter((p) => !old?.plugin.permissions.includes(p)),
      confirm(approved: boolean) {
        fresh()
        if (mode === '已安装') return plugin.id
        if (approved !== true) throw Error('请先同意本版权限。')
        save([...entries.filter((item) => item !== old), { plugin, status: 'enabled' }])
        return plugin.id
      },
    }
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
    save(entries.map((item) => (item === current ? { ...item, status } : item)))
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
    entries: entries.map(({ plugin, status }) => ({ plugin: definePlugin(plugin), status })),
    inspect,
    change,
    authorize,
    exportPlugin: (id: string) => formatPlugin(get(id).plugin),
  }
}
export type Center55 = ReturnType<typeof open55>
