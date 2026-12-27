import { uid } from '../../../../../shared/domain/office/journal'
import { asText, saveRevision, titleOf } from '../../../../../shared/domain/projects/documents'
import { desktopRequest } from '../../../../infrastructure/transport/execution'
import { desktopFormats, importDesktopFile, maxDesktopFile, prepareDesktopFile, type DesktopFormat } from '../../../projects/application/desktopActions'
import { trace } from '../../../quality/application/trace'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { approval } from './orgSupport'
import { download, positive } from './projectSupport'

type Ticket = { nonce: string; name: string; digest: string; size: number; expires: number; format: DesktopFormat; folder: string }
type Entry = { name: string; size: number; modified: number }
function formatOf(s: string): DesktopFormat {
  if (s !== 'docx' && s !== 'xlsx' && s !== 'txt') throw Error('请选择 docx、xlsx 或 txt。')
  return s
}
async function source(ctx: BusinessContext, a: Record<string, string>) {
  if (!!a.id !== !!a.version || (a.body && a.id)) throw Error('只能指定正文、带版本的办公稿或本次附件。')
  if (a.id) {
    const f = ctx.c.m18?.files.find(x => x.id === a.id)
    if (!f) throw Error('找不到办公稿。')
    return asText(f.versions[positive(a.version, f.versions.length) - 1].content, true)
  }
  if (a.body) return a.body
  const item = ctx.ports.attachment
  if (!item || item.size > maxDesktopFile) throw Error('请提供不超过 1 MB 的文稿附件。')
  const bytes = new Uint8Array(await item.arrayBuffer())
  ctx.signal.throwIfAborted()
  return importDesktopFile(item.name, bytes).text
}
export function desktopTools(send = desktopRequest): BusinessModule {
  // A permit is scoped again by the service. Neither nonce nor path goes to the model.
  const recent = new WeakMap<object, { company: string; ticket: Ticket }>()
  function stageLaunch(ctx: BusinessContext, ticket: Ticket) {
    recent.set(ctx.ports.session ?? ctx.ports.storage, { company: ctx.c.id, ticket })
  }
  return { id: 58, name: '桌面操作',
    scope: '公司桌面交付目录。写入文件用 convert，name 不含扩展名，format 选 txt、docx、xlsx，mode=write，原文用 body。在访达定位或打开刚写入的文件用 launch，name 要含扩展名，定位传 mode=reveal，打开传 mode=open。list 仅向本人展示文件名与大小，不会定位文件。read 按带扩展名的 name 读回并另存办公文档',
    actions: {
    convert: action('转换为 docx、xlsx 或 txt。用正文 body、办公稿 id 和 version，或省略这些字段使用本次附件。mode 为 download 浏览器下载或 write 写入本公司交付目录。', 'name format mode body? id? version?', async (ctx, a) => {
      const { c, ports, signal } = ctx
      const format = formatOf(a.format)
      if (a.mode !== 'write' && a.mode !== 'download') throw Error('请明确交付方式。')
      const file = prepareDesktopFile({ name: a.name, text: await source(ctx, a) }, format)
      const preview = [file.name, file.rows ? file.rows.map(r => r.join('\t')).join('\n') : file.text]
      if (a.mode === 'download') return approval(['浏览器下载', ...preview], async () => {
        if (!ports.current()) throw Error('公司授权已变化。')
        return download(file.name, file.bytes, desktopFormats[format].mime)
      }, 'local')
      // A write outside the editable company store and a subsequent macOS
      // launch each consume a separate, one-use permission. Ask for each.
      const permit = await send<Ticket>(c.id, { action: 'preview', name: a.name, format, text: file.text }, signal)
      if (permit.name !== file.name || permit.format !== format || !permit.nonce || !permit.digest || !permit.size)
        throw Error('本机预览回执不符。')
      let used = false
      const revoke = () => {
        if (!used && permit.expires > Date.now())
          void send(c.id, { action: 'revoke', nonce: permit.nonce }, AbortSignal.timeout(5000)).catch(() => {})
      }
      if (signal.aborted) revoke()
      signal.throwIfAborted()
      signal.addEventListener('abort', revoke, { once: true })
      return approval(['写入本公司交付目录 · ' + permit.folder, ...preview, permit.size + ' 字节 · ' + permit.digest], async active => {
        if (!ports.current() || !(permit.expires > Date.now())) throw Error('本机写入授权已过期。')
        used = true
        signal.removeEventListener('abort', revoke)
        const start = Date.now()
        const ticket = await send<Ticket>(c.id, { action: 'commit', nonce: permit.nonce, approved: true }, active)
        active.throwIfAborted()
        if (!ports.current() || ticket.name !== permit.name || ticket.format !== permit.format ||
            ticket.digest !== permit.digest || ticket.folder !== permit.folder || ticket.size !== permit.size || !ticket.nonce)
          throw Error('写入回执未确认，请先核对交付目录。')
        stageLaunch(ctx, ticket)
        trace(c.id, { module: 58, step: '写入交付目录', run: uid(), start, end: Date.now(), status: 'done' })
        return '已写入本公司交付目录 · ' + ticket.name + '，打开或定位需另外核准。'
      })
    }),
    launch: action('仅允许最近写入的文件在票据到期前单独确认一次。name 为完整文件名，mode 为 open 打开或 reveal 在访达中定位。', 'name mode', ({ c, ports }, a) => {
      const session = ports.session ?? ports.storage
      const pending = recent.get(session)
      if (!pending || pending.company !== c.id || pending.ticket.name !== a.name ||
          (a.mode !== 'open' && a.mode !== 'reveal')) throw Error('请核对最近写入的公司、文件和操作。')
      const { ticket } = pending
      return approval([a.mode === 'open' ? '打开 · ' + desktopFormats[ticket.format].app : '在访达中定位', ticket.name, ticket.digest],
        async signal => {
          if (!ports.current() || recent.get(session) !== pending || !(ticket.expires > Date.now()))
            throw Error('打开授权已变化或过期。')
          recent.delete(session)
          const result = await send<{ opened: boolean }>(c.id, { action: 'launch', nonce: ticket.nonce, mode: a.mode, approved: true }, signal)
          if (result.opened !== true) throw Error('打开回执未确认。')
          return '已向 macOS 请求' + (a.mode === 'open' ? '打开' : '定位') + ' · ' + ticket.name
        })
    }),
    list: action('本人核准后在对话中列出本公司交付目录，目录内容不交给模型。', '', ({ c, ports }) =>
      approval(['读取本公司交付目录文件名、大小和修改时间。'], async signal => {
        if (!ports.current()) throw Error('授权已变化。')
        const { files } = await send<{ files: Entry[] }>(c.id, { action: 'list', approved: true }, signal)
        if (!ports.current() || !Array.isArray(files) || files.length > 100) throw Error('目录未确认。')
        return files.length ? files.map(f => [f.name, f.size + ' 字节', new Date(f.modified).toISOString()].join(' · ')).join('\n') : '交付目录为空。'
      }, 'read')),
    read: action('按完整文件名读取当前公司交付副本，保存为新的专业办公文档，不上传正文。', 'name', ({ c, ports }, a) => {
      if (/[/\\]/.test(a.name) || !/\.(docx|xlsx|txt)$/i.test(a.name)) throw Error('请选择指定交付文件名。')
      return approval(['将当前交付文件复制为新办公文档，仅提取正文 · ' + a.name], async signal => {
        if (!ports.current()) throw Error('授权已变化。')
        const { files } = await send<{ files: Entry[] }>(c.id, { action: 'list', approved: true }, signal)
        const found = files.find(x => x.name === a.name)
        if (!found || found.size > maxDesktopFile) throw Error('未找到相符的本公司交付文件。')
        if (!ports.current()) throw Error('公司已变化。')
        const data = await send<{ name: string; base64: string }>(c.id, {
          action: 'read', name: found.name, size: found.size, modified: found.modified, approved: true }, signal)
        signal.throwIfAborted()
        if (data.name !== found.name || data.base64.length > 1_400_000) throw Error('未确认文件内容。')
        const bytes = Uint8Array.from(atob(data.base64), x => x.charCodeAt(0))
        if (bytes.length !== found.size) throw Error('读取长度不符。')
        const copy = importDesktopFile(data.name, bytes)
        if (!ports.current() || !ports.write(live => {
          if (live.id !== c.id) throw Error('公司已切换。')
          saveRevision(live, { title: titleOf(copy.name), source: copy.name, content: { kind: 'docx', text: copy.text } })
        })) throw Error('副本保存未确认。')
        return '已复制正文至专业办公 · ' + titleOf(copy.name)
      }, 'local')
    }),
  } }
}
