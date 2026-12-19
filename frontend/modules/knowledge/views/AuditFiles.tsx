import type { Citation } from '../../../../shared/domain/platform/work'
import { FileCheck2, X, Plus } from 'lucide-react'
import { library, maxFiles, type Document } from '../../../../shared/domain/knowledge/audit'
import type { Company } from '../../../../shared/domain/office/model'

export function AuditFiles({
  company,
  files,
  change,
  add,
  hasText,
}: {
  company: Company
  files: Document[]
  change: (f: Document[]) => void
  add: () => void
  hasText: boolean
}) {
  const pool = library(company)
  const full = files.length + Number(hasText) >= maxFiles
  return (
    <div className="audit-files">
      <div className="line">
        <b>本次核查范围</b>
        <small>
          {files.length + Number(hasText)} / {maxFiles} 份
        </small>
      </div>
      {files.map((f, i) => (
        <div className="audit-row" key={i}>
          <FileCheck2 size={16} />
          <details>
            <summary>{f.name}</summary>
            <pre>{f.text}</pre>
          </details>
          <button
            type="button"
            className="icon"
            aria-label={'移除资料 ' + (i + 1)}
            onClick={() => change(files.filter((_, j) => j !== i))}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <div className="line">
        <select
          aria-label="从文件中心添加"
          value=""
          disabled={full || !pool.length}
          onChange={(e) => {
            const f = pool[Number(e.target.value)]
            if (f && !full) change([...files, { ...f }])
          }}
        >
          <option value="" disabled>
            {pool.length ? '从文件中心添加…' : '文件中心暂无可用文稿'}
          </option>
          {pool.map((f, i) => (
            <option
              value={i}
              key={i}
              disabled={files.some((doc) => doc.name === f.name && doc.text === f.text)}
            >
              {f.name}
            </option>
          ))}
        </select>
        <button className="link" type="button" onClick={add} disabled={!hasText || full}>
          <Plus size={14} />
          再加一份
        </button>
      </div>
      {files.length > 0 && <small>上方文本和已选文件会一起核查。点击文件名可预览。</small>}
    </div>
  )
}
export function Citations({ quotes }: { quotes: Citation[] }) {
  return (
    <section className="citations">
      <div className="sub">
        <h3>引用原文</h3>
        <small>{quotes.length} 处 · 保留提交时的摘引</small>
      </div>
      {quotes.map(({ file, name, line, text }) => (
        <div key={file + ':' + line}>
          <small>
            资料 {file} · {name} · 第 {line} 行
          </small>
          <p>{text}</p>
        </div>
      ))}
    </section>
  )
}
