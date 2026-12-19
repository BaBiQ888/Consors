import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  Download,
  RefreshCcw,
  ShieldCheck,
  Square,
  Undo2,
} from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import { available } from '../../../../shared/domain/employees/plan'
import { gateway } from '../../employees/application/pi'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { remaining } from '../../platform/application/duty'
import { linkTrace, trace } from '../application/trace'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  previewReview,
  reviewSample,
  runReview,
  scope,
  verifiedDelivery,
  type ReviewInput,
  type ReviewResult,
} from '../application/review'

type Flight = { result: ReviewResult; run: string; route: string }
const blank = { goal: '', text: '', reference: '' }

export default function M52Panel(props: ModuleProps) {
  return <ReviewDesk key={props.c.id} {...props} />
}

function ReviewDesk(props: ModuleProps) {
  const { c, seed, share } = props
  const [draft, write] = useState<ReviewInput>(() =>
    seed
      ? {
          text: seed.text,
          reference: seed.reference ?? '',
          goal: seed.goal || '',
          authorId: seed.authorId,
        }
      : blank,
  )
  const [parent, setParent] = useState(seed?.parentRun)
  const [terms, setTerms] = useState('')
  const [repair, automate] = useState(true)
  const [person, choose] = useState('')
  const [approval, allow] = useState('')
  const [flight, show] = useState<Flight>()
  const [accepted, accept] = useState(false)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const current = useRef<AbortController | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const input = {
    ...draft,
    required: terms
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
  }
  const reviewers = props.model
    ? available(c).filter(
        (s) =>
          s.id !== input.authorId &&
          profileOf(s).tools.includes('cite_lines') &&
          gateway(s, 'draft_markdown'),
      )
    : []
  const employee = reviewers.find((s) => s.id === person)
  const route = employee ? gateway(employee, 'draft_markdown') : undefined
  const budget = c.duty?.ledger?.limits['']
  const signature = JSON.stringify([
    c.id,
    person,
    employee?.agent,
    employee?.role,
    route?.model,
    route?.destination,
    person ? budget : null,
  ])
  const latest = useRef({ props, signature })
  useLayoutEffect(() => {
    latest.current = { props, signature }
  })
  useLayoutEffect(
    () => () => {
      current.current?.abort()
      current.current = null
    },
    [],
  )
  useLayoutEffect(() => {
    if (flight) top.current?.scrollIntoView?.({ block: 'start' })
  }, [flight])
  const result = flight?.result
  const stale = !!flight && flight.route !== signature
  useLayoutEffect(() => {
    allow('')
  }, [signature])
  const approved = approval === signature
  let block = '',
    checks: string[] = [],
    candidate = ''
  if (!flight) {
    try {
      checks = scope(input)
      if (person) {
        const preview = previewReview(input, repair)
        if (!route) block = '原评审员已不可用，请重新选择。'
        else if (!budget || remaining(c) <= 0) block = '公司调用额度不足，请在秘书简报检查预算。'
        else if (preview.after.pass) candidate = preview.text
      }
    } catch (e) {
      block = (e as Error).message
    }
  }

  function reset() {
    allow('')
    warn('')
    accept(false)
    show(undefined)
  }
  function change(next: ReviewInput, unlink = false) {
    if (current.current) return
    reset()
    write(next)
    if (unlink) {
      setParent(undefined)
      setTerms('')
      choose('')
    }
  }
  function valid() {
    return latest.current.signature === signature && (latest.current.props.canWrite?.() ?? true)
  }
  function record(
    run: string,
    step: string,
    status: 'blocked' | 'failed' | 'done' | 'stopped',
    start = Date.now(),
  ) {
    trace(c.id, { module: 52, run, step, status, start, end: Date.now() })
  }
  async function begin() {
    if (current.current || block || !approved || flight) return
    reset()
    if (!valid()) return warn('本页存档或授权已变化，请先核对本地版本。')
    const run = uid()
    linkTrace(c.id, run, parent)
    const job = (current.current = new AbortController())
    wait(true)
    let since = Date.now()
    try {
      if (person && (!props.model || !route)) throw Error('评审员已不可用。')
      const result = await runReview(input, {
        approved: true,
        repair,
        signal: job.signal,
        current: valid,
        run,
        reviewer: person ? { id: person, model: props.model! } : undefined,
        step: (title, ok) => {
          record(run, title, ok ? 'done' : 'blocked', since)
          since = Date.now()
        },
      })
      job.signal.throwIfAborted()
      if (!valid()) throw Error('资料或权限已变化，本次结果已作废。')
      show({ run, result, route: signature })
    } catch (e) {
      record(run, '评审中断', job.signal.aborted ? 'stopped' : 'failed', since)
      if (job === current.current)
        warn(job.signal.aborted ? '已停止。若模型已收到请求，仍可能计费。' : (e as Error).message)
    } finally {
      if (job === current.current) {
        current.current = null
        wait(false)
      }
    }
  }
  function deliver(download: boolean) {
    if (!flight || stale || !flight.result.ready || !valid())
      return warn('本次评审已过期，请核对后重新评审。')
    try {
      const file = verifiedDelivery(input, flight.result, download ? accepted : true)
      if (!download) {
        accept(true)
        record(flight.run, '人工验收', 'done')
        return
      }
      const a = document.createElement('a')
      const url = URL.createObjectURL(new Blob([file.text], { type: 'text/plain;charset=utf-8' }))
      a.href = url
      a.download = file.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      record(flight.run, '下载交付稿', 'done')
    } catch (e) {
      warn((e as Error).message)
    }
  }
  function returnDraft() {
    if (!flight) return
    record(flight.run, '退回修改', 'done')
    setParent(flight.run)
    change({ ...input, text: flight.result.text })
    top.current?.scrollIntoView?.({ block: 'start' })
  }

  return (
    <div ref={top} className="m52 ws-stack" aria-busy={busy}>
      {!result ? (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <ClipboardCheck size={20} />
            <h3>独立评审</h3>
            <button
              className="ws-btn m52-push"
              disabled={busy}
              onClick={() => change(reviewSample, true)}
            >
              载入开放日示例
            </button>
            <button className="ws-btn" disabled={busy} onClick={() => change(blank, true)}>
              清空
            </button>
          </div>
          <label className="ws-field">
            验收目标
            <input
              aria-label="验收目标"
              disabled={busy}
              maxLength={1200}
              value={draft.goal}
              placeholder="例如，核实余位合计、分工和风险"
              onChange={(e) => change({ ...draft, goal: e.target.value })}
            />
          </label>
          <div className="m52-pages">
            <label className="ws-field">
              核对原文
              <textarea
                aria-label="核对原文"
                disabled={busy}
                maxLength={12000}
                rows={6}
                value={draft.reference}
                placeholder="每行一条事实。行号从 1 开始，空行也占一行。"
                onChange={(e) => change({ ...draft, reference: e.target.value })}
              />
            </label>
            <label className="ws-field">
              拟交付稿
              <textarea
                aria-label="拟交付稿"
                disabled={busy}
                maxLength={12000}
                rows={6}
                value={draft.text}
                placeholder="逐行给出要点、行动或风险，末尾注明出处，如「行动：小林负责复核。〔第 1 行〕」。"
                onChange={(e) => change({ ...draft, text: e.target.value })}
              />
            </label>
          </div>
          <label className="ws-field">
            必核关键词（可选）
            <input
              aria-label="必核关键词"
              value={terms}
              maxLength={360}
              disabled={busy}
              placeholder="输入原文里必须出现的词，用逗号分隔，最多 8 项"
              onChange={(e) => {
                reset()
                setTerms(e.target.value)
              }}
            />
          </label>
          {!!checks.length && (
            <div className="m52-checks">
              <b>本次核对</b>
              {checks.map((label, i) => (
                <span key={i}>{label}</span>
              ))}
            </div>
          )}
          <details className="ws-muted">
            <summary>评分依据和适用范围</summary>
            <p>
              适用于带出处的摘录简报。原文逐条匹配占 40 分，要求覆盖占 30 分，数字一致占 20
              分，分项整理占 10
              分。须四项通过，再由你决定验收。自动识别只覆盖常用目标词，请核对检查项并补充必核关键词。
            </p>
            <p>
              仅自动加总单一单位的场次余位。其他金额或合计只核对原句。开放性表达和资料本身是否可信，请另外判断。
            </p>
          </details>
          <label>
            <input
              type="checkbox"
              aria-label="自动返工"
              checked={repair}
              disabled={busy}
              onChange={(e) => {
                reset()
                automate(e.target.checked)
              }}
            />
            未通过时，按原文自动返工并复验一次
          </label>
          <label className="ws-field">
            评审方式
            <select
              aria-label="评审方式"
              value={person}
              disabled={busy}
              onChange={(e) => {
                reset()
                choose(e.target.value)
              }}
            >
              <option value="">独立核查员 · 本地规则 · 不调用模型</option>
              {reviewers.map((s) => (
                <option key={s.id} value={s.id}>
                  加请 {s.name} 用模型复审
                </option>
              ))}
              {person && !employee && (
                <option value={person} disabled>
                  评审员不可用
                </option>
              )}
            </select>
          </label>
          {person && route ? (
            <div className="m52-route ws-stack">
              <p>
                本地核查通过后，向 {route.destination} 的 {route.model} 最多请求 1
                次，受公司预算限制，可能产生费用。可用 {remaining(c)} 次。
              </p>
              {candidate ? (
                <details>
                  <summary>核对将发送的资料</summary>
                  <p>将以当前员工角色和模型设置提交本次目标、必核关键词、核对原文及以下候选稿。</p>
                  <pre>{candidate}</pre>
                </details>
              ) : (
                <p>本地核查仍有问题，本次不会调用模型。</p>
              )}
            </div>
          ) : !reviewers.length ? (
            <p className="ws-muted">
              配置模型后，可加请有原文核查和模型写稿权限的空闲员工复审。已知作者会被排除。
            </p>
          ) : null}
          {block && <p className="ws-muted">{block}</p>}
          <div className="ws-row">
            <label>
              <input
                aria-label="授权本次评审"
                type="checkbox"
                checked={approved}
                disabled={busy || !!block}
                onChange={(e) => allow(e.target.checked ? signature : '')}
              />
              {person
                ? '已核实评审员未参与撰稿，授权上述资料及本次调用'
                : '已核对材料及范围，授权本次评审'}
            </label>
            {busy ? (
              <button className="ws-btn m52-push" onClick={() => current.current?.abort()}>
                <Square size={15} />
                停止评审
              </button>
            ) : (
              <button
                className="ws-primary m52-push"
                disabled={!approved || !!block}
                onClick={() => void begin()}
              >
                开始评审
                <ArrowRight size={16} />
              </button>
            )}
          </div>
        </section>
      ) : (
        flight && (
          <>
            <section className="m52-score" data-ready={result.ready && !stale} role="status">
              <div>
                <small>本地核查得分</small>
                <div className="m52-number">
                  {result.revisions === 1 && (
                    <>
                      <span>{result.before.score}</span>
                      <ArrowRight size={21} />
                    </>
                  )}
                  {result.after.score}
                  <small>/ 100</small>
                </div>
              </div>
              <div>
                <h3>
                  {stale
                    ? '评审已过期'
                    : accepted
                      ? '已验收'
                      : result.ready
                        ? '等待人工验收'
                        : '需要修改或补料'}
                </h3>
                <p>
                  {result.revisions ? '已按依据返工 1 次并复验' : '保留送审稿'} ·{' '}
                  {result.opinion ? '模型已复审' : '本地核查'}
                </p>
              </div>
            </section>
            <ul className="m52-ratings">
              {result.after.ratings.map((r) => (
                <li key={r.label}>
                  <div>
                    {r.label}
                    <b>
                      {r.points} / {r.max}
                    </b>
                  </div>
                  <progress aria-label={r.label} value={r.points} max={r.max} />
                  <small>{r.detail}</small>
                </li>
              ))}
            </ul>
            <section className="ws-stack ws-card">
              {!!result.after.problems.length && (
                <div className="m52-issues" role="alert">
                  <b>待解决</b>
                  <ul>
                    {result.after.problems.map((problem, i) => (
                      <li key={i}>{problem}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.opinion && (
                <div className="m52-route">
                  <b>
                    {employee?.name} · {result.opinion.decision === 'ok' ? '建议通过' : '要求返工'}
                  </b>
                  <p>{result.opinion.reason}</p>
                </div>
              )}
              <div className="ws-row">
                <ShieldCheck size={18} />
                <h3>{accepted ? '已验收简报' : '核对候选稿'}</h3>
              </div>
              <pre className="m52-copy">{result.text}</pre>
              {result.revisions === 1 && (
                <details>
                  <summary>返工前的稿件与扣分原因</summary>
                  <pre className="m52-copy">{draft.text}</pre>
                  <ul>
                    {result.before.problems.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </details>
              )}
              <details>
                <summary>核对目标、原文与已覆盖要求</summary>
                <p>{input.goal}</p>
                <p>{result.after.coverage.join(' · ')}</p>
                <ol>
                  {input.reference.split(/\r\n?|\n/).map((row, i) => (
                    <li key={i}>{row || '（空行）'}</li>
                  ))}
                </ol>
              </details>
              <p className="ws-muted">
                请核对原意、遗漏和交付范围。验收只影响当前页面。离开前请先下载，稿件不会自动发送或归档。
              </p>
              <div className="ws-row">
                {!accepted && (
                  <button className="ws-btn" onClick={returnDraft}>
                    <Undo2 size={15} />
                    退回修改
                  </button>
                )}
                {accepted && (
                  <button className="ws-btn" onClick={() => change(blank, true)}>
                    <RefreshCcw size={15} />
                    评审新稿
                  </button>
                )}
                <button className="ws-btn" onClick={() => share(47, '执行链路', flight.run)}>
                  查看执行链路
                </button>
                {accepted ? (
                  <button
                    className="ws-primary m52-push"
                    disabled={stale}
                    onClick={() => deliver(true)}
                  >
                    <Download size={16} />
                    下载交付稿
                  </button>
                ) : (
                  <button
                    className="ws-primary m52-push"
                    disabled={stale || !result.ready}
                    onClick={() => deliver(false)}
                  >
                    <Check size={16} />
                    确认验收
                  </button>
                )}
              </div>
            </section>
          </>
        )
      )}
      {error && (
        <p className="ws-alert" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
