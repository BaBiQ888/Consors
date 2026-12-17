import { useLayoutEffect, useRef, useState } from 'react'
import { Check, Download, Image as Picture } from 'lucide-react'
import { fileName } from './work'
import { paintCover } from './cover'
import { minutes } from './team'
import type { Project } from './project'

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export function ProjectFiles({ p, accept }: { p: Project; accept: () => void }) {
  const article = p.tasks?.editor.output,
    cover = p.tasks?.designer.output
  const [tab, setTab] = useState(cover ? '封面' : article ? '正文' : '纪要')
  const [error, setError] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (tab !== '封面' || !cover || !p.decision) return
    try {
      const g = canvas.current?.getContext('2d')
      if (!g) throw Error()
      paintCover(g, cover, p.decision.route)
    } catch {
      setError('当前浏览器无法绘制封面，请用新版桌面浏览器打开。')
    }
  }, [tab, cover, p.decision?.route])
  const content = tab === '正文' ? article! : tab === '纪要' ? minutes(p) : p.brief
  function save() {
    if (tab !== '封面')
      return download(
        new Blob([content], { type: 'text/markdown;charset=utf-8' }),
        fileName(tab + '-' + p.title),
      )
    canvas.current?.toBlob((blob) => {
      if (!blob) setError('浏览器无法生成 PNG')
      else download(blob, fileName('封面-' + p.title).slice(0, -3) + '.png')
    }, 'image/png')
  }
  return (
    <div className="project-files">
      <div className="engines">
        {['纪要', '摘录', ...(article ? ['正文'] : []), ...(cover ? ['封面'] : [])].map((k) => (
          <button key={k} aria-pressed={k === tab} onClick={() => setTab(k)}>
            {k}
          </button>
        ))}
      </div>
      {tab === '封面' ? (
        <>
          <canvas width={1200} height={512} ref={canvas} aria-label={'封面 · ' + cover} />
          <div className="source-meta">
            <Picture size={16} />
            <small>{p.members.designer.name} · 1200 × 512 PNG · 取自正文标题</small>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </>
      ) : (
        <pre>{content}</pre>
      )}
      <div className="pair">
        <button className="secondary" disabled={tab === '封面' && !!error} onClick={save}>
          <Download size={16} />
          下载{tab}
          {tab === '封面' ? '.png' : '.md'}
        </button>
        {p.stage === 'review' && (
          <button className="primary" onClick={accept}>
            <Check size={16} />
            验收并归档
          </button>
        )}
      </div>
    </div>
  )
}
