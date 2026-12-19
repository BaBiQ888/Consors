import { runStatus } from '../../platform/application/duty'
import { Article } from './Article'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  Download,
  Image as Picture,
  History,
  MessageSquareText,
  RotateCcw,
  Pencil,
  FileDiff,
  CheckCircle2,
} from 'lucide-react'
import { fileName } from '../../../../shared/domain/platform/work'
import { paintCover } from '../application/cover'
import { downloadBlob, usePngDownload } from './usePngDownload'
import { minutes } from '../../collaboration/application/team'
import { acceptProject, type Project } from '../../../../shared/domain/collaboration/project'
import type { Company } from '../../../../shared/domain/office/model'
import {
  currentVersion,
  edit,
  restoreVersion,
  remember,
  revoke,
  usedPreference,
  headline,
  type Version,
  type Feedback,
} from '../../../../shared/domain/projects/review'
import { compareLines } from '../../../../shared/domain/projects/diff'
import { RevisionForm } from './RevisionForm'
import { appendRevision } from '../application/entryRevision'
import { PreferenceNote, PreferenceProposal } from '../../platform/views/Preferences'

function stamp(n: number) {
  return new Date(n).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
function Changes({ versions, v }: { versions: Version[]; v: Version }) {
  const [base, setBase] = useState(v.parent || 2)
  const old = versions[base - 1]
  const delta = useMemo(() => compareLines(old.body, v.body), [old.body, v.body])
  const additions = delta.filter((r) => r.kind === 'add').length
  const removals = delta.filter((r) => r.kind === 'remove').length
  return (
    <div className="diff-view">
      <div className="line">
        <select aria-label="对比基准" value={base} onChange={(e) => setBase(Number(e.target.value))}>
          {versions
            .filter((x) => x !== v)
            .map((x) => (
              <option key={x.number} value={x.number}>
                V{x.number}
              </option>
            ))}
        </select>
        <strong>→ V{v.number}</strong>
        <small>
          新增 {additions} 行　删除 {removals} 行
        </small>
      </div>
      <div className="changes" aria-label="逐行版本对比">
        {!additions && !removals ? (
          <p>两个版本正文一致。</p>
        ) : (
          delta.map((r, i) => (
            <div className={'delta ' + r.kind} key={i}>
              <span>{r.left}</span>
              <span>{r.right}</span>
              <b>{r.kind === 'add' ? '+' : r.kind === 'remove' ? '−' : ''}</b>
              <div>{r.value}</div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
type Props = {
  compare?: boolean
  c: Company
  p: Project
  error: string
  change: (act: (c: Company, p: Project) => void, msg?: string) => boolean
  send: (n: number, f: Feedback, authorized: boolean) => boolean
  stop: (attempt: string) => boolean
  clearError: () => void
}
export function ProjectFiles({ compare, c, p, error, change, send, stop, clearError }: Props) {
  const book = p.review
  const [selected, select] = useState(0)
  const v = book?.versions[selected - 1] || currentVersion(p)
  const article = v?.body || p.tasks?.editor.output,
    cover = v ? headline(v.body) : p.tasks?.designer.output
  const [tab, setTab] = useState(
    compare && book && book.versions.length > 1 ? '对比' : cover ? '封面' : article ? '正文' : '纪要',
  )
  const [mode, setMode] = useState<'read' | 'edit' | 'revise' | 'restore'>('read')
  const [prior, setPrior] = useState<Feedback>()
  const [paintError, setPaintError] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const busy = book?.pending
  const active = p.stage === 'review'
  const approved = p.stage === 'archived' && currentVersion(p)?.number === v?.number
  const png = usePngDownload(
    JSON.stringify([c.id, p.id, tab, mode, v?.number, v?.cover, approved, cover, p.decision?.route]),
  )
  const pref = usedPreference(c, p)
  const history = book?.versions || []
  const chosen = (n: number) => {
    select(n)
    setMode('read')
    setPrior(undefined)
    clearError()
  }
  useLayoutEffect(() => {
    if (mode !== 'read' || tab !== '封面' || !cover || !p.decision) return
    try {
      const g = canvas.current?.getContext('2d')
      if (!g) throw Error()
      paintCover(g, cover, p.decision.route)
      setPaintError('')
    } catch {
      setPaintError('当前浏览器无法绘制封面，请用新版桌面浏览器打开。')
    }
  }, [tab, cover, p.decision?.route, mode])
  const content = tab === '正文' ? article! : tab === '纪要' ? minutes(p) : p.brief
  function save() {
    const suffix =
      v && (tab === '正文' || tab === '封面')
        ? '-V' + (tab === '封面' ? v.cover : v.number) + (approved ? '-已批准' : '')
        : ''
    const name = fileName(tab + suffix + '-' + p.title)
    if (tab !== '封面')
      return downloadBlob(new Blob([content], { type: 'text/markdown;charset=utf-8' }), name)
    png.save(canvas.current, name.slice(0, -3) + '.png')
  }
  function done() {
    chosen(0)
    setTab('对比')
  }
  if (v && (mode === 'edit' || mode === 'revise'))
    return (
      <RevisionForm
        c={c}
        project={p}
        apply={(item, versionKey) => {
          if (!change(
            (team, project) => appendRevision(team, project, v.number, versionKey, item),
            '已追加自主返工稿，请对比后再验收项目',
          )) throw Error('未能写入项目，请检查正文标题、版本和本机存储。')
          done()
        }}
        staff={c.staff.find((s) => s.id === p.members.editor.id)!}
        base={v}
        earlier={prior}
        editing={mode === 'edit'}
        error={error}
        back={() => chosen(v.number)}
        save={(body, note) => {
          if (
            change(
              (team, project) => edit(team, project, v.number, body, note, Date.now()),
              '已保留旧稿并创建新版本',
            )
          )
            done()
        }}
        send={(f, authorized) => {
          if (send(v.number, f, authorized)) {
            chosen(0)
            setTab('正文')
          }
        }}
      />
    )
  if (mode === 'restore' && v)
    return (
      <div className="restore-version">
        <h3>
          恢复 V{v.number} 为 V{history.length + 1}？
        </h3>
        <p className="description">将复制这版正文和封面，保留其他版本及审批记录。新稿重新进入待验收。</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="pair">
          <button className="secondary" onClick={() => chosen(v.number)}>
            返回
          </button>
          <button
            className="primary"
            onClick={() => {
              if (
                change(
                  (team, project) => restoreVersion(team, project, v.number, Date.now()),
                  '已恢复为待验收的新版本',
                )
              ) {
                chosen(0)
                setTab('正文')
              }
            }}
          >
            确认恢复
          </button>
        </div>
      </div>
    )
  return (
    <div className={'project-files ' + (book ? 'review-book' : '')}>
      {v && (
        <div className="line review-line">
          <strong>{p.title}</strong>
          <span className={'phase ' + (approved ? 'archived' : '')}>
            {approved ? '已批准' : v.number === history.length && active ? '待验收' : '历史稿'} · V
            {v.number}
          </span>
          <select
            aria-label="选择正文版本"
            value={v.number}
            onChange={(e) => chosen(Number(e.target.value))}
          >
            {history
              .slice()
              .reverse()
              .map((x) => (
                <option key={x.number} value={x.number}>
                  V{x.number} ·{' '}
                  {x.kind === 'initial'
                    ? '初稿'
                    : x.kind === 'revision'
                      ? '返工'
                      : x.kind === 'edit'
                        ? '编辑'
                        : '恢复'}
                </option>
              ))}
          </select>
        </div>
      )}
      {busy && (
        <div className="rewrite-status" role="status">
          <p>
            {busy.error ||
              runStatus(c, busy.id)?.text ||
              p.members.editor.name + ' 正在修改 V' + busy.parent + '，可以关闭窗口，原稿仍可查看。'}
          </p>
          <small>{busy.feedback.note}</small>
          <div className="line">
            {busy.error && (
              <button
                className="link"
                onClick={() => {
                  if (stop(busy.id)) {
                    chosen(busy.parent)
                    setPrior(busy.feedback)
                    setMode('revise')
                  }
                }}
              >
                调整后重试
              </button>
            )}
            <button className="link danger" onClick={() => stop(busy.id)}>
              撤回返工
            </button>
          </div>
        </div>
      )}
      <div className={'review-grid ' + (v ? 'with-history' : '')}>
        <div className="review-main">
          <div className="engines">
            {[
              '纪要',
              '摘录',
              ...(article ? ['正文'] : []),
              ...(cover ? ['封面'] : []),
              ...(history.length > 1 ? ['对比'] : []),
            ].map((k) => (
              <button key={k} aria-pressed={k === tab} onClick={() => setTab(k)}>
                {k === '对比' && <FileDiff size={14} />}
                {k}
              </button>
            ))}
          </div>
          {tab === '对比' && v ? (
            <Changes key={v.number} v={v} versions={history} />
          ) : tab === '封面' ? (
            <>
              <canvas width={1200} height={512} ref={canvas} aria-label={'封面 · ' + cover} />
              <div className="source-meta">
                <Picture size={16} />
                <small>
                  {p.members.designer.name} · 1200 × 512 PNG ·{' '}
                  {v && v.cover !== v.number ? '沿用封面 V' + v.cover : '取自正文标题'}
                </small>
              </div>
              {(paintError || png.error) && (
                <p className="error" role="alert">
                  {paintError || png.error}
                </p>
              )}
            </>
          ) : tab === '正文' && article ? (
            <Article
              body={article}
              comment={
                active && !busy && v
                  ? (line) => {
                      chosen(v.number)
                      setPrior({
                        note: '',
                        line,
                        title: '',
                        replacement: '',
                        action: line === 1 ? 'replace' : 'question',
                      })
                      setMode('revise')
                    }
                  : undefined
              }
            />
          ) : (
            <pre>{content}</pre>
          )}
        </div>
        {v && book && (
          <section aria-label="版本记录" className="review-trail">
            <h3>
              <History size={16} />
              版本记录 · {history.length}
            </h3>
            <div className="version-list">
              {history
                .slice()
                .reverse()
                .map((x) => (
                  <button key={x.number} aria-pressed={v === x} onClick={() => chosen(x.number)}>
                    <strong>
                      V{x.number} ·{' '}
                      {x.kind === 'initial' || x.kind === 'revision' ? p.members.editor.name : 'CEO'}
                      {book.approvals.some((a) => a.version === x.number) && <CheckCircle2 size={14} />}
                    </strong>
                    <small>
                      {stamp(x.at)}
                      {x.parent ? ' · 基于 V' + x.parent : ''}
                    </small>
                    <span>{x.note}</span>
                  </button>
                ))}
            </div>
            <details className="version-info" open>
              <summary>本版详情</summary>
              <p>
                {v.feedback
                  ? '批注' + (v.feedback.line ? ' · 第 ' + v.feedback.line + ' 行' : ' · 全文') + '　'
                  : ''}
                {v.note}
              </p>
              <small>
                {v.engine} ·{' '}
                {v.usage
                  ? '输入 ' +
                    (v.usage.input ?? '未知') +
                    ' / 输出 ' +
                    (v.usage.output ?? '未知') +
                    ' Token'
                  : '未调用模型'}
              </small>
              <small>任务 {v.task}</small>
              <small>
                {v.cover === v.number ? '生成' : '沿用'}封面 V{v.cover}
              </small>
              {book.approvals
                .filter((a) => a.version === v.number)
                .map((a, i) => (
                  <small key={i}>CEO 批准于 {stamp(a.at)}</small>
                ))}
            </details>
            {pref && <PreferenceNote c={c} rule={pref} />}
            {(!active || history.length > 1) && (
              <button className="link" disabled={!!busy} onClick={() => setMode('restore')}>
                <RotateCcw />
                恢复为新版本
              </button>
            )}
          </section>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="review-actions">
        {tab !== '对比' ? (
          <button
            className="secondary"
            disabled={tab === '封面' && (!!paintError || png.busy)}
            aria-busy={tab === '封面' && png.busy}
            onClick={save}
          >
            <Download size={16} />
            下载{tab}
            {tab === '封面' ? '.png' : '.md'}
          </button>
        ) : (
          <button className="secondary" onClick={() => setTab('正文')}>
            查看正文
          </button>
        )}
        {active && v && !busy && (
          <>
            <button
              className="secondary"
              onClick={() => {
                chosen(v.number)
                setMode('edit')
              }}
            >
              <Pencil size={15} />
              编辑正文
            </button>
            <button
              className="secondary"
              onClick={() => {
                chosen(v.number)
                setMode('revise')
              }}
            >
              <MessageSquareText size={15} />
              批注返工
            </button>
            <button
              className="primary"
              aria-label="验收并归档"
              title={'批准正文 V' + v.number + ' 和封面 V' + v.cover}
              onClick={() => {
                if (
                  change(
                    (team, project) => acceptProject(team, project, Date.now(), v.number),
                    '已批准 V' + v.number + '，未发布',
                  )
                ) {
                  chosen(v.number)
                  setTab('正文')
                }
              }}
            >
              <Check size={16} />
              {history.length > 1 ? '验收 V' + v.number + ' 并归档' : '验收并归档'}
            </button>
          </>
        )}
        {p.stage === 'archived' && !approved && (
          <button className="primary" onClick={() => chosen(0)}>
            回到批准版
          </button>
        )}
      </div>
      {approved && v && (
        <PreferenceProposal
          key={v.number}
          c={c}
          p={p}
          v={v}
          confirm={(style) =>
            change(
              (team, project) => remember(team, project, v.number, style, Date.now()),
              '部门偏好已保存',
            )
          }
          revoke={(id) => change((team) => revoke(team, id, Date.now()), '部门偏好已撤销')}
        />
      )}
    </div>
  )
}
