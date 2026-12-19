import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Check, History, ListChecks, RotateCcw, Sparkles } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { staffRecord, uid } from '../../../../shared/domain/office/journal'
import { trace, linkTrace } from '../../quality/application/trace'
import {
  activate,
  activeRules,
  eligible,
  evaluate,
  evidence,
  forget,
  kinds,
  preview,
  rules,
  sample,
  switchVersion,
  track,
  type Evidence,
  type Preview,
  type RuleKind,
  type Track,
} from '../../../../shared/domain/knowledge/learning'

const names = (items: RuleKind[]) => items.map((k) => rules[k]).join('、') || '无额外步骤'
const goalLabels = {
  actions: '从原文摘录责任人及行动项',
  risks: '单列风险、隐患和待确认事项',
  citations: '在交付稿尾部建立行号索引',
}
const sourceNames = {
  task: '任务',
  project: '批注',
  recap: '复盘',
  sample: '虚构反馈',
  feedback: '手写反馈',
}

function Comparison({ before, after }: { before: RuleKind[]; after: RuleKind[] }) {
  const old = evaluate(before)
  const next = evaluate(after)
  return (
    <section className="m46-compare ws-stack" aria-label="方案对比">
      <div className="m46-compare-grid">
        <div>
          <small>当前版本</small>
          <b>
            {old.score} / {old.total}
          </b>
          <span>{names(before)}</span>
        </div>
        <ArrowRight size={20} />
        <div>
          <small>候选版本</small>
          <b>
            {next.score} / {next.total}
          </b>
          <span>{names(after)}</span>
        </div>
      </div>
      <p>
        两份虚构材料各检查分工、风险和行号索引。分数是按本范围规则提取后覆盖的检查项数，不能预测真实任务的成功率。
      </p>
      {before.some((k) => !after.includes(k)) && (
        <b>新版本将移除本范围的「{names(before.filter((k) => !after.includes(k)))}」。</b>
      )}
      <details>
        <summary>查看逐项对比</summary>
        {next.rows.map(({ name, kind, detail }, i) => (
          <div className="m46-case" key={name + kind}>
            <strong>
              {name} · {rules[kind]}
            </strong>
            <span>当前　{old.rows[i].detail}</span>
            <span>候选　{detail}</span>
          </div>
        ))}
      </details>
    </section>
  )
}

function Signals({
  data,
  selected,
  choose,
  source,
}: {
  data: Evidence[]
  selected: string[]
  choose: (key: string) => void
  source: (signal: Evidence) => void
}) {
  const [limit, more] = useState(4)
  return (
    <div className="m46-signals">
      {data.slice(0, limit).map((row) => (
        <div key={row.key} className="m46-signal">
          <label>
            <input
              type="checkbox"
              checked={selected.includes(row.key)}
              disabled={selected.length >= 12 && !selected.includes(row.key)}
              onChange={() => choose(row.key)}
            />
            <span>
              <strong>{row.title}</strong>
              <small>
                {row.reason}
                {row.origin.version ? ' · V' + row.origin.version : ''}
              </small>
              <span>{row.excerpt}</span>
            </span>
          </label>
          {row.target && (
            <button className="link" onClick={() => source(row)}>
              回看来源
            </button>
          )}
        </div>
      ))}
      {data.length > limit && (
        <button className="link" onClick={() => more(limit + 8)}>
          查看更多依据（余 {data.length - limit} 条）
        </button>
      )}
    </div>
  )
}

