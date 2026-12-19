import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileText,
  History,
  Presentation,
  Printer,
  RotateCw,
  Save,
  Sheet as SheetIcon,
  Upload,
  X,
} from 'lucide-react'
import type { ModuleProps, Seed } from '../../platform/application/workspace'
import { compareLines } from '../../../../shared/domain/projects/diff'
import {
  addNote,
  asText,
  blank,
  bounds,
  calculate,
  col,
  labels,
  materials,
  saveRevision,
  titleOf,
  toggleNote,
  type Content,
  type DeskFile,
  type Draft,
  type Sheet,
  type Slide,
} from '../../../../shared/domain/projects/documents'
import { delimited, readFile } from '../application/documentsRead'
import { downloadBlob, usePngDownload } from './usePngDownload'
import { mimeType, writeOffice } from '../../../../shared/domain/projects/documentsWrite'

const time = (at: number) => new Date(at).toLocaleString('zh-CN', { hour12: false })
const fileName = (name: string) => name.replace(/[\\/:*?"<>|]/g, '_').trim() || '办公文件'
function download(blob: Blob, name: string) {
  downloadBlob(blob, fileName(name))
}
function previewDoc(text: string) {
  return text
    .split('\n')
    .map((s, i) =>
      s.startsWith('# ') ? (
        <h2 key={i}>{s.slice(2)}</h2>
      ) : s.startsWith('## ') ? (
        <h3 key={i}>{s.slice(3)}</h3>
      ) : s.startsWith('### ') ? (
        <h4 key={i}>{s.slice(4)}</h4>
      ) : (
        <p key={i}>{s || '\u00a0'}</p>
      ),
    )
}
function Preview({ content }: { content: Content }) {
  if (content.kind === 'docx') return <div className="m18-paper">{previewDoc(content.text)}</div>
  if (content.kind === 'pptx')
    return (
      <>
        {content.slides.map((s, i) => (
          <div key={i} className="m18-slide">
            <small>CONSORS　/　{String(i + 1).padStart(2, '0')}</small>
            <h2>{s.title}</h2>
            <p>{s.body}</p>
          </div>
        ))}
      </>
    )
  return (
    <>
      {content.sheets.map((s, i) => (
        <div key={i} className="m18-grid">
          <h3>{s.name}</h3>
          <table>
            <tbody>
              {calculate(s.rows).map((row, y) => (
                <tr key={y}>
                  {row.map((v, x) => (
                    <td key={x}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  )
}

type Update = (content: Content) => void
function Sheets({
  sheets,
  update,
  notify,
}: {
  sheets: Sheet[]
  update: Update
  notify: ModuleProps['notify']
}) {
  const [n, choose] = useState(0),
    [focus, edit] = useState('')
  const sheet = sheets[n],
    rows = sheet.rows
  const replace = (value: Partial<Sheet>) =>
    update({ kind: 'xlsx', sheets: sheets.map((s, i) => (n === i ? { ...s, ...value } : s)) })
  const values = useMemo(() => calculate(rows), [rows])
  const patch = (y: number, x: number, data: string[][]) => {
    const height = Math.max(rows.length, y + data.length)
    const width = Math.max(rows[0].length, x + data[0].length)
    const total = sheets.reduce(
      (count, s, i) => count + (n === i ? 0 : s.rows.length * s.rows[0].length),
      0,
    )
    if (height > bounds.rows || width > bounds.cols || height * width + total > bounds.cells)
      return notify('每张表最多 200 行、26 列，工作簿合计 6000 个单元格。')
    replace({
      rows: Array.from({ length: height }, (_, r) =>
        Array.from({ length: width }, (_, c) => data[r - y]?.[c - x] ?? rows[r]?.[c] ?? ''),
      ),
    })
  }
  function addSheet() {
    let i = 1
    while (sheets.some((s) => s.name.toLowerCase() === 'sheet' + i)) i++
    update({ kind: 'xlsx', sheets: [...sheets, { name: 'Sheet' + i, rows: [['']] }] })
    choose(sheets.length)
  }
  return (
    <div className="ws-stack">
      <div className="ws-row">
        <select aria-label="工作表" value={n} onChange={(e) => choose(+e.target.value)}>
          {sheets.map((s, i) => (
            <option key={i} value={i}>
              {s.name}
            </option>
          ))}
        </select>
        <input
          aria-label="表名"
          value={sheet.name}
          maxLength={31}
          onChange={(e) => replace({ name: e.target.value })}
        />
        <button className="ws-btn" disabled={sheets.length >= bounds.sheets} onClick={addSheet}>
          ＋ 工作表
        </button>
        <button className="ws-btn" onClick={() => patch(rows.length, 0, [['']])}>
          ＋ 行
        </button>
        <button className="ws-btn" onClick={() => patch(0, rows[0].length, [['']])}>
          ＋ 列
        </button>
      </div>
      <div className="m18-grid">
        <table>
          <thead>
            <tr>
              <th></th>
              {rows[0].map((_, x) => (
                <th key={x}>{col(x)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, y) => (
              <tr key={y}>
                <th>{y + 1}</th>
                {row.map((raw, x) => {
                  const addr = col(x) + (y + 1)
                  return (
                    <td key={x}>
                      <input
                        aria-label={addr}
                        title={raw}
                        value={focus === addr ? raw : values[y][x]}
                        maxLength={4000}
                        onFocus={() => edit(addr)}
                        onBlur={() => edit('')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing)
                            e.currentTarget.blur()
                        }}
                        onPaste={(e) => {
                          const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
                          if (!/[\t\n]/.test(text)) return
                          e.preventDefault()
                          try {
                            patch(y, x, delimited(text, '\t'))
                          } catch (err) {
                            notify((err as Error).message)
                          }
                        }}
                        onChange={(e) => patch(y, x, [[e.target.value]])}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        可粘贴整块表格。输入 =SUM(B2:B4) 回车或移出后计算，另支持 AVERAGE、COUNT、MIN、MAX
        的单一区域。其他表达式按文本处理。
      </small>
    </div>
  )
}
function Slides({ slides, update }: { slides: Slide[]; update: Update }) {
  const [n, choose] = useState(0)
  const slide = slides[n]
  const replace = (s: Slide) =>
    update({ kind: 'pptx', slides: slides.map((v, i) => (n === i ? s : v)) })
  const move = (to: number) => {
    const next = slides.slice()
    next.splice(n, 1)
    next.splice(to, 0, slide)
    update({ kind: 'pptx', slides: next })
    choose(to)
  }
  return (
    <div className="ws-stack">
      <div className="ws-row">
        <select aria-label="选择幻灯片" value={n} onChange={(e) => choose(+e.target.value)}>
          {slides.map((s, i) => (
            <option key={i} value={i}>
              {i + 1} / {slides.length}　{s.title || '无标题'}
            </option>
          ))}
        </select>
        <button className="ws-btn" aria-label="页序前移" disabled={!n} onClick={() => move(n - 1)}>
          <ArrowUp />
        </button>
        <button
          className="ws-btn"
          aria-label="页序后移"
          disabled={n === slides.length - 1}
          onClick={() => move(n + 1)}
        >
          <ArrowDown />
        </button>
        <button
          className="ws-btn"
          disabled={slides.length >= bounds.slides}
          onClick={() => {
            const next = slides.slice()
            next.splice(n + 1, 0, { title: '', body: '' })
            choose(n + 1)
            update({ kind: 'pptx', slides: next })
          }}
        >
          ＋ 新建页
        </button>
        <button
          className="ws-btn"
          disabled={slides.length <= 1}
          onClick={() => {
            if (!confirm('移除当前幻灯片？已保存的版本仍会保留。')) return
            choose(Math.max(0, n - 1))
            update({ kind: 'pptx', slides: slides.filter((_, i) => i !== n) })
          }}
        >
          移除此页
        </button>
      </div>
      <div className="m18-slide">
        <small>CONSORS　/　{String(n + 1).padStart(2, '0')}</small>
        <input
          aria-label="幻灯片标题"
          placeholder="输入本页标题"
          maxLength={300}
          value={slide.title}
          onChange={(e) => replace({ ...slide, title: e.target.value })}
        />
        <textarea
          aria-label="幻灯片正文"
          placeholder="输入本页内容，按回车换行"
          maxLength={12000}
          value={slide.body}
          onChange={(e) => replace({ ...slide, body: e.target.value })}
        />
      </div>
      <small>每页导出两个可编辑文本框。长文建议拆分成多页，避免在演示时溢出。</small>
    </div>
  )
}

function Revisions({
  file,
  restore,
  c,
  mutate,
}: Pick<ModuleProps, 'c' | 'mutate'> & {
  file: DeskFile
  restore: (index: number) => void
}) {
  const [index, select] = useState(file.versions.length - 1),
    [note, write] = useState(''),
    [person, assign] = useState('')
  const current = file.versions[index],
    latest = file.versions.at(-1)!
  const changes = useMemo(() => {
    if (current === latest) return []
    return compareLines(
      current.title + '\n' + asText(current.content),
      latest.title + '\n' + asText(latest.content),
    ).filter((line) => line.kind !== 'same')
  }, [current, latest])
  const notes = file.notes.filter((x) => x.version === index + 1)
  return (
    <details className="ws-card m18-history">
      <summary>
        <History size={16} /> 版本与批注 · {file.versions.length} 版 ·{' '}
        {file.notes.filter((x) => !x.resolved).length} 条待处理
      </summary>
      <div className="ws-stack">
        <div className="ws-row">
          <select aria-label="查看版本" value={index} onChange={(e) => select(+e.target.value)}>
            {file.versions
              .map((v, i) => (
                <option key={i} value={i}>
                  V{i + 1} · {v.title} · {time(v.at)}
                  {v.parent ? '（源自 V' + v.parent + '）' : ''}
                </option>
              ))
              .reverse()}
          </select>
          <button className="ws-btn" disabled={current === latest} onClick={() => restore(index)}>
            恢复为新版
          </button>
        </div>
        {current !== latest && (
          <div className="m18-diff">
            <small>
              V{index + 1} 对比最新版，{changes.length} 行变化
              {changes.length > 100 && '，展示前 100 行'}
            </small>
            {changes.slice(0, 100).map((line, i) => (
              <pre key={i} className={line.kind === 'add' ? 'm18-plus' : 'm18-minus'}>
                {line.kind === 'add' ? '＋ ' : '− '}
                {line.value}
              </pre>
            ))}
          </div>
        )}
        <details>
          <summary>查看 V{index + 1} 已存内容</summary>
          <pre className="m18-diff">{asText(current.content)}</pre>
        </details>
        <div className="ws-row">
          <select aria-label="批注交给谁" value={person} onChange={(e) => assign(e.target.value)}>
            <option value="">CEO 备忘</option>
            {c.staff.map((s) => (
              <option key={s.id} value={s.id}>
                给{s.name} · {s.role}
              </option>
            ))}
          </select>
          <input
            aria-label="批注"
            maxLength={500}
            value={note}
            placeholder={'对 V' + (index + 1) + ' 的修改意见'}
            onChange={(e) => write(e.target.value)}
          />
          <button
            className="ws-btn"
            disabled={!note.trim()}
            onClick={() => {
              if (mutate((t) => addNote(t, file.id, index + 1, person, note), '已记录意见'))
                write('')
            }}
          >
            添加批注
          </button>
        </div>
        <small>批注只在公司存档留痕。需要实际讨论时，可在下方将正文与待处理意见带入会议。</small>
        {notes.map((x) => (
          <div className="ws-row m18-note" key={x.id}>
            <p>
              <strong>{x.assignee}　</strong>
              {x.note} <small>{time(x.at)}</small>
            </p>
            <button className="ws-btn" onClick={() => mutate((t) => toggleNote(t, file.id, x.id))}>
              {x.resolved ? '重新打开' : '标为已解决'}
            </button>
          </div>
        ))}
      </div>
    </details>
  )
}

type Attachment = { url: string; name: string; pdf: boolean }
function Media({
  file,
  close,
  notify,
  annotate,
}: {
  file: Attachment
  close: () => void
  notify: ModuleProps['notify']
  annotate: () => void
}) {
  const [angle, rotate] = useState(0),
    img = useRef<HTMLImageElement>(null)
  const output = usePngDownload(file.url + ':' + angle)
  function png() {
    const image = img.current
    if (!image?.naturalWidth) return notify('未能解码图片。')
    if (image.naturalWidth * image.naturalHeight > 25000000)
      return notify('超过 2500 万像素的图片仅支持预览。')
    const canvas = document.createElement('canvas')
    const swap = angle % 180
    canvas.width = swap ? image.naturalHeight : image.naturalWidth
    canvas.height = swap ? image.naturalWidth : image.naturalHeight
    try {
      const ctx = canvas.getContext('2d')
      if (!ctx) return notify('无法创建画布。')
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((angle * Math.PI) / 180)
      ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
      output.save(canvas, fileName(file.name.replace(/\.[^.]+$/, '') + '-旋转.png'))
    } catch {
      notify('未能绘制图片，请重新打开附件后重试。')
    } finally {
      // toBlob snapshots the bitmap before returning. Drop the temporary
      // drawing buffer immediately, including on failed or cancelled exports.
      canvas.width = canvas.height = 0
    }
  }
  return (
    <section className="ws-card ws-stack">
      <div className="ws-row">
        <strong>{file.name}</strong>
        {file.pdf ? (
          <a href={file.url} target="_blank" rel="noopener noreferrer" className="ws-btn">
            打开 PDF 预览与打印
          </a>
        ) : (
          <>
            <button className="ws-btn" onClick={() => rotate((angle + 90) % 360)}>
              <RotateCw />
              旋转
            </button>
            <button className="ws-btn" onClick={png} disabled={output.busy} aria-busy={output.busy}>
              下载 PNG
            </button>
          </>
        )}
        <button className="ws-btn" onClick={annotate}>
          新建审阅笔记
        </button>
        <button aria-label="关闭附件" className="ws-btn" onClick={close}>
          <X />
        </button>
      </div>
      {output.error && <p role="alert" className="error">{output.error}</p>}
      {!file.pdf && (
        <div className="m18-image">
          <img
            style={{ transform: 'rotate(' + angle + 'deg)' }}
            ref={img}
            src={file.url}
            alt={file.name}
            onError={() => notify('图片无法解码，请确认文件格式。')}
          />
        </div>
      )}
      <small>附件只在本页打开，原件不会写入存档。笔记可单独保存。</small>
    </section>
  )
}

const copy = ({ title, source, content }: Draft): Draft => ({ title, source, content })
const fromText = ({ name, text }: Seed, source = name): Draft => ({
  title: titleOf(name),
  source: source.slice(0, 200),
  content: { kind: 'docx', text },
})
function example(kind: Content['kind']): Draft {
  const content: Content =
    kind === 'xlsx'
      ? {
          kind,
          sheets: [
            {
              name: '制作预算',
              rows: [
                ['工作项', '估算（元）', '实付（元）', '负责人'],
                ['采访整理', '180', '160', '编辑'],
                ['文章校对', '120', '100', '内容主管'],
                ['封面设计', '200', '180', '设计师'],
                ['合计', '=SUM(B2:B4)', '=SUM(C2:C4)', ''],
              ],
            },
          ],
        }
      : kind === 'pptx'
        ? {
            kind,
            slides: [
              {
                title: '首发文章的两个选题',
                body: '方案一　跟随编辑，把三页采访记录整理成一份有出处的简报。\n方案二　从产品功能开始，逐个介绍工具。',
              },
              {
                title: '发布前还要确认什么？',
                body: '内容主管核对采访原句和引用许可。\n设计师按最终标题排版封面。\nCEO 审阅定稿后单独决定是否发布。',
              },
            ],
          }
        : {
            kind,
            text: '# 首发稿审阅意见\n\n编辑整理采访时，最费时间的是找回上下文。建议从一次查找原句的过程讲起。\n\n## 交付前检查\n\n1. 为每条引语标明出处。\n2. 删除未经授权的客户名称。\n3. 保持封面和正文标题一致。',
          }
  return { title: '首发项目 · ' + labels[kind], source: '演示资料，人物和金额均为示例', content }
}
type Editor = { draft: Draft; id: string; base: number; dirty: boolean }
const openDraft = (draft: Draft, id = '', base = 0, dirty = false): Editor => ({
  draft: copy(draft),
  id,
  base,
  dirty,
})
// Keep uncommitted edits in this page only while moving between modules.
const working = new Map<string, Editor>()
export default function M18({ c, seed, notify, mutate, share }: ModuleProps) {
  const files = c.m18?.files || []
  const sources = materials(c)
  const saved = (file: DeskFile) => openDraft(file.versions.at(-1)!, file.id, file.versions.length)
  const [waiting, pending] = useState(() => (working.has(c.id) ? seed : undefined))
  const [editor, set] = useState<Editor>(
    () =>
      working.get(c.id) ||
      (seed
        ? openDraft(fromText(seed), '', 0, true)
        : files.length
          ? saved(files[0])
          : openDraft(blank('docx'))),
  )
  const [preview, toggle] = useState(false),
    [printing, print] = useState(false),
    [key, refresh] = useState(0)
  const [attachment, media] = useState<Attachment>(),
    input = useRef<HTMLInputElement>(null)
  const { draft, id, base, dirty } = editor,
    { content } = draft
  const file = files.find((f) => f.id === id)
  const text = asText(content)
  const canReplace = () => !dirty || confirm('当前更改尚未保存。放弃此草稿并切换文件？')
  useEffect(() => {
    if (dirty) working.set(c.id, editor)
    else working.delete(c.id)
  }, [c.id, editor, dirty])
  useEffect(
    () => () => {
      if (attachment) URL.revokeObjectURL(attachment.url)
    },
    [attachment],
  )
  function replace(next: Editor) {
    set(next)
    toggle(false)
    refresh((v) => v + 1)
  }
  function change(part: Partial<Draft>) {
    set((s) => ({ ...s, dirty: true, draft: { ...s.draft, ...part } }))
  }
  const update = (content: Content) => change({ content })
  function save(asNew = false, index?: number) {
    const target = index == null ? draft : copy(file!.versions[index])
    let newId = ''
    if (
      mutate(
        (team) => {
          newId = saveRevision(
            team,
            target,
            asNew ? '' : id,
            asNew ? 0 : base,
            asNew ? 0 : index == null ? base : index + 1,
          )
        },
        index == null ? '文件已保存到当前公司' : '已恢复并保留其余版本',
      )
    ) {
      replace(openDraft({ ...target, title: target.title.trim() }, newId, asNew ? 1 : base + 1))
    }
  }
  async function openLocal(item: File) {
    try {
      if (item.size > 12000000) throw Error('请选择不超过 12 MB 的文件。')
      const ext = item.name.split('.').at(-1)?.toLowerCase() || ''
      const bytes = new Uint8Array(await item.arrayBuffer())
      if (/^(pdf|png|jpe?g|webp)$/.test(ext)) {
        const pdf = ext === 'pdf'
        if (pdf && new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')
          throw Error('PDF 文件头无效。')
        const type = pdf ? 'application/pdf' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext)
        media({ pdf, name: item.name, url: URL.createObjectURL(new Blob([bytes], { type })) })
      } else {
        const doc = readFile(item.name, bytes)
        if (canReplace()) {
          replace(openDraft(doc, '', 0, true))
          notify('已提取可编辑内容，原文件不变。')
        }
      }
    } catch (err) {
      notify('未能打开。' + (err as Error).message)
    }
  }
  function exportFile() {
    try {
      const data = writeOffice(draft)
      download(
        new Blob([data.slice().buffer], { type: mimeType[content.kind] }),
        draft.title + '.' + content.kind,
      )
    } catch (err) {
      notify((err as Error).message)
    }
  }
  function printDoc() {
    flushSync(() => print(true))
    window.addEventListener('afterprint', () => print(false), { once: true })
    window.print()
  }
  function send(target: number) {
    const notes = file?.notes
      .filter((n) => !n.resolved)
      .map((n) => 'V' + n.version + ' · ' + n.assignee + '　' + n.note)
      .join('\n')
    const material =
      asText(content, true) + (target === 16 && notes ? '\n\n## 待处理批注\n' + notes : '')
    if (material.length > 30000)
      return notify('接收模块最多支持 30,000 字符，请另存精简版后再转交。')
    share(target, draft.title.slice(0, 85) + '.md', material)
  }
  return (
    <section className="m18 ws-stack" data-unsaved={dirty ? 'true' : undefined}>
      {waiting && (
        <div className="ws-row">
          <span>当前有未保存的草稿。另有「{waiting.name}」等待读取。</span>
          <button
            className="ws-btn"
            onClick={() => {
              if (canReplace()) {
                replace(openDraft(fromText(waiting), '', 0, true))
                pending(undefined)
              }
            }}
          >
            读取新材料
          </button>
        </div>
      )}
      <div className="m18-tools">
        {(
          [
            ['docx', FileText],
            ['xlsx', SheetIcon],
            ['pptx', Presentation],
          ] as const
        ).map(([kind, Icon]) => (
          <button
            key={kind}
            aria-label={'新建' + labels[kind]}
            className={'m18-tool m18-' + kind}
            onClick={() => canReplace() && replace(openDraft(blank(kind)))}
          >
            <Icon />
            <span>
              新建{labels[kind]}
              <small>{kind.toUpperCase()}</small>
            </span>
          </button>
        ))}
        <button
          className="m18-tool"
          aria-label="打开本机文件"
          onClick={() => input.current?.click()}
        >
          <Upload />
          <span>
            打开本机文件<small>Office · PDF · 图片</small>
          </span>
        </button>
        <input
          hidden
          ref={input}
          type="file"
          aria-label="导入办公文件"
          accept=".md,.txt,.csv,.tsv,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.webp,.pdf"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void openLocal(f)
            e.target.value = ''
          }}
        />
      </div>
      <div className="ws-row">
        <select
          aria-label="打开公司办公文件"
          value={id}
          disabled={!files.length}
          onChange={(e) => {
            const found = files.find((f) => f.id === e.target.value)
            if (found && canReplace()) replace(saved(found))
          }}
        >
          <option value="" disabled>
            办公文件（{files.length}）
          </option>
          {files.map((f) => (
            <option key={f.id} value={f.id}>
              {f.versions.at(-1)!.title} · V{f.versions.length}
            </option>
          ))}
        </select>
        <select
          value=""
          aria-label="复制公司交付"
          disabled={!sources.length}
          onChange={(e) => {
            const item = sources.find((y) => y.id === e.target.value)
            if (item && canReplace()) replace(openDraft(fromText(item, item.source), '', 0, true))
          }}
        >
          <option value="" disabled>
            从任务或项目复制（{sources.length}）
          </option>
          {sources.map((y) => (
            <option key={y.id} value={y.id}>
              {y.source}
            </option>
          ))}
        </select>
      </div>
      {attachment && (
        <Media
          key={attachment.url}
          file={attachment}
          notify={notify}
          close={() => media(undefined)}
          annotate={() =>
            canReplace() &&
            replace(
              openDraft(
                fromText({
                  name: attachment.name,
                  text: '# 审阅笔记\n\n文件　' + attachment.name + '\n\n',
                }),
                '',
                0,
                true,
              ),
            )
          }
        />
      )}
      <section className="ws-card ws-stack">
        <div className="ws-row m18-top">
          <input
            value={draft.title}
            aria-label="文件名"
            maxLength={90}
            onChange={(e) => change({ title: e.target.value })}
          />
          <small>
            {content.kind.toUpperCase()} · {base ? 'V' + base : '新文件'}
            {dirty && ' · 未保存'}
          </small>
          <button className="ws-btn" aria-pressed={preview} onClick={() => toggle(!preview)}>
            {preview ? '继续编辑' : '预览'}
          </button>
          <button
            className="ws-primary"
            disabled={!draft.title.trim() || (!dirty && !!file)}
            onClick={() => save()}
          >
            <Save />
            保存版本
          </button>
        </div>
        {draft.source && <small>来源　{draft.source}</small>}
        {!dirty && !file && (
          <div className="ws-row">
            <button
              className="ws-btn"
              onClick={() => replace(openDraft(example(content.kind), '', 0, true))}
            >
              载入示例
            </button>
            <small>从一份首发项目的{labels[content.kind]}开始，或直接编辑空白文件。</small>
          </div>
        )}
        {preview ? (
          <div className="m18-view">
            <Preview content={content} />
          </div>
        ) : content.kind === 'docx' ? (
          <textarea
            className="m18-text"
            aria-label="文档正文"
            maxLength={bounds.text}
            value={content.text}
            placeholder="在这里写正文，或从上方复制任务交付。以 # 加空格标记标题。"
            onChange={(e) => update({ kind: 'docx', text: e.target.value })}
          />
        ) : content.kind === 'xlsx' ? (
          <Sheets key={key} sheets={content.sheets} update={update} notify={notify} />
        ) : (
          <Slides key={key} slides={content.slides} update={update} />
        )}
        <div className="ws-row">
          <button className="ws-btn" onClick={exportFile}>
            <Download />
            下载 {content.kind.toUpperCase()}
          </button>
          <button className="ws-btn" onClick={printDoc}>
            <Printer />
            打印 / 存为 PDF
          </button>
          <button
            className="ws-btn"
            onClick={() =>
              download(new Blob([text], { type: 'text/plain;charset=utf-8' }), draft.title + '.md')
            }
          >
            下载文本
          </button>
          {file && (
            <button className="ws-btn" onClick={() => save(true)}>
              另存副本
            </button>
          )}
          <small>{text.length.toLocaleString()} 字符</small>
        </div>
      </section>
      {file && (
        <Revisions
          key={file.id + ':' + base}
          file={file}
          c={c}
          mutate={mutate}
          restore={(i) => {
            if (canReplace()) save(false, i)
          }}
        />
      )}
      <div className="ws-row">
        <strong>使用当前内容</strong>
        <button className="ws-btn" disabled={!text.trim()} onClick={() => send(13)}>
          交给团队
        </button>
        <button className="ws-btn" disabled={!text.trim()} onClick={() => send(15)}>
          存入知识库草稿
        </button>
        <button className="ws-btn" disabled={!text.trim()} onClick={() => send(16)}>
          带入会议与待处理批注
        </button>
      </div>
      <details className="ws-muted">
        <summary>文件兼容范围与存储说明</summary>
        <p>
          打开不超过 12 MB 的 DOCX、XLSX、PPTX、UTF-8 文本、CSV、TSV、PDF、PNG、JPEG 或 WebP。Office
          文件提取文字、单元格或幻灯片文字后重新排版。原格式、图表、嵌入对象和宏不导入，日期可能显示为序列号，其他公式优先读取缓存值。请保留原件。
        </p>
        <p>
          工作簿上限 12 张表、每张 200 行和 26 列、合计 6000 个单元格。演示文稿最多 60
          页。文件文本上限 8
          万字。未保存编辑仅暂存于当前页面，刷新前请保存版本。导出办公文件只包含当前内容，存档包含已保存版本和批注。
        </p>
      </details>
      {printing &&
        createPortal(
          <div className="m18-print">
            <Preview content={content} />
          </div>,
          document.body,
        )}
    </section>
  )
}
