import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  FileCheck2,
  ListTree,
  Play,
  Square,
  StepForward,
} from 'lucide-react'
import { linkTrace } from '../../quality/application/trace'
import { activeRules } from '../../../../shared/domain/knowledge/learning'
import {
  sample,
  labels,
  candidates,
  current,
  plan,
  execute,
  supplement,
  reassign,
  delivery,
  maxText,
  type Draft,
  type Plan,
} from '../application/planning'
import type { ModuleProps } from '../../platform/application/workspace'

const statusNames = {
  ready: '待执行',
  running: '执行中',
  paused: '已暂停',
  blocked: '缺少依据',
  stopped: '已停止',
  failed: '未完成',
  done: '已完成',
}
// Store the latest plan per company in this page only, never a permission
// checkbox. A returning panel can be mounted before the old run finishes
// aborting, so the terminal snapshot is routed to the latest subscriber.
type Session = { view?: Plan; listen?: (p?: Plan) => void }
const desks = new Map<string, Session>()
const blank = { goal: '', name: '本次材料.md', text: '' }

export default function M43Panel(props: ModuleProps) {
  return <Desk key={props.c.id} {...props} />
}

function Desk(props: ModuleProps) {
  const { c, seed, share } = props
  const [session] = useState<Session>(() => (seed ? {} : desks.get(c.id) || {}))
  const [p, show] = useState(session.view)
  const [draft, write] = useState<Draft>(() =>
    seed
      ? { name: seed.name, text: seed.text, goal: seed.goal || '', lead: seed.lead }
      : (session.view?.input ?? blank),
  )
  const [extra, append] = useState('')
  const [checked, allow] = useState(false)
  const [error, warn] = useState('')
  const active = useRef<AbortController | null>(null)
  const latest = useRef(props)
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    latest.current = props
  })
  useLayoutEffect(() => {
    session.listen = show
    show(session.view)
    return () => {
      delete session.listen
      active.current?.abort()
    }
  }, [session])
  const people = candidates(c, 'read')
  const lead = draft.lead ?? people[0]?.id ?? ''
  const rules = activeRules(c, lead)
  const busy = p?.status === 'running'
  const invalid = p && !busy && !current(c, p)
  const revise = p?.status === 'blocked'
  const done = p?.status === 'done'
  const complete = p?.steps.filter((s) => s.status === 'done').length || 0

  function remember(value?: Plan) {
    if (!session.listen && desks.get(c.id) !== session) return
    session.view = value
    if (value) {
      desks.delete(c.id)
      desks.set(c.id, session)
      if (desks.size > 8) desks.delete(desks.keys().next().value!)
    } else if (desks.get(c.id) === session) desks.delete(c.id)
    session.listen?.(value)
  }
  function reset(next: Draft) {
    allow(false)
    warn('')
    append('')
    write(next)
    remember()
  }
  function writable() {
    if (latest.current.canWrite && !latest.current.canWrite())
      throw Error('当前存档已过期，请先核对本地版本。')
  }
  function change(fn: () => Plan) {
    warn('')
    allow(false)
    try {
      writable()
      const next = fn()
      if (seed?.parentRun && next.input.name === seed.name && next.input.text === seed.text)
        linkTrace(c.id, next.id, seed.parentRun)
      write(next.input)
      append('')
      remember(next)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  async function start(one: boolean) {
    if (!p || !checked || active.current) return
    const ctrl = (active.current = new AbortController())
    warn('')
    allow(false)
    try {
      const result = await execute(c, p, true, ctrl.signal, {
        read: () => latest.current.c,
        canWrite: () => latest.current.canWrite?.() ?? true,
        update: remember,
        one,
      })
      remember(result)
    } catch (e) {
      if (!ctrl.signal.aborted) warn((e as Error).message)
    } finally {
      active.current = null
    }
  }
  function take(target?: number) {
    if (!p) return
    try {
      writable()
      const file = delivery(c, p)
      if (target) return share(target, file.name, file.text)
      const link = document.createElement('a')
      const url = URL.createObjectURL(
        new Blob([file.text], { type: 'text/markdown;charset=utf-8' }),
      )
      link.href = url
      link.download = file.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  function top() {
    panel.current?.scrollIntoView?.({ block: 'start' })
  }
  return (
    <div className="m43 ws-stack" ref={panel} aria-busy={busy}>
      <header className="m43-heading ws-row">
        <ListTree size={22} />
        <h3>{p ? '执行计划' : '交给团队一项目标'}</h3>
        <span className="m43-chip">本机 Pi · 不计模型费用</span>
      </header>
      {!p ? (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <b>目标与材料</b>
            <button className="ws-btn" onClick={() => reset({ ...sample })}>
              载入发布示例
            </button>
            <button
              className="ws-btn"
              onClick={() =>
                reset({ ...sample, text: sample.text.split('\n').slice(0, 3).join('\n') })
              }
            >
              演练缺料
            </button>
          </div>
          <label className="ws-field">
            CEO 目标
            <textarea
              aria-label="CEO 目标"
              rows={2}
              placeholder="例如，提炼要点，列出分工、风险与关键数字。"
              maxLength={300}
              value={draft.goal}
              onChange={(e) => write({ ...draft, goal: e.target.value })}
            />
            <small className="ws-muted">
              按关键词规划要点、行动、风险、标题与关键数字。只处理本次材料，不对外执行。数字仅摘录，不计算。
            </small>
          </label>
          <div className="m43-fields">
            <label className="ws-field">
              计划负责人
              <select
                aria-label="计划负责人"
                value={lead}
                onChange={(e) => write({ ...draft, lead: e.target.value, rules: [] })}
              >
                {!people.some((s) => s.id === lead) && <option value="">请选择空闲员工</option>}
                {people.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.role}
                  </option>
                ))}
              </select>
            </label>
            <label className="ws-field">
              资料名
              <input
                aria-label="规划资料名"
                value={draft.name}
                maxLength={150}
                onChange={(e) => write({ ...draft, name: e.target.value })}
              />
            </label>
          </div>
          {!people.length && (
            <p role="alert">
              需有空闲员工同时具备「建议分工」和「私聊摘录」权限。请先核对员工设置。
            </p>
          )}
          <label className="ws-field">
            授权前预览 · {draft.text.length} / {maxText} 字
            <textarea
              aria-label="规划原文"
              rows={7}
              placeholder="粘贴原文，保留换行。请移除凭据及不应转交的个人资料。"
              maxLength={maxText}
              value={draft.text}
              onChange={(e) => write({ ...draft, text: e.target.value })}
            />
          </label>
          {rules.length > 0 && (
            <div className="m43-rules">
              <b>本次可选的复盘规则</b>
              {rules.map((rule) => {
                const selected = draft.rules ?? []
                return (
                  <label key={rule.kind}>
                    <input
                      type="checkbox"
                      checked={selected.some((r) => r.kind === rule.kind)}
                      onChange={(e) =>
                        write({
                          ...draft,
                          rules: e.target.checked
                            ? [...selected, rule]
                            : selected.filter((r) => r.kind !== rule.kind),
                        })
                      }
                    />
                    {rule.label} · v{rule.version}
                  </label>
                )
              })}
            </div>
          )}
          <div className="ws-row">
            <button
              className="ws-primary"
              disabled={!lead || !draft.goal.trim() || !draft.text.trim() || !draft.name.trim()}
              onClick={() => {
                change(() => plan(c, { ...draft, lead }))
                top()
              }}
            >
              生成计划 <ArrowRight size={16} />
            </button>
            <button className="ws-btn" onClick={() => reset({ ...blank })}>
              清空输入
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <b>{p.input.goal}</b>
              <span className="m43-chip">
                {complete} / {p.steps.length} 步 · {statusNames[p.status]}
              </span>
            </div>
            <progress aria-label="计划进度" max={p.steps.length} value={complete} />
            <details>
              <summary>
                {p.input.name} · {p.input.text.length} 字 · 核对行号
              </summary>
              <ol className="m43-source">
                {p.input.text.split(/\r\n?|\n/).map((line, i) => (
                  <li key={i}>{line || ' '}</li>
                ))}
              </ol>
            </details>
            {!!p.input.rules?.length && (
              <p className="ws-muted">
                已选规则　{p.input.rules.map((rule) => rule.label + ' v' + rule.version).join('、')}
              </p>
            )}
            <ol className="m43-steps" aria-label="计划步骤">
              {p.steps.map((s, i) => {
                const editable =
                  !invalid &&
                  p.status === 'ready' &&
                  !p.steps.some((n) => n.attempts) &&
                  s.key !== 'read' &&
                  s.key !== 'publish'
                return (
                  <li key={s.key} data-state={s.status} data-step={s.key}>
                    <span className="m43-number">
                      {s.status === 'done' ? (
                        <Check size={16} />
                      ) : s.status === 'blocked' ? (
                        <CircleAlert size={15} />
                      ) : (
                        i + 1
                      )}
                    </span>
                    <div>
                      <strong>{labels[s.key]}</strong>
                      <small>
                        {' '}
                        {s.after.length
                          ? '依赖 ' +
                            s.after
                              .map((k) => p.steps.findIndex((n) => n.key === k) + 1)
                              .join('、') +
                            ' 步'
                          : '读取本次原文'}
                      </small>
                    </div>
                    {editable ? (
                      <select
                        aria-label={labels[s.key] + '员工'}
                        value={s.owner.id}
                        onChange={(e) => {
                          const who = e.target.value
                          change(() => reassign(c, p, s.key, who))
                        }}
                      >
                        {candidates(c, s.key).map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} · {a.role}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span>
                        {s.owner.name} · {s.owner.role}
                      </span>
                    )}
                    <span className="m43-state">
                      {statusNames[s.status]}
                      {s.attempts > 1 ? ' ×' + s.attempts : ''}
                    </span>
                    {!invalid && (s.comment || s.evidence.length > 0) && (
                      <div className="m43-comment">
                        {s.evidence.length ? (
                          <details>
                            <summary>{s.comment}</summary>
                            {s.evidence.map((e, j) => (
                              <p key={j}>
                                第 {e.line} 行　{e.value}
                              </p>
                            ))}
                          </details>
                        ) : (
                          s.comment
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
            {invalid ? (
              <p role="alert">计划权限、分工或复盘规则已变更。请重新生成计划。</p>
            ) : (
              p.message && (
                <p role="status" className={revise ? 'm43-warning' : 'ws-muted'}>
                  {p.message}
                </p>
              )
            )}
            {busy ? (
              <div>
                <button className="ws-btn" onClick={() => active.current?.abort()}>
                  <Square size={14} />
                  停止执行
                </button>
              </div>
            ) : !invalid && revise ? (
              <div className="ws-stack">
                <label className="ws-field">
                  补充原文 · 追加到最后一行
                  <textarea
                    aria-label="补充原文"
                    placeholder="例如，配送仍有延期风险。"
                    rows={3}
                    maxLength={Math.max(0, maxText - p.input.text.length - 1)}
                    value={extra}
                    onChange={(e) => append(e.target.value)}
                  />
                </label>
                <small className="ws-muted">
                  仅补做未完成的分支。若要更正先前信息或重新整理全部内容，请修改原文并重新生成计划。
                </small>
                <div>
                  <button
                    disabled={!extra.trim()}
                    className="ws-primary"
                    onClick={() => change(() => supplement(c, p, extra))}
                  >
                    追加并更新计划
                  </button>
                </div>
              </div>
            ) : (
              !invalid &&
              !done && (
                <>
                  <p className="ws-muted">
                    负责人和复核人可读完整原文，其他员工仅读取其分工内的候选摘录。按依赖逐步执行，未找到依据时可扩大匹配范围重试一次。复核只检查引用行号及原句。
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      aria-label="授权本次计划"
                      checked={checked}
                      onChange={(e) => allow(e.target.checked)}
                    />
                    已核对材料、员工与范围，授权本次计划
                  </label>
                  <div className="ws-row">
                    <button
                      className="ws-primary"
                      disabled={!checked}
                      onClick={() => void start(false)}
                    >
                      <Play size={15} />
                      {p.steps.some((s) => s.attempts) ? '继续执行' : '开始执行'}
                    </button>
                    <button className="ws-btn" disabled={!checked} onClick={() => void start(true)}>
                      <StepForward size={15} />
                      执行一步
                    </button>
                  </div>
                </>
              )
            )}
          </section>
          {done && !invalid && (
            <article className="ws-card ws-stack m43-result">
              <h3>
                <FileCheck2 size={19} /> 交付预览
              </h3>
              <pre>{p.body}</pre>
              <div className="ws-row">
                <button className="ws-primary" onClick={() => take()}>
                  <Download size={15} />
                  下载 Markdown
                </button>
                <button className="ws-btn" onClick={() => take(18)}>
                  转交专业办公 <ArrowRight size={15} />
                </button>
                <button
                  className="ws-btn"
                  onClick={() =>
                    share(46, '规划复盘', '自主规划已完成。', undefined, undefined, p.id)
                  }
                >
                  去复盘改进
                </button>
              </div>
            </article>
          )}
          {!busy && (
            <div className="ws-row">
              {p.steps.some((s) => s.attempts) && (
                <button className="ws-btn" onClick={() => share(47, '执行链路', p.id)}>
                  查看执行链路
                </button>
              )}
              <button
                className="ws-btn"
                onClick={() => {
                  reset({
                    ...p.input,
                    lead: invalid ? undefined : p.input.lead,
                    rules: invalid ? [] : p.input.rules,
                  })
                  top()
                }}
              >
                修改目标或材料
              </button>
              <button
                className="ws-btn"
                onClick={() => {
                  reset({ ...blank })
                  top()
                }}
              >
                清空本单
              </button>
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="m43-warning">
          {error}
        </p>
      )}
      <p className="ws-muted">
        生成后仅在本页暂存这家公司的最近一单，离开模块时停止。刷新或关页前请先下载。执行链路只记录步骤、状态和用时等信息。
      </p>
    </div>
  )
}
