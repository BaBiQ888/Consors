import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, ListFilter, LocateFixed } from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace } from '../../quality/application/trace'
import { trialInput } from '../../../application/pipeline'
import {
  candidates53,
  createCache53,
  defaultBudget53,
  estimate53,
  maxBudget53,
  type Input53,
  type Receipt53,
} from '../application/context'
import type { ModuleProps } from '../../platform/application/workspace'

const cache = createCache53()
function initial(seed: ModuleProps['seed']): Input53 {
  return { name: seed?.name ?? '本次材料.txt', text: seed?.text ?? '', goal: seed?.goal ?? '' }
}

export default function M53Panel(props: ModuleProps) {
  const { c, seed } = props
  return (
    <Desk
      key={JSON.stringify([c.id, seed?.name, seed?.text, seed?.goal, seed?.parentRun])}
      {...props}
    />
  )
}

function Desk({ c, seed, share, canWrite }: ModuleProps) {
  const [input, write] = useState(() => initial(seed))
  const [chosen, choose] = useState('')
  const [budget, setBudget] = useState(String(defaultBudget53))
  const [reuse, setReuse] = useState(true)
  const [receipt, show] = useState<{ ticket: Receipt53; owner: string; run: string }>()
  const [approved, approve] = useState(false)
  const [warning, warn] = useState('')
  const [message, tell] = useState('')
  const [parent, setParent] = useState(seed?.parentRun)
  const source = useRef<HTMLTextAreaElement>(null)
  const preview = useRef<HTMLElement>(null)
  const staff = candidates53(c)
  const owner = chosen || staff[0]?.id || ''
  const person = staff.find((s) => s.id === owner)
  const estimate = input.text.length <= 30000 ? estimate53(input.text) : undefined
  const visible =
    receipt && receipt.owner === owner && cache.valid(c, owner, receipt.ticket)
      ? receipt
      : undefined
  const result = visible?.ticket.result
  function reset() {
    show(undefined)
    approve(false)
    warn('')
    tell('')
  }
  function expire() {
    reset()
    warn('结果已过期或员工权限已变化，请重新压缩并核对。')
  }
  useLayoutEffect(() => {
    cache.refresh(c)
    if (receipt && !visible) expire()
  })
  useLayoutEffect(() => {
    if (!receipt) return
    preview.current?.scrollIntoView?.({ block: 'start' })
    const timer = window.setTimeout(expire, Math.max(0, receipt.ticket.expires - Date.now()))
    return () => window.clearTimeout(timer)
  }, [receipt])
  function edit(change: Partial<Input53>) {
    reset()
    if ('name' in change || 'text' in change) setParent(undefined)
    write({ ...input, ...change })
  }
  function compact() {
    reset()
    const run = uid()
    const start = Date.now()
    try {
      if (canWrite && !canWrite()) throw Error('本页存档已过期，请先核对本地版本。')
      const next = cache.run(c, owner, input, Number(budget), reuse, parent)
      linkTrace(c.id, run, parent)
      trace(c.id, {
        module: 53,
        run,
        owner,
        start,
        end: Date.now(),
        step: next.hit ? '复用上下文' : '压缩上下文',
        status: 'done',
      })
      show({ ticket: next, owner, run })
    } catch (err) {
      trace(c.id, {
        module: 53,
        run,
        owner,
        start,
        end: Date.now(),
        step: '压缩上下文',
        status: 'blocked',
      })
      warn(err instanceof Error ? err.message : '压缩失败，请检查原文和预算。')
    }
  }
  function transfer(target: 48 | 55) {
    if (
      !approved ||
      !visible ||
      !cache.valid(c, owner, visible.ticket) ||
      (canWrite && !canWrite())
    )
      return expire()
    approve(false)
    share(target, input.name, visible.ticket.result.text, input.goal, undefined, visible.run)
  }
  return (
    <div className="m53 ws-stack">
      <section className="ws-stack ws-card">
        <div className="m53-title ws-row">
          <h3>压缩材料</h3>
          <button
            className="ws-btn"
            onClick={() => {
              edit(trialInput)
              setBudget(String(defaultBudget53))
            }}
          >
            载入售后示例
          </button>
        </div>
        <p className="ws-muted">
          按任务目标挑选原句，保留原文顺序。本页只在本机处理，核对后再转交。
        </p>
        <div className="ws-row">
          <label className="ws-field">
            资料名
            <input value={input.name} onChange={(e) => edit({ name: e.target.value })} />
          </label>
          <label className="ws-field">
            摘录员工
            <select
              value={person?.id ?? ''}
              onChange={(e) => {
                reset()
                choose(e.target.value)
              }}
            >
              {!person && (
                <option value="" disabled>
                  选择空闲员工
                </option>
              )}
              {staff.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name} · {s.role}
                </option>
              ))}
            </select>
          </label>
          <label className="ws-field">
            Token 预算（估算）
            <input
              type="number"
              min={1}
              max={maxBudget53}
              step={1}
              value={budget}
              onChange={(e) => {
                reset()
                setBudget(e.target.value)
              }}
            />
          </label>
        </div>
        <label className="ws-field">
          任务目标
          <textarea
            className="m53-goal"
            rows={2}
            value={input.goal}
            placeholder="例如，提取退货期限、退款时间和例外"
            onChange={(e) => edit({ goal: e.target.value })}
          />
        </label>
        <label className="ws-field">
          原文
          <textarea
            ref={source}
            rows={6}
            value={input.text}
            onChange={(e) => edit({ text: e.target.value })}
            placeholder="粘贴原文，最多 30,000 字、600 行。空行计入行号。"
          />
        </label>
        <div className="ws-row m53-actions">
          <button className="ws-primary" disabled={!person} onClick={compact}>
            <ListFilter size={16} />
            压缩上下文
          </button>
          <span className="ws-muted">
            {estimate === undefined ? '原文超出 30,000 字上限' : '原文约 ' + estimate + ' Token'}
          </span>
          <label>
            <input
              type="checkbox"
              checked={reuse}
              onChange={(e) => {
                reset()
                setReuse(e.target.checked)
              }}
            />
            复用本页缓存
          </label>
          <button
            className="ws-btn"
            onClick={() => {
              cache.clear(c.id)
              reset()
              tell('已清除本公司缓存和本次结果，原文仍可编辑。')
            }}
          >
            清除本公司缓存
          </button>
        </div>
        <p className="ws-muted">
          本页缓存仅保留 10
          分钟。同一公司、员工、权限、资料、任务和预算一致时可复用。关闭复用后，本次仅计算。
        </p>
        {!person && <p role="alert">请选择一名具有「私聊摘录」和「原文核查」权限的空闲员工。</p>}
        {warning && <p role="alert">{warning}</p>}
        {message && <p role="status">{message}</p>}
      </section>
      {result && visible && (
        <section ref={preview} className="ws-card ws-stack">
          <div className="ws-row m53-title">
            <h3>压缩结果</h3>
            <strong role="status">
              {visible.ticket.hit ? '缓存命中' : reuse ? '本次计算 · 已缓存' : '本次计算 · 未缓存'}
            </strong>
          </div>
          <div className="m53-count">
            <span>原文</span>
            <meter max={result.before} value={result.before} aria-label="压缩前估算" />
            <b>约 {result.before} Token</b>
            <span>摘录</span>
            <meter max={result.before} value={result.after} aria-label="压缩后估算" />
            <b>约 {result.after} Token</b>
          </div>
          <p>
            实测字符数 {[...input.text].length} → {[...result.text].length}。预计比原文少{' '}
            {result.before - result.after} Token，预算还余 {Number(budget) - result.after}。
          </p>
          <p className="ws-muted">
            只估算正文，未计入目标与模型提示。未调用模型，实际用量和费用由模型服务结算。
          </p>
          {!result.matched && (
            <p role="alert">目标词未命中，已按原文顺序选取能放下的句子。建议改用原文中的关键词。</p>
          )}
          {result.overBudget > 0 && (
            <p role="alert">
              有 {result.overBudget} 句因预算或转交上限未纳入，可能遗漏条件和例外，请核对原文。
            </p>
          )}
          <h4>转交正文</h4>
          <pre className="m53-preview">{result.text}</pre>
          <details open>
            <summary>
              原文依据 · 保留 {result.parts.length} 句 · 去重 {result.duplicates} 句 · 低相关{' '}
              {result.unrelated} 句
            </summary>
            <p className="ws-muted">《{result.source}》 · 行号按本页原文计算。点行号可选中原句。</p>
            <ol className="m53-proof">
              {result.parts.map((p) => (
                <li key={p.start}>
                  <button
                    className="ws-btn"
                    title="在原文中选中该句"
                    onClick={() => {
                      const area = source.current
                      if (!area) return
                      const offset = (i: number) =>
                        input.text.slice(0, i).replace(/\r\n/g, '\n').length
                      area.scrollIntoView?.({ block: 'center' })
                      area.focus()
                      area.setSelectionRange(offset(p.start), offset(p.end))
                    }}
                  >
                    <LocateFixed size={14} />第 {p.line} 行
                  </button>
                  <div>
                    <p>{p.text}</p>
                    <small className="ws-muted">
                      {p.reason} · 约 {p.tokens} Token
                    </small>
                  </div>
                </li>
              ))}
            </ol>
          </details>
          <label>
            <input
              type="checkbox"
              aria-label="核对压缩文本"
              checked={approved}
              onChange={(e) => approve(e.target.checked)}
            />
            已核对压缩文本，同意将资料名、任务目标和上述正文交给所选模块。下游需要重新授权。
          </label>
          <div className="ws-row">
            <button className="ws-primary" disabled={!approved} onClick={() => transfer(55)}>
              转交插件中心
              <ArrowRight size={15} />
            </button>
            <button className="ws-btn" disabled={!approved} onClick={() => transfer(48)}>
              转交模型决策
            </button>
            <button className="ws-btn" onClick={() => share(47, '执行链路', visible.run)}>
              查看执行链路
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