type Review = { row: Track; target: number | 'delete' }
function Evolve(props: ModuleProps) {
  const { c, mutate, canWrite, share } = props
  const [owner, scope] = useState('')
  const [feedback, write] = useState('')
  const [demo, load] = useState(false)
  const [selected, pick] = useState<string[]>([])
  const [staged, show] = useState<Preview>()
  const [approved, confirm] = useState(false)
  const [review, ask] = useState<Review>()
  const [message, info] = useState('')
  const [error, warn] = useState('')
  const [run, restart] = useState(uid)
  const resume = props.seed?.name === '规划复盘' ? props.seed.parentRun : undefined
  const [handoff, lastRun] = useState<string>()
  const summary = useRef<HTMLElement>(null)
  const comparison = useRef<HTMLElement>(null)
  useEffect(() => {
    if (staged) comparison.current?.scrollIntoView?.({ block: 'nearest' })
    else if (message || error || review) summary.current?.scrollIntoView?.({ block: 'start' })
  }, [staged, message, error, review])
  const channels = c.m46?.tracks ?? []
  const available = c.staff.filter((s) => eligible(c, s.id))
  const options = new Set([
    ...available.map((s) => s.id),
    ...channels.filter((t) => t.owner).map((t) => t.owner),
  ])
  const label = (id: string) =>
    id
      ? (staffRecord(c, id)?.name || '员工 ' + id.slice(-6)) +
        (eligible(c, id) ? '' : '（已离岗或权限不足）')
      : '全公司'
  const writable = !owner || eligible(c, owner)
  const row = track(c, owner)
  const current = row?.active ? row.versions[row.active - 1].kinds : []
  const inherited = owner ? activeRules(c).map((r) => r.kind) : []
  const rows = useMemo(() => evidence(c, owner, feedback, demo), [c, owner, feedback, demo])
  const sources = rows.filter((v) => !!v.target)
  const count = new Set(sources.map((s) => s.origin.type + s.origin.id)).size
  function event(step: string, start: number, ok = true) {
    if (resume && selected.some((key) => key.startsWith('feedback-')) && step === '预演规则')
      linkTrace(c.id, run, resume)
    trace(c.id, {
      module: 46,
      run,
      step,
      start,
      end: Date.now(),
      status: ok ? 'done' : 'blocked',
      owner: owner || undefined,
      code: ok ? undefined : '未通过校验',
    })
  }
  function reset() {
    show(undefined)
    ask(undefined)
    confirm(false)
    info('')
    warn('')
  }
  function clear() {
    reset()
    load(false)
    pick([])
    write('')
    restart(uid())
  }
  function change(next: string) {
    clear()
    lastRun(undefined)
    scope(next)
  }
  function simulate() {
    const start = Date.now()
    reset()
    try {
      if (canWrite && !canWrite()) throw Error('当前公司已有其他修改，请重新打开。')
      show(preview(c, { company: c.id, owner, keys: selected, feedback, demo }))
      event('预演规则', start)
    } catch (e) {
      warn((e as Error).message)
      event('预演规则', start, false)
    }
  }
  function apply() {
    if (!staged || !approved) return
    const start = Date.now()
    const ok =
      (!canWrite || canWrite()) &&
      mutate((team) => activate(team, staged, approved), '已启用本机规则')
    event('启用规则', start, ok)
    if (!ok) {
      reset()
      warn('本次未保存。请核对依据和当前页面版本，重新预演。')
      return
    }
    clear()
    lastRun(run)
    info(label(owner) + ' · V' + staged.version + ' 已启用。生成新计划前请勾选要采用的规则。')
  }
  function revise() {
    if (!review) return
    const { row, target } = review
    const start = Date.now()
    const verb = target === 'delete' ? '删除历史' : target === 0 ? '停用规则' : '切换版本'
    const ok =
      (!canWrite || canWrite()) &&
      mutate((team) => {
        if (target === 'delete') forget(team, c.id, row, true)
        else switchVersion(team, c.id, row, target, true)
      }, verb + '成功')
    event(verb, start, ok)
    if (!ok) {
      reset()
      warn('版本或权限已变化，请重新核对。')
      return
    }
    clear()
    lastRun(target === 'delete' || target === 0 ? undefined : run)
    info(
      target === 'delete'
        ? '本范围版本已删除。'
        : target === 0
          ? '本范围规则已停用。'
          : '已启用 V' + target + '。',
    )
    if (target === 'delete' && !writable) scope('')
  }
  function request(value: Review) {
    reset()
    ask(value)
  }
  return (
    <div className="ws-stack m46">
      <section ref={summary} className="ws-stack ws-card m46-current">
        <div className="ws-row">
          <Sparkles size={20} />
          <h3>让下一单少漏一步</h3>
          <select aria-label="规则范围" value={owner} onChange={(e) => change(e.target.value)}>
            <option value="">全公司</option>
            {[...options].map((id) => (
              <option key={id} value={id}>
                仅 {label(id)}
              </option>
            ))}
          </select>
        </div>
        <p>
          从已验收的任务、项目批注和复盘中提炼分工、风险或行号索引。只保存规则类别与来源编号，不改变员工权限，不向模型发送历史材料。
        </p>
        <div className="ws-row">
          <b>{row?.active ? 'V' + row.active + ' · ' + names(current) : '本范围暂无启用的规则'}</b>
          {row?.active ? (
            <button className="ws-btn" onClick={() => request({ row, target: 0 })}>
              停用规则
            </button>
          ) : null}
          {!!current.length && writable && (
            <button
              className="ws-primary"
              onClick={() => share(43, sample.name, sample.text, sample.goal, undefined, handoff)}
            >
              用新任务验证 <ArrowRight size={15} />
            </button>
          )}
        </div>
        {!!current.length && (
          <small>
            「自主规划」中{owner ? '选择 ' + label(owner) + ' 负责，' : ''}
            勾选规则后再生成计划。须另行核对并授权执行。此处只带入虚构的书店材料。
          </small>
        )}
        {!!inherited.length && (
          <small>
            公司规则仍可单独采用，重复项以个人版本为准。公司当前已启用「{names(inherited)}」。
          </small>
        )}
        {message && (
          <p className="m46-note" role="status">
            {message}
          </p>
        )}
        {error && (
          <p className="m46-warning" role="alert">
            {error}
          </p>
        )}
      </section>
      {review && (
        <section aria-label="核对版本操作" className="ws-card ws-stack">
          <h3>
            {label(owner)} ·{' '}
            {review.target === 'delete'
              ? '删除全部版本'
              : review.target === 0
                ? '停用当前规则'
                : '切换到 V' + review.target}
          </h3>
          {typeof review.target === 'number' && review.target > 0 ? (
            <Comparison before={current} after={review.row.versions[review.target - 1].kinds} />
          ) : (
            <p>
              {review.target === 'delete'
                ? '删除后无法恢复，原工作单和复盘仍会保留。'
                : '不再向新计划推荐本范围规则。原来的版本仍可重新启用。'}
            </p>
          )}
          <div className="ws-row">
            <button className="ws-primary" onClick={revise}>
              {review.target === 'delete'
                ? '确认删除'
                : review.target === 0
                  ? '确认停用'
                  : '确认切换版本'}
            </button>
            <button className="ws-btn" onClick={() => ask(undefined)}>
              取消
            </button>
          </div>
        </section>
      )}
      {writable && !review && (
        <section className="ws-card ws-stack" aria-label="提炼依据">
          <div className="ws-row">
            <ListChecks size={18} />
            <h3>选择依据</h3>
            <small>
              匹配 {count} 份历史记录 · 已选 {selected.length}/12 条
            </small>
            <button
              className="ws-btn"
              onClick={() => {
                reset()
                load(!demo)
                pick(
                  demo
                    ? []
                    : evidence(c, owner, '', true)
                        .filter((e) => e.origin.type === 'sample')
                        .map((e) => e.key),
                )
              }}
            >
              {demo ? '移除示例' : '载入反馈示例'}
            </button>
          </div>
          {resume && (
            <p className="m46-note">来自自主规划。未带入交付原文，请写下这一单的改进意见。</p>
          )}
          <label className="ws-field">
            本次反馈 · 仅在当前页面使用
            <textarea
              aria-label="改进反馈"
              rows={2}
              maxLength={500}
              value={feedback}
              placeholder="例如，下次写清负责人和截止时间，保留引用行号。"
              onChange={(e) => {
                reset()
                write(e.target.value)
                pick(selected.filter((key) => !key.startsWith('feedback-')))
              }}
            />
          </label>
          {feedback.trim() && !rows.some((e) => e.origin.type === 'feedback') && (
            <small>未从反馈识别到可执行的改进，请具体说明分工、风险或出处。</small>
          )}
          {!rows.length && (
            <p className="ws-muted">没有匹配的已验收记录。可写下反馈，或载入虚构反馈示例预演。</p>
          )}
          {kinds.map((k) => {
            const list = rows.filter((e) => e.kind === k)
            const hits = list.filter((e) => e.target).length
            if (!list.length) return null
            return (
              <div className="m46-rule" key={k}>
                <div>
                  <strong>{rules[k]}</strong>
                  <p>{goalLabels[k]}</p>
                  {hits > 0 && <small>{hits} 条历史依据</small>}
                </div>
                <Signals
                  data={list}
                  selected={selected}
                  choose={(key) => {
                    reset()
                    pick(
                      selected.includes(key)
                        ? selected.filter((v) => v !== key)
                        : [...selected, key],
                    )
                  }}
                  source={({ target }) =>
                    target && share(26, target.type === 'task' ? '任务编号' : '项目编号', target.id)
                  }
                />
              </div>
            )
          })}
          <div className="ws-row">
            <button className="ws-primary" disabled={!selected.length} onClick={simulate}>
              预演改进
            </button>
            {!!selected.length && (
              <button
                className="ws-btn"
                onClick={() => {
                  reset()
                  pick([])
                }}
              >
                清空选择
              </button>
            )}
            <small>只从勾选的依据生成完整新版本，未选中的旧规则会移除。</small>
          </div>
        </section>
      )}
      {staged && (
        <section ref={comparison} aria-label="预演结果" className="ws-stack ws-card">
          <h3>
            {label(owner)} · 候选 V{staged.version}
          </h3>
          <Comparison before={staged.before} after={staged.after} />
          <details>
            <summary>核对已选的 {staged.signals.length} 条依据</summary>
            {staged.signals.map((s) => (
              <p key={s.key}>
                {rules[s.kind]} · {s.title} · {s.excerpt}
              </p>
            ))}
          </details>
          <label>
            <input
              type="checkbox"
              aria-label="确认启用改进"
              checked={approved}
              onChange={(e) => confirm(e.target.checked)}
            />
            已核对依据及变化，同意在本机为「{label(owner)}」启用 V{staged.version}
          </label>
          <div className="ws-row">
            <button className="ws-primary" disabled={!approved} onClick={apply}>
              <Check size={14} />
              启用新版本
            </button>
            <button className="ws-btn" onClick={reset}>
              取消预演
            </button>
          </div>
        </section>
      )}
      {row && !review && (
        <section className="ws-card ws-stack" aria-label="规则版本">
          <div className="ws-row">
            <History size={17} />
            <h3>规则版本</h3>
            {!row.active && (
              <button className="ws-btn" onClick={() => request({ row, target: 'delete' })}>
                删除本范围历史
              </button>
            )}
          </div>
          {row.versions
            .map((v, i) => (
              <div className="m46-version" key={i}>
                <b>
                  V{i + 1} {row.active === i + 1 ? '· 已启用' : ''}
                </b>
                <div>
                  <span>{names(v.kinds)}</span>
                  <small>
                    {new Date(v.at).toLocaleDateString('zh-CN')} ·{' '}
                    {v.sources
                      .map(
                        (r) =>
                          sourceNames[r.type] +
                          (r.id ? ' ' + r.id.slice(-6) + ' V' + r.version : ''),
                      )
                      .join('、')}
                  </small>
                </div>
                {writable && row.active !== i + 1 && (
                  <button className="ws-btn" onClick={() => request({ row, target: i + 1 })}>
                    <RotateCcw size={14} />
                    启用 V{i + 1}
                  </button>
                )}
              </div>
            ))
            .reverse()}
        </section>
      )}
      <p className="ws-muted">
        规则仅保存在这个浏览器的当前公司，导出和云端快照均不携带。个人范围只对本人负责的新计划有效。切换或停用后，引用旧规则的计划需重新生成，请先下载已有成果。
      </p>
    </div>
  )
}
export default function M46Panel(props: ModuleProps) {
  return <Evolve key={props.c.id} {...props} />
}
