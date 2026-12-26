import { desktopClient } from '../../../infrastructure/transport/desktop'
import { compareLines } from '../../../../shared/domain/projects/diff'
import { versionsOf, type FileEdit } from '../../../../shared/domain/projects/fileVersions'
import { memo, useState } from 'react'
import { Check, Download, FileText } from 'lucide-react'
import type { Task } from '../../../../shared/domain/office/model'
import { fileName } from '../../../../shared/domain/platform/work'
import { Article } from '../../projects/views/Article'

const Preview = memo(Article)

export function DeliveryBody({ body, edit, inline }: {
  body: string
  edit?: (text: string) => void
  inline?: boolean
}) {
  const [raw, showRaw] = useState(!!edit)
  return (
    <div className="delivery-body">
      <button type="button" className="link" onClick={() => showRaw(!raw)}>
        {raw ? '预览正文' : edit ? '编辑原文' : '查看原文'}
      </button>
      {!raw ? <Preview body={body} /> : inline ? <pre>{body}</pre> : (
        <textarea
          value={body}
          aria-label="Markdown 正文"
          readOnly={!edit}
          maxLength={80000}
          onChange={(ev) => edit?.(ev.target.value)}
          spellCheck={false}
        />
      )}
    </div>
  )
}

export function download(t: Pick<Task, 'title' | 'work'>, body = t.work?.body) {
  if (!body) return
  if (desktopClient) {
    void desktopClient.saveMarkdown(fileName(t.title), body).catch(() => {})
    return
  }
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([body], { type: 'text/markdown;charset=utf-8' }))
  a.href = url
  a.download = fileName(t.title)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}
function Changes({ before, after }: { before: string; after: string }) {
  const [limit, more] = useState(60)
  const delta = compareLines(before, after).filter((row) => row.kind !== 'same')
  return (
    <div className="changes" aria-label="文件版本差异">
      {!delta.length && <p>两个版本正文一致。</p>}
      {delta.slice(0, limit).map((r, i) => (
        <div key={i} className={'delta ' + r.kind}>
          <span>{r.left}</span><span>{r.right}</span><b>{r.kind === 'add' ? '+' : '−'}</b><div>{r.value}</div>
        </div>
      ))}
      {delta.length > limit && <button type="button" className="link"
        onClick={() => more(limit + 60)}>更多改动（剩余 {delta.length - limit} 行）</button>}
    </div>
  )
}

export function Reader({ task, save, owner, project }: {
  task: Task
  save?: (body: string, edit: FileEdit) => void
  owner?: string
  project?: string
}) {
  // Keep the exact base while editing. A newer snapshot cannot move this draft to a new parent.
  const [rows] = useState(() => versionsOf(task))
  const [index, select] = useState(rows.length - 1)
  const [body, setBody] = useState(rows[index].body)
  const [note, comment] = useState('')
  const [compare, against] = useState(-1)
  const [editing, edit] = useState(task.state === 'review')
  const [confirm, ask] = useState<FileEdit['operation']>()
  const row = rows[index]
  const latest = index === rows.length - 1
  const dirty = body !== row.body || !!note
  const editable = latest && editing && !!save
  const submit = (operation: FileEdit['operation']) => save?.(body, {
    task: task.id, attempt: task.work!.attempt, base: row.body, head: rows.length,
    parent: index + 1, operation, note,
  })
  return (
    <div className="reader">
      <div className="line">
        <FileText size={18} />
        <strong>{fileName(task.title)}</strong>
        <small>{body.length} 字符</small>
      </div>
      <small>{project && project + ' · '}来源工作单 {task.work!.attempt} · {row.author === 'ceo' ? 'CEO' : owner || task.owner}
        {' · '}{new Date(row.at).toLocaleString('zh-CN')}{row.parent > 0 && (row.restored ? ' · 恢复自 V' : ' · 基于 V') + row.parent}
        {row.note && ' · ' + row.note}</small>
      <div className="pair">
        <select aria-label="交付文件版本" value={index} disabled={dirty} onChange={(e) => {
          const i = Number(e.target.value)
          select(i); setBody(rows[i].body); against(-1); ask(undefined); edit(task.state === 'review')
        }}>
          {rows.map((r, i) => <option key={i} value={i}>V{i + 1} · {r.approved ? '已批准' : i === rows.length - 1 ? '待验收' : '历史稿'}</option>)}
        </select>
        {rows.length > 1 && (
          <select aria-label="文件对比基准" value={compare} onChange={(e) => against(Number(e.target.value))}>
            <option value={-1}>对比版本</option>
            {rows.map((_, i) => i !== index && <option key={i} value={i}>与 V{i + 1} 对比</option>)}
          </select>
        )}
      </div>
      {compare >= 0 && <Changes key={compare} before={rows[compare].body} after={row.body} />}
      {save && !latest && <button className="secondary" onClick={() => ask('restore')}>恢复为新版本</button>}
      {save && latest && task.state === 'done' && !editing && (
        <div className="pair">
          <button className="secondary" onClick={() => { edit(true); ask(undefined) }}>编辑为新版</button>
          {!row.approved && <button className="primary" onClick={() => ask('approve')}>批准 V{index + 1}</button>}
        </div>
      )}
      {confirm && (
        <div role="alert">
          <p>{confirm === 'restore' ? '将所选版本另存为待审新稿，保留旧稿和审批记录。' : '批准后，文件中心将采用此版正文。'}</p>
          <div className="pair">
            <button className="secondary" onClick={() => ask(undefined)}>取消</button>
            <button className="primary" onClick={() => submit(confirm)}>{confirm === 'restore' ? '确认恢复' : '确认批准'}</button>
          </div>
        </div>
      )}
      {editable && <label>修改说明（可选）
        <input aria-label="文件修改说明" maxLength={240} value={note} onChange={(e) => comment(e.target.value)} />
      </label>}
      {dirty && <button className="link" onClick={() => { setBody(row.body); comment('') }}>放弃本次编辑</button>}
      <DeliveryBody key={String(editable)} body={body} edit={editable ? setBody : undefined} />
      <div className="pair">
        <button className="secondary" disabled={!body.trim()} onClick={() => download(task, body)}>
          <Download />
          {desktopClient ? '另存 Markdown…' : '下载 Markdown'}
        </button>
        {editable && (
          <button className="primary" disabled={!body.trim() || (body === row.body && (task.state === 'done' || !!note))} onClick={() => submit('save')}>
            <Check />
            保存修改
          </button>
        )}
      </div>
    </div>
  )
}
