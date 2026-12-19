import { verifyTotals } from '../../../infrastructure/transport/execution'
import { hasLocalService, localApproval } from '../../../infrastructure/transport/http'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Calculator, ArrowRight } from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace } from '../../quality/application/trace'
import { columns, recipeExample, totals, report } from '../../../../shared/domain/tools/recipe'
import type { ModuleProps } from '../../platform/application/workspace'

export default function Recipes({ c, seed, share, canWrite }: ModuleProps) {
  const local = hasLocalService()
  const [text, write] = useState(seed?.text ?? recipeExample)
  const [index, pick] = useState(-1)
  const [dual, setDual] = useState(local)
  const [approval, setApproval] = useState<(() => boolean) | undefined>()
  const approved = !!approval && (!dual || approval())
  function consent(value: boolean) {
    setApproval(value ? () => localApproval() : undefined)
  }
  const [error, warn] = useState('')
  const [result, setResult] = useState<{ body: string; run: string }>()
  const [busy, wait] = useState(false)
  const current = useRef<AbortController | undefined>(undefined)
  const [open, toggle] = useState(!!seed?.name.toLowerCase().endsWith('.csv'))
  useEffect(() => () => current.current?.abort(), [])
  const { choices, problem } = useMemo(() => {
    try {
      return { choices: columns(text), problem: '' }
    } catch (e) {
      return { choices: [], problem: (e as Error).message }
    }
  }, [text])
  const column = choices.find((x) => x.index === index) ?? choices.at(-1)
  function reset() {
    consent(false)
    warn('')
    setResult(undefined)
  }
  async function compute() {
    if (!column || !approved || current.current) return
    const controller = new AbortController()
    current.current = controller
    reset()
    wait(true)
    const values = column.values,
      run = uid()
    if (text === seed?.text) linkTrace(c.id, run, seed.parentRun)
    const event = {
      run,
      module: 44 as const,
      step: dual ? '双引擎核算' : '浏览器汇总',
      start: Date.now(),
    }
    const id = trace(c.id, { ...event, status: 'running' })
    try {
      if (canWrite && !canWrite()) throw Error('请核对当前公司版本后重试。')
      const expected = totals(values)
      if (dual) {
        if (!approval?.()) throw Error('服务配置已更新，请刷新后重新授权。')
        const data = await verifyTotals(values, controller.signal)
        if (
          ![data.node, data.python].every(
            (row) =>
              Array.isArray(row) && row.length === 4 && expected.every((n, i) => n === row[i]),
          )
        )
          throw Error('数字核对不一致，请重新检查原始数据。')
      }
      controller.signal.throwIfAborted()
      if (canWrite && !canWrite()) throw Error('本机存档有更新，请重新核对后运行。')
      setResult({ body: report(column.name, expected, dual), run })
      trace(c.id, { ...event, id, status: 'done', end: Date.now() })
    } catch (e) {
      const stop = controller.signal.aborted
      trace(c.id, {
        ...event,
        id,
        status: stop ? 'stopped' : 'failed',
        end: Date.now(),
        code: stop ? '用户停止' : '未完成核对',
      })
      warn(stop ? '已停止。' : (e as Error).message)
    } finally {
      current.current = undefined
      wait(false)
    }
  }
  return (
    <details className="ws-card recipe" open={open} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        <Calculator size={17} />
        内置程序 · 表格汇总{' '}
        <small>{local ? '可用本机 Python 和 Node.js 核对' : '浏览器离线可用'}</small>
      </summary>
      <div className="ws-stack">
        <p>核对 CSV 中某一列的合计与范围。这里仅运行固定统计程序，下方自定义程序的代码不会传入。</p>
        <label className="ws-field">
          CSV 数据
          <textarea
            rows={4}
            aria-label="内置程序表格"
            disabled={busy}
            maxLength={30000}
            value={text}
            onChange={(e) => {
              reset()
              pick(-1)
              write(e.target.value)
            }}
          />
        </label>
        <div className="ws-row">
          <button
            className="ws-btn"
            disabled={busy}
            onClick={() => {
              reset()
              pick(-1)
              write(recipeExample)
            }}
          >
            载入余位示例
          </button>
          {column && (
            <label>
              统计列{' '}
              <select
                aria-label="统计列"
                value={column.index}
                disabled={busy}
                onChange={(e) => {
                  reset()
                  pick(Number(e.target.value))
                }}
              >
                {choices.map((x) => (
                  <option key={x.index} value={x.index}>
                    {x.index + 1} · {x.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {local && (
            <label>
              运行方式{' '}
              <select
                aria-label="统计运行方式"
                value={dual ? 'pair' : 'browser'}
                disabled={busy}
                onChange={(e) => {
                  reset()
                  setDual(e.target.value === 'pair')
                }}
              >
                <option value="pair">本机 Python + Node.js</option>
                <option value="browser">仅在浏览器计算</option>
              </select>
            </label>
          )}
        </div>
        {problem ? (
          <p role="alert">{problem}</p>
        ) : (
          column && (
            <>
              <p className="recipe-values">
                {dual
                  ? '仅将以下整数交给本机服务，两个内置程序分别计算。'
                  : '以下整数仅在本页计算。'}
                {column.values.join('、')}
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={approved}
                  disabled={busy}
                  aria-label="核对数字列"
                  onChange={(e) => consent(e.target.checked)}
                />{' '}
                已核对这列数字，授权本次统计
              </label>
              <div className="ws-row">
                {busy ? (
                  <button className="ws-btn" onClick={() => current.current?.abort()}>
                    停止统计
                  </button>
                ) : (
                  <button className="ws-primary" disabled={!approved} onClick={compute}>
                    运行统计
                  </button>
                )}
              </div>
            </>
          )
        )}
        {error && <p role="alert">{error}</p>}
        {result && (
          <div className="recipe-result ws-stack">
            <pre>{result.body}</pre>
            <div className="ws-row">
              <button
                className="ws-primary"
                onClick={() =>
                  share(
                    43,
                    '表格汇总.txt',
                    result.body,
                    '提取关键数字与要点，保留原文行号。',
                    undefined,
                    result.run,
                  )
                }
              >
                用汇总结果规划
                <ArrowRight size={15} />
              </button>
              <button className="ws-btn" onClick={() => share(47, '执行链路', result.run)}>
                查看统计链路
              </button>
            </div>
          </div>
        )}
      </div>
    </details>
  )
}
