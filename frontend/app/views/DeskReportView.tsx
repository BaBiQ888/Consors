import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { compareLines } from '../../../shared/domain/projects/diff'
import { deskReport } from '../../modules/office/application/deskReport'
import type { DeskFile } from '../../modules/office/application/deskWork'
import { paintCover } from '../../modules/projects/application/cover'

function Cover({ file }: { file: DeskFile }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const g = canvas.current?.getContext('2d')
    if (file.cover && g?.fillText) paintCover(g, file.body, file.cover)
  }, [file.cover, file.body])
  return <canvas ref={canvas} width={1200} height={512} aria-label={'封面 · ' + file.body} />
}

function Changes({ before, after }: { before: DeskFile; after: DeskFile }) {
  const rows = useMemo(() => compareLines(before.body, after.body), [before.body, after.body])
  const [count, more] = useState(100)
  return <div className="desk-changes">
    <small>V{before.version} → V{after.version}　新增 {rows.filter(r => r.kind === 'add').length} 行
     　删除 {rows.filter(r => r.kind === 'remove').length} 行</small>
    {before.cover && after.cover && <><Cover file={before} /><Cover file={after} /></>}
    {rows.slice(0, count).map((r, i) => <div key={i} data-change={r.kind}>
      <span>{r.left}</span><span>{r.right}</span><b>{r.kind === 'remove' ? '−' : r.kind === 'add' ? '+' : ''}</b>
      <code>{r.value}</code>
    </div>)}
    {count < rows.length && <button type="button" className="link" onClick={() => more(count + 100)}>继续查看差异</button>}
  </div>
}

function Preview({ file, report }: { file: DeskFile; report: ReturnType<typeof deskReport> }) {
  const [broken, fail] = useState(false)
  if (report.kind === '封面') return <Cover file={file} />
  if (report.kind === '图片') return broken ? <p>图片无法解码，可查看原文。</p>
    : <img className="desk-image" alt={file.title} src={report.png} onError={() => fail(true)} />
  if (report.kind === '数据表') return <>
    {report.series.length > 0 && report.series.every(row => row.value >= 0) && (
      <div className="desk-bars">
        <strong>{report.cols[report.column]}</strong>
        {report.series.map((r, i) => <div key={i}>
          <span>{r.name}</span><i style={{ width: (100 * r.value / report.max) + '%' }} /><b>{r.label}</b>
        </div>)}
      </div>
    )}
    <div className="desk-sheet"><table><thead><tr>
      {report.cols.map((label, i) => <th key={i}>{label}</th>)}
    </tr></thead><tbody>
      {report.data.map((row, i) => <tr key={i}>{row.map((cell, n) => <td key={n}>{cell}</td>)}</tr>)}
    </tbody></table></div>
    <small>预览 {report.data.length} 行，完整内容见原文</small>
  </>
  if (report.kind === '清单') return <div className="desk-checks">
    <strong>已勾选 {report.done} / {report.checklist.length}</strong>
    {report.checklist.map((item, i) => <div key={i} data-done={item.done}>
      <span>{item.done ? '☑' : '☐'}</span>{item.label}
    </div>)}
  </div>
  if (report.kind === '代码' || report.kind === '测试记录') return <div className="desk-code">
    <strong>{report.kind === '代码' ? report.language : '测试记录'} · 前 {report.preview.split('\n', 180).length} 行</strong>
    {report.preview.split('\n', 180).map((line, i) => <div key={i}
      data-change={/^(-|FAIL|ERROR|✘|✗)/.test(line) ? 'remove' : /^(\+|PASS|✓|✔)/.test(line) ? 'add' : undefined}>
      <span>{i + 1}</span><code>{line}</code>
    </div>)}
  </div>
  return <pre>{file.body}</pre>
}

export function DeskReportView({ file, previous }: { file: DeskFile; previous?: DeskFile }) {
  const [format, show] = useState<'preview' | 'raw' | 'changes'>('preview')
  const report = useMemo(() => deskReport(file), [file.body, file.cover, file.title])
  const { kind } = report
  return <>
    <div className="desk-formats">
      <button aria-pressed={format === 'preview'} onClick={() => show('preview')}>{kind}</button>
      {kind !== '文稿' && <button aria-pressed={format === 'raw'} onClick={() => show('raw')}>原文</button>}
      {previous && <button aria-pressed={format === 'changes'} onClick={() => show('changes')}>对比 V{previous.version}</button>}
    </div>
    {format === 'changes' && previous ? <Changes before={previous} after={file} />
      : format === 'raw' ? <pre>{file.body}</pre> : <Preview file={file} report={report} />}
  </>
}
