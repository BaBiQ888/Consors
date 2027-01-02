import type { Company } from '../../../../../shared/domain/office/model'
import { acceptedTaskSource, addNote, asText, materials, taskMaterialId, saveRevision, titleOf, toggleNote, type Content, type Draft } from '../../../../../shared/domain/projects/documents'
import { mimeType, writeOffice } from '../../../../../shared/domain/projects/documentsWrite'
import { remember } from '../../../../../shared/domain/knowledge/library'
import { readFile } from '../../../projects/application/documentsRead'
import { meetingTool } from '../companyOperations'
import { byName, type CompanyDraft } from '../companyTools'
import { action, change, type BusinessModule } from './contracts'
import { show } from './resourceSupport'
import { mediaActions, printText } from './projectMedia'
import { approval } from './orgSupport'
import { download, json, list, object, positive, text } from './projectSupport'

function file(c: Company, id: string) {
  const item = c.m18?.files.find(f => f.id === id)
  if (!item) throw Error('找不到本公司办公文件。')
  return item
}
function revision(c: Company, a: Record<string, string>) {
  const { versions } = file(c, a.id)
  return versions[positive(a.version, versions.length) - 1]
}
function string(value: unknown) {
  if (typeof value !== 'string') throw Error('工作表与幻灯片内容必须是字符串。')
  return value
}
function content(kind: string, body: string): Content {
  if (kind === 'docx') return { kind, text: body }
  if (kind === 'pptx') return { kind, slides: list(json(body)).map(s => {
    object(s, 'title body')
    return { title: string(s.title), body: string(s.body) }
  }) }
  if (kind === 'xlsx') return { kind, sheets: list(json(body)).map(s => {
    object(s, 'name rows')
    return { name: text(s.name), rows: list(s.rows).map(r => list(r).map(string)) }
  }) }
  throw Error('请指定 docx、xlsx 或 pptx。')
}
// Every save appends a version and earlier versions are retained, so it can be restored.
function save(draft: CompanyDraft, doc: Draft, id?: string, base = 0, parent = base) {
  const key = saveRevision(draft.company, doc, id, base, parent)
  return change(draft, '保存办公文件 · ' + doc.title + ' V' + (base + 1),
    [doc.source, asText(doc.content)].filter(Boolean), { id: key, version: base + 1, staged: true }, 'local')
}
export const documents: BusinessModule = {
  id: 18, name: '专业办公', related: [23,58],
  scope: '办公文件。专用窗口刚接收的 CSV 仅本人可见，存档必须由动态浏览器的 save 复制原文，不能在此新建或编写替代内容。写入公司桌面交付目录或从中读回请用桌面操作。只预览 PDF 或图片附件用 preview，无参数，不导入。旋转图片用 rotate，填顺时针度数 angle。打印现有文件的指定稿用 print，填 id、version。要求导入才用 import，无参数。把公司间合同的验收稿转成办公文档用公司间协作的 transfer。复制本地工作单材料用 copy，source 取自 list 的 materials 中的 id，已验收稿也可用 office_catalog 的 source，新标题用 title。按标题查文件编号用 list，唯一可选字段 title。history 按 id 查版本和批注编号。批注无需派工。指定稿件用 id 和 version。comment 需 note 和可选 owner，resolve 需 id、comment、state。replace 需 find 和 replacement。restore 还需当前版 base。指定稿件转本机知识库用 knowledge，另需 owner。把办公原稿交员工须用 assign，必填 id、version、owner、goal，由本机装载原稿。普通派工不带办公原稿。转会议用 meeting，需 title、names、topics。新建表格用 save，kind=xlsx，需 title 和 body（JSON 数组，每张表含 name、rows，单元格为字符串）。返回编号后提交即可。export 需 id、version、format',
  actions: {
    ...mediaActions,
    print: action('仅将指定办公稿的计算结果或正文送到系统打印对话框，可另存 PDF。', 'id version', ({ c, ports }, a) => {
      const doc = revision(c, a)
      const text = asText(doc.content, true)
      return { ...approval(['打印文字稿 · ' + doc.title + ' V' + a.version, text], async () => {
        if (!ports.current()) throw Error('授权已变化。')
        return printText(doc.title, text)
      }, 'local'), gesture: true }
    }),
    duplicate: action('另存所选稿件版本为独立副本，不复制批注。', 'id version title', ({ c, draft }, a) => {
      const doc = revision(c, a)
      return save(draft, { title: a.title, source: doc.title + ' V' + a.version, content: doc.content })
    }),
    assign: action('将指定版本的正文或工作表计算结果交给指定员工。', 'id version owner goal', ({ c, draft }, a) => {
      const doc = revision(c, a)
      const material = asText(doc.content, true)
      if (draft.assignment || a.goal.length > 1200 || !material.trim() ||
          material.length > 12000 || material.split(/\r\n?|\n/).length > 300) throw Error('请核对材料、目标及单次派工限制。')
      draft.assignment = { owner: byName(c, a.owner).id, goal: a.goal, material }
      return { observation: { staged: true }, preview: ['办公稿 · ' + doc.title + ' V' + a.version] }
    }),
    list: action('列出本公司办公文件与可复制的任务、项目材料。可选 title 按当前标题筛选办公文件，返回所有匹配的编号。', 'title?', ({ c }, a) => ({
      observation: { files: (c.m18?.files ?? []).filter(f => !a.title || f.versions.at(-1)!.title.includes(a.title))
        .map(f => ({ id: f.id, title: f.versions.at(-1)!.title,
        version: f.versions.length, kind: f.versions[0].content.kind, unresolved: f.notes.filter(n => !n.resolved).length })),
        materials: materials(c).map(({ id, source }) => ({ id, source })) },
    })),
    read: action('本人要求查看时，在对话中显示所选稿件的计算结果、正文与本版批注，不发给模型。', 'id version', ({ c }, a) => {
      const doc = revision(c, a)
      const notes = file(c, a.id).notes.filter(n => n.version === positive(a.version))
      return show('仅本人查看 · ' + doc.title + ' V' + a.version, [asText(doc.content, true),
        ...notes.map(n => [n.assignee, n.resolved ? '已处理' : '待处理', n.note].join(' · '))].join('\n'))
    }),
    history: action('查询版本与批注编号、处理人和状态，不传正文。', 'id', ({ c }, a) => {
      const f = file(c, a.id)
      return { observation: { versions: f.versions.map((v, i) => ({ version: i + 1, title: v.title, at: v.at, parent: v.parent })),
        notes: f.notes.map(({ id, version, assignee, resolved }) => ({ id, version, assignee, resolved })) } }
    }),
    import: action('将用户本次选定的 Office、Markdown、文本或表格附件读入公司，内容留在本机。', '', async ({ draft, ports, signal }) => {
      const item = ports.attachment
      if (!item || item.size > 12_000_000) throw Error('请选择不超过 12 MB 的办公附件。')
      const bytes = new Uint8Array(await item.arrayBuffer())
      signal.throwIfAborted()
      return save(draft, readFile(item.name, bytes))
    }),
    copy: action('把材料编号 source 对应任务或文章的当前正文复制为文档。', 'source title?', ({ c, draft }, a) => {
      // office_catalog also exposes a versioned handle for accepted work.
      // Recheck it against the current company before resolving a copy.
      const task = c.tasks.find(t => t.state === 'done' && acceptedTaskSource(t) === a.source)
      const source = task ? taskMaterialId(task) : a.source
      const m = materials(c).find(x => x.id === source)
      if (!m) throw Error('未找到所选任务或项目资料。')
      return save(draft, { title: a.title || titleOf(m.name), source: m.source.slice(0, 200), content: { kind: 'docx', text: m.text } })
    }),
    save: action('新建或按 id、version 整稿修订。kind=docx 时 body 为正文，xlsx 为 JSON 数组 [{name,rows:字符串二维数组}]，pptx 为 JSON 数组 [{title,body}]。',
      'kind title body id? version?', ({ c, draft }, a) => {
        if (!!a.id !== !!a.version) throw Error('修改已有文稿须同时指定文件编号和当前版本。')
        const source = a.id ? revision(c, a).source : ''
        const version = a.id ? positive(a.version) : 0
        return save(draft, { title: a.title, source, content: content(a.kind, a.body) }, a.id, version, version)
      }),
    replace: action('按版本在文档、表格或幻灯片全部精确替换指定文字，未指定 replacement 则删除命中文字。', 'id version find replacement?', ({ c, draft }, a) => {
      const doc = structuredClone(revision(c, a))
      const x = doc.content
      let count = 0
      const replace = (s: string) => {
        const parts = s.split(a.find)
        count += parts.length - 1
        if (count * (a.replacement?.length ?? 0) > 80000) throw Error('替换后超过文件容量。')
        return parts.join(a.replacement ?? '')
      }
      if (x.kind === 'docx') x.text = replace(x.text)
      else if (x.kind === 'xlsx') x.sheets.forEach(s => { s.rows = s.rows.map(row => row.map(replace)) })
      else x.slides.forEach(s => { s.title = replace(s.title); s.body = replace(s.body) })
      if (!count || a.find === a.replacement) throw Error('内容未变化。')
      return save(draft, doc, a.id, positive(a.version))
    }),
    restore: action('恢复历史版 version 为新稿，base 为当前版号。', 'id version base', ({ c, draft }, a) =>
      save(draft, revision(c, a), a.id, positive(a.base), positive(a.version))),
    comment: action('增加给指定员工或本人的版本批注。', 'id version note owner?', ({ c, draft }, a) => {
      const doc = revision(c, a)
      addNote(c, a.id, positive(a.version), a.owner ? byName(c, a.owner).id : '', a.note)
      return change(draft, '批注 · ' + doc.title + ' V' + a.version, [a.owner ?? '本人', a.note],
        { id: a.id, comment: file(c, a.id).notes[0].id }, 'local')
    }),
    resolve: action('按批注编号 comment 处理或重开，state 为 done 或 open。', 'id comment state', ({ c, draft }, a) => {
      const f = file(c, a.id)
      const item = f.notes.find(n => n.id === a.comment)
      if (!item || !['done', 'open'].includes(a.state) || item.resolved === (a.state === 'done'))
        throw Error('请核对批注编号和当前状态。')
      toggleNote(c, a.id, item.id)
      return change(draft, (item.resolved ? '重新打开' : '处理') + '批注 · ' + f.versions[item.version - 1].title,
        ['V' + item.version + ' · ' + item.assignee, item.note], undefined, 'local')
    }),
    meeting: action('提交当前版本和未解决批注到新会议，names 为逗号分隔的员工姓名，topics 每行一个议题。', 'id version title names topics', ({ c, draft }, a) => {
      const f = file(c, a.id)
      if (f.versions.length !== positive(a.version)) throw Error('请使用文件当前版。')
      const doc = revision(c, a)
      const material = [asText(doc.content, true), ...f.notes.filter(n => !n.resolved)
        .map(n => 'V' + n.version + ' · ' + n.assignee + ' · ' + n.note)].join('\n')
      if (material.length > 30000) throw Error('会议材料过长。')
      const plan = meetingTool(draft, { action: 'create', title: a.title, names: a.names.split(/[,，、]/).map(n => n.trim()),
        topics: a.topics.split('\n'), material })
      const staged = draft.changes.at(-1)!
      // Creating the meeting sends nothing out. Each paid speech is checked on its own.
      staged.effect = 'local'
      staged.preview = doc.title + ' V' + a.version + '\n' + material
      return plan
    }),
    knowledge: action('将所选文件版本的计算结果或正文添加到本机资料库，仅授权指定员工。', 'id version owner', ({ c, draft }, a) => {
      const doc = revision(c, a)
      const value = asText(doc.content, true)
      const id = remember(c, { name: doc.title + '.md', text: value, origin: '工作台',
        audience: { kind: 'employee', id: byName(c, a.owner).id } })
      return change(draft, '收录办公稿 · ' + doc.title + ' V' + a.version + ' · ' + a.owner, [value], { id }, 'local')
    }),
    export: action('下载指定版本，format 为 office 原格式或 markdown（含工作表计算结果）。', 'id version format', ({ c }, a) => {
      const doc = revision(c, a)
      if (a.format !== 'office' && a.format !== 'markdown') throw Error('请选择导出格式。')
      const md = a.format === 'markdown'
      const filename = doc.title + (md ? '.md' : '.' + doc.content.kind)
      return { observation: { staged: true, filename }, preview: ['下载 · ' + filename + ' V' + a.version, asText(doc.content, md)],
        effect: 'local',
        execute: async signal => {
          signal.throwIfAborted()
          return md ? download(filename, asText(doc.content, true)) : download(filename, writeOffice(doc), mimeType[doc.content.kind])
        } }
    }),
  },
}
