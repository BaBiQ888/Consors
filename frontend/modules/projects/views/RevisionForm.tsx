import { useEntryMode } from '../../employees/views/EntryMode'
import { SessionNotice } from '../../employees/views/SessionNotice'
import { WorkTransfer } from '../../employees/views/WorkTransfer'
import { EntryWork, type EntryResult } from '../../employees/views/EntryWork'
import { supportsEntries } from '../../employees/hooks/entryClient'
import { revisionMembers, revisionVersion } from '../application/entryRevision'
import type { Project } from '../../../../shared/domain/collaboration/project'
import { SystemNotice } from '../../employees/views/AgentSettings'
import { useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Check, Send } from 'lucide-react'
import { headline, openings, reviseLocally, type Version, type Feedback } from '../../../../shared/domain/projects/review'
import { gateway } from '../../employees/application/pi'

type Props = {
  project: Project
  apply: (item: EntryResult, versionKey: string) => void
  c: import('../../../../shared/domain/office/model').Company
  staff: import('../../../../shared/domain/office/model').Staff
  base: Version
  editing: boolean
  earlier?: Feedback
  error: string
  back: () => void
  save: (body: string, note: string) => void
  send: (feedback: Feedback, authorized: boolean) => void
}
export function RevisionForm({ c, project, staff, base, editing, earlier, error, back, save, send, apply }: Props) {
  const info = gateway(staff, 'draft_markdown')
  const entry = useMemo(
    () => editing || !staff || !supportsEntries() ? undefined : {
      versionKey: revisionVersion(c, project, base.number),
      members: revisionMembers(c, project),
    },
    [editing, staff, c, project, base.number],
  )
  const [body, setBody] = useState(base.body),
    [authorized, allow] = useState(false)
  const [form, setForm] = useState<Feedback>(
    earlier || { action: 'question', note: '', replacement: '', title: '', line: 0 },
  )
  const patch = (change: Partial<Feedback>) => {
    allow(false)
    setForm({ ...form, ...change })
  }
  const mode = useEntryMode('本地修改或单次模型返工', () => allow(false), {
    enabled: !!entry && !!info,
    initialLegacy: !!earlier,
  })
  const model = form.action === 'model',
    replace = form.action === 'replace'
  const lines = base.body.split('\n')
  let preview = '',
    issue = ''
  if (!mode.autonomous && !model && !editing) {
    try {
      const updated = reviseLocally(base.body, form)
      headline(updated)
      if (updated.trim() === base.body.trim()) issue = '此操作没有改变正文，请换一种改法。'
      preview = updated.slice(0, 340)
    } catch (err) {
      issue = (err as Error).message
    }
  }
  function submit(ev: FormEvent) {
    ev.preventDefault()
    if (mode.autonomous) return
    if (editing) save(body, form.note)
    else
      send(
        {
          ...form,
          note: form.note.trim(),
          replacement: replace ? form.replacement : '',
          title: form.title.trim(),
        },
        model && authorized,
      )
  }
  const legacy = (
    <form className="rewrite-form" onSubmit={submit}>
      <div className="line">
        <button type="button" className="link" onClick={back}>
          <ArrowLeft size={16} />
          返回审阅
        </button>
        <strong>
          {editing ? '编辑正文' : '退回给编辑'} · 基于 V{base.number}
        </strong>
      </div>
      {mode.choice}
      {editing ? (
        <label>
          Markdown 正文
          <textarea
            className="edit-body"
            aria-label="编辑项目正文"
            value={body}
            maxLength={30000}
            required
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
      ) : (
        <>
          <label>
            批注位置
            <select
              aria-label="批注位置"
              value={form.line}
              onChange={(e) => patch({ line: Number(e.target.value) })}
            >
              <option value={0}>全文</option>
              {lines.map(
                (t, i) =>
                  t.trim() && (
                    <option key={i} value={i + 1}>
                      第 {i + 1} 行 · {t.slice(0, 65)}
                    </option>
                  ),
              )}
            </select>
          </label>
          {!!form.line && <blockquote>{lines[form.line - 1]}</blockquote>}
        </>
      )}
      <label>
        {editing ? '修改说明（可选）' : '给编辑的批注'}
        <textarea
          required={!editing}
          rows={2}
          maxLength={editing ? 260 : 500}
          value={form.note}
          aria-label={editing ? '修改说明' : '给编辑的批注'}
          onChange={(e) => patch({ note: e.target.value })}
          placeholder={editing ? '这次改了什么？' : '例如，开头少讲功能，先写读者查找引语时的困难。'}
        />
      </label>
      {!editing && (
        <>
          <div className="rewrite-options">
            {!mode.autonomous && (
              <label>
                返工方式
                <select
                  aria-label="返工方式"
                  value={form.action}
                  onChange={(e) => patch({ action: e.target.value as Feedback['action'] })}
                >
                  <option value="question">本地 · {openings.question}</option>
                  <option value="summary">本地 · {openings.summary}</option>
                  <option value="replace">本地 · 替换指定行</option>
                  {info && <option value="model">模型 · 按批注改写</option>}
                </select>
              </label>
            )}
            <label>
              新标题（可选）
              <input
                aria-label="新标题"
                value={form.title}
                maxLength={80}
                onChange={(e) => patch({ title: e.target.value })}
                placeholder={headline(base.body)}
              />
            </label>
          </div>
          {!mode.autonomous && replace && (
            <label>
              替换内容
              <textarea
                rows={3}
                required
                aria-label="替换内容"
                maxLength={5000}
                value={form.replacement}
                onChange={(e) => patch({ replacement: e.target.value })}
              />
            </label>
          )}
          {staff && <SessionNotice c={c} owner={staff.id} kind="revision" />}
          {staff && (
            <WorkTransfer
              c={c}
              owner={staff.id}
              origin={{ kind: 'revision', id: project.id }}
              goal={'复核 V' + base.number + ' 的返工要求 · ' + form.note.trim()}
              blocked={!form.note.trim() ? '请先写下给编辑的批注。' : undefined}
              label={'第 ' + form.line + ' 行'}
              material={form.line ? lines[form.line - 1] : undefined}
            />
          )}
          {!mode.autonomous && (
            <>
              {model && <SystemNotice system={info?.system} />}
              {model ? (
                info ? (
                  <label className="grant">
                    <input type="checkbox" checked={authorized} onChange={(e) => allow(e.target.checked)} />
                    发送 V{base.number} 全文、批注及标题要求至 {info.destination}，仅授权 {info.model}{' '}
                    修改一次，可能产生费用。
                  </label>
                ) : (
                  <small>模型未连接，可切换为本地操作。</small>
                )
              ) : (
                <>
                  <small>
                    本地编辑会记录批注，按所选方式修改。自由改写需连接模型。标题不变时沿用原封面。
                  </small>
                  {!issue && !replace && (
                    <div className="rewrite-preview">
                      <strong>开头预览</strong>
                      <p>{preview}</p>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
      {(issue || error) && (
        <p className="error" role="alert">
          {issue || error}
        </p>
      )}
      {!mode.autonomous && (
        <button
          className="primary wide"
          disabled={
            editing
              ? body.trim() === base.body.trim()
              : !form.note.trim() || !!issue || (model && !authorized)
          }
        >
          {editing ? (
            <>
              <Check size={16} />
              保存为新版本
            </>
          ) : (
            <>
              <Send size={16} />
              提交返工
            </>
          )}
        </button>
      )}
    </form>
  )
  if (!entry) return legacy
  const { versionKey, members } = entry
  const unavailable = !versionKey ? '请核对项目状态、在岗编辑和未完成的返工。' : undefined
  const goal = [
    form.note.trim(),
    '请基于 V' + base.number + (form.line ? ' 第 ' + form.line + ' 行的批注' : ' 的全文批注') +
      '返工。交付带一级标题的完整 Markdown 正文，资料不足或有冲突时先核实。',
    form.title.trim() && '建议标题为「' + form.title.trim() + '」。',
  ].filter(Boolean).join('\n')
  return (
    <>
      {legacy}
      <EntryWork
        readOnly={mode.followOnly}
        c={c}
        owner={staff.id}
        members={members}
        origin={{ kind: 'revision', id: project.id }}
        goal={goal}
        material={base.body}
        versionKey={versionKey}
        blocked={unavailable || (!form.note.trim() ? '请先写下给编辑的批注。' : undefined)}
        applyBlocked={unavailable}
        applyLabel="采用为待审新版本"
        applied={(item) => !!project.review?.versions.some((v) => v.task === item.id)}
        onApply={(item) => apply(item, versionKey)}
      />
    </>
  )
}
