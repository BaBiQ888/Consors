import { useEffect, useRef, useState } from 'react'
import { Paperclip } from 'lucide-react'
import { readMaterial } from '../application/readMaterial'

// This picker can only populate the visible draft. A changed team, draft
// or continuation unmounts it before the asynchronous file read completes.
export function WorkAttachment({ people, disabled, replace, insert }: {
  people: string[]
  disabled: boolean
  replace: boolean
  insert: (text: string) => void
}) {
  const [file, select] = useState<{ name: string; text: string }>()
  const [error, warn] = useState('')
  const [reading, wait] = useState(false)
  const sequence = useRef(0)
  useEffect(() => () => { sequence.current++ }, [])
  async function read(files: FileList) {
    if (disabled || reading) return
    const turn = ++sequence.current
    select(undefined)
    warn('')
    if (files.length !== 1) return warn('一次只选一份资料。')
    wait(true)
    try {
      const material = await readMaterial(files[0])
      if (material.text.length > 12000) throw Error('本单最多接收 12,000 字，请先精简资料。')
      if (sequence.current === turn) select(material)
    } catch (e) {
      if (sequence.current === turn) warn(e instanceof Error ? e.message : '无法读取文件。')
    } finally {
      if (sequence.current === turn) wait(false)
    }
  }
  return (
    <div className="hr-capability ws-stack" data-unsaved={!!file || undefined}
      onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = disabled ? 'none' : 'copy' }}
      onDrop={e => { e.preventDefault(); e.stopPropagation(); void read(e.dataTransfer.files) }}>
      <div className="ws-row">
        <label className="ws-field">
          <span><Paperclip size={15} aria-hidden="true" /> 本单附件</span>
          <input type="file" aria-label="选择本单资料" accept=".txt,.md,.markdown" disabled={disabled || reading}
            onChange={e => {
              if (e.target.files?.length) void read(e.target.files)
              e.target.value = ''
            }} />
        </label>
        <small className="hr-meta">{reading ? '正在读取…' : '也可拖入 TXT 或 Markdown，最多 12,000 字'}</small>
      </div>
      {file && <>
        <b>{file.name} · {file.text.length} 字</b>
        <p>本单接收人 · {people.join('、') || '请先选择员工'}</p>
        <details><summary>核对资料</summary><pre>{file.text}</pre></details>
        <p>仅放入当前草稿。授权派工后，本单成员才可使用资料。</p>
        <div className="ws-row">
          <button type="button" className="ws-primary" disabled={disabled || !people.length}
            onClick={() => { insert(file.text); select(undefined) }}>
            {replace ? '替换草稿中的资料' : '放入本单草稿'}
          </button>
          <button type="button" className="ws-btn" onClick={() => select(undefined)}>取消</button>
        </div>
      </>}
      {error && <p role="alert" className="ws-alert">{error}</p>}
    </div>
  )
}
