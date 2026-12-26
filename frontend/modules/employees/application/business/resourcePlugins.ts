import { pluginStoreKey, openPluginCenter, maxPackageBytes, pluginMarket } from '../../../tools/application/plugins'
import { action, change, type BusinessContext, type BusinessModule } from './contracts'
import { download } from './projectSupport'
import { live, material, page, sourceHint } from './resourceSupport'

// Installation, rollback and enablement only change the assistant's temporary
// shelf. The normal company commit handles storage conflicts and grant sync.
function shelf({ c, draft }: BusinessContext) {
  return openPluginCenter(c.id, { getItem: () => draft.shelf, setItem: (_, raw) => { draft.shelf = raw } })
}
type Review = ReturnType<ReturnType<typeof openPluginCenter>['inspect']>
function install(ctx: BusinessContext, review: Review) {
  const { plugin, mode } = review
  if (mode === '已安装') return { observation: { id: plugin.id, status: mode } }
  review.confirm(true)
  // Install, update and rollback change the plugin code employees can be granted.
  return change(ctx.draft, mode + '插件 · ' + plugin.name + ' v' + plugin.version,
    [plugin.id, '权限 · ' + plugin.permissions.join('、'), '新版本不继承员工授权。',
      ...(review.previous ? ['原版本 ' + review.previous] : []), JSON.stringify(plugin)],
    { staged: true, id: plugin.id, version: plugin.version }, 'authority')
}
const results = new WeakMap<object, { company: string; id: string; at: number; transfer: () => string }>()
export function takePluginResult(ctx: BusinessContext, id: string) {
  const row = results.get(ctx.ports.session ?? ctx.ports.storage)
  const now = Date.now()
  if (!row || row.company !== ctx.c.id || row.id !== id || now < row.at || now - row.at >= 600000)
    throw Error('本次对话没有该插件最近十分钟内的结果。')
  ctx.ports.lifetime?.throwIfAborted()
  return row.transfer()
}

export const plugins: BusinessModule = {
  id: 55, name: '插件中心',
  scope: 'market 查内置编号，installed 查安装记录。install 用内置 id 或清单附件 file=attachment。run 需已安装插件的 id 和原文 body 或附件 file=attachment，保留换行。export 用 id 导出声明',
  actions: {
    market: action('列内置声明式插件名、编号、版本、权限。','', () => ({
      observation: pluginMarket.map(({ plugin: p }) => ({ id: p.id, name: p.name, version: p.version, grants: p.permissions })),
    })),
    installed: action('查看安装状态、历史版本及隔离数量，员工授权使用 capability_set。','offset?', (ctx, a) => {
      const center = shelf(ctx)
      const result = page(center.entries.map(({ plugin: p, status, previous, blocked }) => ({
        id: p.id, name: p.name, version: p.version, previous, status, blocked: !!blocked,
        grants: p.permissions, dependencies: p.api === 2 ? p.dependencies : [],
      })), a.offset)
      return { observation: { ...result.observation, isolated: center.isolated } }
    }),
    install: action('使用内置市场编号 id，或提供插件 JSON 清单，安装、更新或重新授权。' + sourceHint,
      'id? body? file?', async (ctx, a) => {
        if (a.id && (a.body || a.file)) throw Error('请选择市场插件或单个声明式插件清单。')
        const source = a.id ? pluginMarket.find(row => row.plugin.id === a.id)?.source : await material(ctx, a, maxPackageBytes)
        if (!source) throw Error('没有该市场插件。')
        return install(ctx, shelf(ctx).inspect(source))
      }),
    rollback: action('回退上个可用版本，清空原员工授权。','id', (ctx, a) => install(ctx, shelf(ctx).rollback(a.id))),
    status: action('mode 为 disable 停用、enable 启用、revoke 撤权、remove 卸载。','id mode', (ctx, a) => {
      const mode = a.mode
      if (mode !== 'disable' && mode !== 'enable' && mode !== 'revoke' && mode !== 'remove') throw Error('不支持此插件操作。')
      const center = shelf(ctx)
      const row = center.entries.find(r => r.plugin.id === a.id)
      if (!row) throw Error('该插件未安装。')
      center.change(a.id, mode)
      // Disable and revoke only narrow; enable widens; remove uninstalls.
      return change(ctx.draft, ({ disable: '停用', enable: '启用', revoke: '撤权', remove: '卸载' })[mode] +
        '插件 · ' + row.plugin.name, [a.id, row.plugin.version, row.plugin.permissions.join('、')], undefined,
        ({ disable: 'local', enable: 'authority', revoke: 'local', remove: 'delete' } as const)[mode])
    }),
    clear: action('永久清除本公司插件目录隔离记录，保留正常安装项。','', ctx => {
      const center = shelf(ctx)
      if (!center.isolated) throw Error('没有隔离记录。')
      center.clearIsolated(true)
      return change(ctx.draft, '永久清除插件隔离记录 · ' + center.isolated + ' 条', [], undefined, 'delete')
    }),
    export: action('导出已安装插件的 JSON 声明清单。','id', (ctx, a) => {
      const source = shelf(ctx).exportPlugin(a.id)
      return { observation: { staged: true }, preview: ['下载插件清单 · ' + a.id], effect: 'local', execute: async signal => {
        live(ctx, signal)
        const now = openPluginCenter(ctx.c.id, ctx.ports.storage)
        if (now.exportPlugin(a.id) !== source) throw Error('插件版本已变化。')
        return download(a.id + '.json', source, 'application/json')
      } }
    }),
    run: action('核准读取本次文本并运行已启用插件，download=yes 可按许可导出结果。' + sourceHint, 'id body? file? download?', async (ctx, a) => {
      if (a.download && a.download !== 'yes') throw Error('下载时请指定 yes。')
      const text = await material(ctx, a)
      const row = shelf(ctx).entries.find(r => r.plugin.id === a.id)
      if (!row || row.status !== 'enabled' || row.blocked ||
        (a.download && !row.plugin.permissions.includes('result.download'))) throw Error('需先核对插件状态、依赖和下载权限。')
      return { observation: { staged: true }, preview: ['运行本机插件 · ' + row.plugin.name + ' v' + row.plugin.version,
        a.download ? '同时下载结果' : '仅本人查看结果', text], effect: 'local', execute: async signal => {
        live(ctx, signal)
        if (ctx.ports.storage.getItem(pluginStoreKey(ctx.c.id)) !== ctx.draft.shelf) throw Error('插件状态已变化，请重新核对。')
        const run = openPluginCenter(ctx.c.id, ctx.ports.storage).authorize(a.id, text, true)
        const key = ctx.ports.session ?? ctx.ports.storage
        results.delete(key)
        const result = run()
        if (row.plugin.permissions.includes('result.transfer') && result.text)
          results.set(key, { company:ctx.c.id, id:a.id, at:Date.now(), transfer: () => result.release('result.transfer') })
        return a.download ? download('consors-result.txt', result.release('result.download')) :
          '本机插件 · ' + row.plugin.name + '\n' + result.text
      } }
    }),
  },
}
