import { useState } from 'react'
import { Check, Download, FileText } from 'lucide-react'
import type { Task } from '../../../../shared/domain/office/model'
import { fileName } from '../../../../shared/domain/platform/work'

export function download(t: Pick<Task, 'title' | 'work'>, body = t.work?.body) {
  if (!body) return
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([body], { type: 'text/markdown;charset=utf-8' }))
  a.href = url
  a.download = fileName(t.title)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}
export function Reader({ task, save }: { task: Task; save?: (body: string) => void }) {
  const [body, setBody] = useState(task.work!.body!)
  const editable = task.state === 'review' && !!save
  return (
    <div className="reader">
      <div className="line">
        <FileText size={18} />
        <strong>{fileName(task.title)}</strong>
        <small>{body.length} 字符</small>
      </div>
      <textarea
        value={body}
        aria-label="Markdown 正文"
        readOnly={!editable}
        maxLength={80000}
        onChange={(ev) => setBody(ev.target.value)}
        spellCheck={false}
      />
      <div className="pair">
        <button className="secondary" disabled={!body.trim()} onClick={() => download(task, body)}>
          <Download />
          下载 Markdown
        </button>
        {editable && (
          <button className="primary" disabled={!body.trim()} onClick={() => save(body)}>
            <Check />
            保存修改
          </button>
        )}
      </div>
    </div>
  )
}
