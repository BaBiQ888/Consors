import { useState } from 'react'
import { ArrowRight, Play, ChevronRight, CircleCheck, CircleAlert, RotateCcw } from 'lucide-react'
import { modules } from '../application/traces'
import type { Seed } from '../../platform/application/workspace'
import { rehearse, tightBudget, type Rehearsal } from '../application/aftercare'
import { defaultBudget53 } from '../../knowledge/application/context'
import { grade57, issueLabels } from '../application/evaluation'
import { trialInput } from '../../../application/pipeline'

const stages = [
  {
    id: 54,
    label: '召回',
    hint: '载入售后示例，召回依据。核对原句后转交上下文引擎。想观察压缩效果，可在演练中勾选「转交全文」。',
  },
  { id: 53, label: '压缩', hint: '按预算压缩上下文，核对日期与例外是否完整，再转交插件中心。' },
  {
    id: 55,
    label: '筛选',
    hint: '载入售后插件并检查权限。确认安装后单次授权，运行插件并转交可视化工作流。',
  },
  {
    id: 56,
    label: '编排',
    hint: '核对画布中的条件和并行分支，授权并运行工作流，把结果转交 Agent 评测。',
  },
  {
    id: 57,
    label: '评测',
    hint: '对照转入的依据核验交付稿。检查预期是否完整，再看执行链路或另行授权基准对比。',
  },
] as const

export function AftercareGuide({ id, seed }: { id: number; seed?: Seed }) {
  return (
    <details className="od-guide">
      <summary>
        <span>{seed?.parentRun ? '已转入材料' : '售后核验指南'}</span>
        <span className="od-route">
          {stages.map((stage, i) => (
            <span key={stage.id} aria-current={stage.id === id ? 'step' : undefined}>
              {i > 0 && <ChevronRight aria-hidden="true" size={12} />}
              {stage.label}
            </span>
          ))}
        </span>
      </summary>
      {seed?.parentRun && (
        <p>
          已接收「{seed.name}」{seed.reference ? '及上一步的核对原文' : ''}
          。请重新核对本次授权范围。
        </p>
      )}
      <p>{stages.find((s) => s.id === id)?.hint}</p>
    </details>
  )
}

function Results({
  result,
  busy,
  run,
}: {
  result: Rehearsal
  busy: boolean
  run: (n: number) => void
}) {
  const [draft, edit] = useState(result.text)
  const grade =
    draft === result.text
      ? result.grade
      : grade57({ reference: trialInput.text, goal: trialInput.goal, text: draft })
  return (
    <div className="ac-result">
      <details>
        <summary>查看手册原文 · 命中第 {result.lines.join('、')} 行</summary>
        <ol>
          {trialInput.text.split('\n').map((line, i) => (
            <li key={i}>{result.lines.includes(i + 1) ? <mark>{line}</mark> : line}</li>
          ))}
        </ol>
      </details>
      <div className="ac-review">
        <div>
          <label htmlFor="ac-draft">试改交付稿，实时核对原句</label>
          <textarea
            id="ac-draft"
            rows={3}
            value={draft}
            maxLength={800}
            onChange={(e) => edit(e.target.value)}
          />
          <div className="ws-row">
            <button className="ws-btn" onClick={() => edit(result.text.replace('7 天', '17 天'))}>
              把 7 天改成 17 天
            </button>
            <button
              className="ws-btn"
              onClick={() => edit(result.text)}
              disabled={draft === result.text}
            >
              <RotateCcw size={14} />
              还原稿件
            </button>
          </div>
        </div>
        <div className="ac-verdict" data-pass={grade.pass} role="status">
          <strong>
            {grade.pass ? <CircleCheck size={17} /> : <CircleAlert size={17} />}
            {grade.pass ? '通过' : '需修正'} · {grade.matched}/{grade.expected.length} 条符合
          </strong>
          {grade.pass ? (
            <p>退货期限、退款时间与刻字例外均保留原句。</p>
          ) : (
            <ul>
              {grade.issues.slice(0, 4).map(({ kind, detail }, i) => (
                <li key={i}>
                  {issueLabels[kind]}
                  {detail && '「' + detail + '」'}
                </li>
              ))}
            </ul>
          )}
          <p>
            本次预算 {result.budget} Token
            {result.omitted > 0 ? '，压缩时有 ' + result.omitted + ' 句超出预算' : ''}。
          </p>
          <button
            className="ws-btn"
            disabled={busy}
            onClick={() => run(result.budget === tightBudget ? defaultBudget53 : tightBudget)}
          >
            {result.budget === tightBudget ? '恢复默认预算重跑' : '降低预算重跑'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function Aftercare({ change }: { change: (id: number) => void }) {
  const [result, setResult] = useState<Rehearsal>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(budget = defaultBudget53) {
    setBusy(true)
    setError('')
    try {
      setResult(await rehearse(trialInput, budget))
    } catch (e) {
      setResult(undefined)
      setError(e instanceof Error ? e.message : '未能完成演练，请重试。')
    } finally {
      setBusy(false)
    }
  }
  const metrics = result && [
    result.lines.length + ' 条依据',
    result.before + ' → ' + result.after + ' 预估 Token',
    result.retained + ' 句保留',
    result.parallel + ' 路并行',
    '初稿 ' + result.grade.matched + '/' + result.grade.expected.length + ' 条',
  ]
  return (
    <section className="ac-home" aria-label="售后核验">
      <div className="ac-lead">
        <div>
          <h3>售后核验</h3>
          <p>从虚构的耳机手册提取退货期限、退款时间和定制例外。演练仅在本页运行。</p>
        </div>
        <div className="ws-row">
          <button className="ws-btn" onClick={() => change(54)}>
            逐步体验 <ArrowRight size={15} />
          </button>
          <button
            className="ws-primary"
            disabled={busy}
            onClick={() => (result ? setResult(undefined) : run())}
          >
            {!result && <Play size={14} fill="currentColor" />}
            {busy ? '核验中…' : result ? '收起结果' : '一键核验'}
          </button>
        </div>
      </div>
      <div className="ac-path" aria-label={result ? '初稿运行结果' : '售后核验步骤'}>
        {stages.map(({ id, label }, i) => (
          <button key={id} aria-label={'打开' + modules[id]} onClick={() => change(id)}>
            <span>
              <b>0{i + 1}</b> {modules[id]}
            </span>
            <small>{metrics?.[i] || label}</small>
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {result && <Results key={result.budget} result={result} busy={busy} run={run} />}
    </section>
  )
}
