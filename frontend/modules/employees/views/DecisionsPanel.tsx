import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, BrainCircuit, Download, FileCheck2, Play, Square } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { gateway } from '../application/pi'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { remaining } from '../../platform/application/duty'
import {
  candidates,
  checkInput,
  maxRounds,
  runDecision,
  sample,
  tools,
  type Decision,
  type Input,
} from '../application/decisions'

const blank: Input = { name: '本次材料.txt', goal: '', text: '' }
function fromSeed(seed: ModuleProps['seed']): Input {
  return seed
    ? { name: seed.name, text: seed.text, goal: seed.goal || '整理关键内容，标注原文行号。' }
    : blank
}
const phase = {
  running: '正在决策',
  done: '待验收',
  failed: '未完成',
  stopped: '已停止',
  blocked: '等待处理',
  paused: '等待授权',
}
function scope(props: ModuleProps, owner: string, engine: Decision['engine']) {
  const { c, model } = props
  const employee = candidates(c, engine).find((s) => s.id === owner)
  if (!employee) return ''
  const route = engine === 'model' && gateway(employee)
  return JSON.stringify([
    c.id,
    owner,
    employee.role,
    employee.name,
    profileOf(employee),
    engine,
    route && !!model,
    route && route.model,
    route && route.destination,
    route && c.duty?.ledger?.limits[''],
  ])
}

export default function M48Panel(props: ModuleProps) {
  return <Desk key={props.c.id} {...props} />
}
function Desk(props: ModuleProps) {
  const { c, seed, model, openBudget, share, navigate } = props
  const [draft, write] = useState(() => fromSeed(seed))
  const [engine, mode] = useState<Decision['engine']>('local')
  const [chosen, pick] = useState('')
  const [rounds, setRounds] = useState(maxRounds)
  const [approval, confirm] = useState('')
  const [view, show] = useState<Decision>()
  const [error, warn] = useState('')
  const [extra, append] = useState('')
  const [bound, bind] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const ctrl = useRef<AbortController | null>(null)
  const current = useRef(props)
  useLayoutEffect(() => {
    current.current = props
  })
  useLayoutEffect(
    () => () => {
      ctrl.current?.abort()
      ctrl.current = null
    },
    [],
  )
  const remote = engine === 'model'
  const pool = candidates(c, engine)
  const owner = chosen || pool[0]?.id || ''
  const staff = pool.find((s) => s.id === owner)
  const route = remote && staff && gateway(staff)
  const key = scope(props, owner, engine)
  const invalid = !!view && key !== bound
  const busy = view?.status === 'running'
  const paused = view?.status === 'paused'
  const done = view?.status === 'done'
  const ready = !view || paused
  const budget = c.duty?.ledger?.limits['']
  const left = remote && budget ? remaining(c) : maxRounds
  const allowance = Math.min(maxRounds - (view?.steps.length ?? 0), rounds, left)
  const signature = JSON.stringify([key, draft, rounds, allowance, view?.id])
  const issue = !staff
    ? '需要一名空闲员工，具备建议分工、私聊摘录和原文核查权限。模型模式还需要模型写稿权限。'
    : remote && (!model || !route)
      ? '未连接该员工的模型。可使用本机规则，或在本机服务版配置模型并核查员工权限。'
      : remote && !budget
        ? '正在等待公司额度同步，请检查秘书简报。'
        : remote && !left
          ? '公司调用额度不足，请在秘书简报调整后重新授权。'
          : ''
  let inputError = ''
  try {
    checkInput(draft)
  } catch (e) {
    inputError = (e as Error).message
  }
  const authorized =
    approval === signature && !invalid && !issue && !inputError && ready && allowance > 0
  function clear() {
    confirm('')
    warn('')
  }
  function edit(next: Input) {
    clear()
    show(undefined)
    append('')
    write(next)
  }
  function top() {
    root.current?.scrollIntoView?.({ block: 'start' })
  }
  function changeMode(next: Decision['engine']) {
    if (next === engine) return
    mode(next)
    pick('')
    setRounds(next === 'model' ? 1 : maxRounds)
    clear()
  }
  function stillValid() {
    return key === scope(current.current, owner, engine) && (current.current.canWrite?.() ?? true)
  }
  async function start() {
    if (!authorized || ctrl.current || !staff) return
    clear()
    const abort = (ctrl.current = new AbortController())
    const parentRun =
      seed?.text === draft.text && seed.name === draft.name ? seed.parentRun : undefined
    bind(key)
    top()
    try {
      const next = await runDecision(draft, {
        approved: true,
        company: c,
        owner,
        engine,
        model: remote ? model : undefined,
        rounds: allowance,
        read: () => current.current.c,
        canWrite: stillValid,
        signal: abort.signal,
        parentRun,
        resume: paused ? view : undefined,
        update: show,
      })
      if (ctrl.current === abort) show(next)
    } catch (e) {
      if (ctrl.current === abort) warn((e as Error).message)
    } finally {
      if (ctrl.current === abort) ctrl.current = null
    }
  }
  function deliver(target?: 51 | 52) {
    if (!view || !done || invalid || !stillValid())
      return warn('授权范围或存档已变化，请重新核对。')
    const name = '决策简报.txt'
    if (target)
      return share(target, name, view.text, draft.goal, undefined, view.id, draft.text, owner)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([view.text], { type: 'text/plain;charset=utf-8' }))
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <div className="m48 ws-stack" ref={root} aria-busy={busy}>
      <div className="ws-row m48-head">
        <BrainCircuit size={21} />
        <h3>{view ? phase[view.status] : '让员工按目标选择下一步'}</h3>
        <span>{remote ? '模型决策 · 可能计费' : '本机规则 · 无模型调用'}</span>
      </div>
      {!view && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <button className="ws-btn" aria-pressed={!remote} onClick={() => changeMode('local')}>
              本机规则
            </button>
            <button className="ws-btn" aria-pressed={remote} onClick={() => changeMode('model')}>
              由模型决策
            </button>
            <button
              className="ws-btn"
              onClick={() => {
                changeMode('local')
                edit({ ...sample })
              }}
            >
              载入开放日示例
            </button>
            <button
              className="ws-btn"
              onClick={() => {
                changeMode('local')
                edit({ ...sample, text: sample.text.split('\n').slice(0, 3).join('\n') })
              }}
            >
              试试缺少风险
            </button>
          </div>
          <label className="ws-field">
            这次要交付什么
            <input
              aria-label="决策目标"
              value={draft.goal}
              maxLength={300}
              placeholder="核算余位合计，列出行动分工和风险。"
              onChange={(e) => edit({ ...draft, goal: e.target.value })}
            />
          </label>
          <div className="ws-row">
            <label className="ws-field">
              决策员工
              <select
                aria-label="决策员工"
                value={owner}
                onChange={(e) => {
                  pick(e.target.value)
                  clear()
                }}
              >
                {!staff && <option value="">请重新选择</option>}
                {pool.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.role}
                  </option>
                ))}
              </select>
            </label>
            <label className="ws-field">
              资料名
              <input
                aria-label="决策资料名"
                value={draft.name}
                maxLength={150}
                onChange={(e) => edit({ ...draft, name: e.target.value })}
              />
            </label>
          </div>
          <label className="ws-field">
            本次原文 · {draft.text.length} / 12,000 字
            <textarea
              rows={5}
              aria-label="决策原文"
              maxLength={12000}
              value={draft.text}
              placeholder="粘贴本次可用的材料，保留换行。需要求和时，每行提供一个同单位的非负整数。"
              onChange={(e) => edit({ ...draft, text: e.target.value })}
            />
          </label>
          {inputError && draft.text && (
            <p role="alert" className="m48-alert">
              {inputError}
            </p>
          )}
        </section>
      )}
      {view && !invalid && (
        <>
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <b>{draft.goal}</b>
              <small className="ws-muted">
                {staff?.name} · 已完成 {view.steps.length} 轮
                {remote && ' · 已提交 ' + view.calls + ' 次模型请求'}
              </small>
            </div>
            <details>
              <summary>{draft.name} · 核对原文行号</summary>
              <ol className="m48-source">
                {draft.text.split(/\r\n?|\n/).map((row, i) => (
                  <li key={i}>{row || ' '}</li>
                ))}
              </ol>
            </details>
            {!!view.steps.length && (
              <ol className="m48-steps" aria-label="决策步骤">
                {view.steps.map((step, i) => (
                  <li key={i}>
                    <span>{i + 1}</span>
                    <div>
                      <div className="ws-row">
                        <b>{tools[step.tool]}</b>
                        {step.changed && <small>已调整计划</small>}
                        <span>{step.summary}</span>
                      </div>
                      {step.plan.length > 1 && (
                        <p className="ws-muted">
                          后续预计　
                          {step.plan
                            .slice(1)
                            .map((tool) => tools[tool])
                            .join(' → ')}
                        </p>
                      )}
                      {step.lines.length > 0 && (
                        <small className="ws-muted">依据　第 {step.lines.join('、')} 行</small>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <div className="ws-row">
              <p
                role="status"
                className={
                  view.status === 'blocked' || view.status === 'failed' ? 'm48-alert' : 'ws-muted'
                }
              >
                {view.message}
              </p>
              {busy && (
                <button className="ws-btn" onClick={() => ctrl.current?.abort()}>
                  <Square size={13} />
                  停止决策
                </button>
              )}
            </div>
            {view.status === 'blocked' &&
              view.steps.at(-1)?.tool === 'ask' &&
              view.steps.at(-1)?.need !== 'conflict' && (
                <div className="ws-stack">
                  <label className="ws-field">
                    补充原文
                    <textarea
                      rows={2}
                      aria-label="补充决策材料"
                      maxLength={Math.max(0, 11999 - draft.text.length)}
                      value={extra}
                      placeholder="例如，场地消防检查尚未确认，存在延期风险。"
                      onChange={(e) => append(e.target.value)}
                    />
                  </label>
                  <div>
                    <button
                      className="ws-btn"
                      disabled={!extra.trim()}
                      onClick={() => {
                        edit({ ...draft, text: draft.text + '\n' + extra })
                        top()
                      }}
                    >
                      追加并重新核对
                    </button>
                  </div>
                </div>
              )}
          </section>
          {done && (
            <article className="ws-card ws-stack m48-result">
              <div className="ws-row">
                <FileCheck2 size={17} />
                <h3>决策简报</h3>
              </div>
              <pre>{view.text}</pre>
              <div className="ws-row">
                <button className="ws-primary" onClick={() => deliver(51)}>
                  转交团队通信 <ArrowRight size={15} />
                </button>
                <button className="ws-btn" onClick={() => deliver(52)}>
                  转交质量评估
                </button>
                <button className="ws-btn" onClick={() => deliver()}>
                  <Download size={15} />
                  下载简报
                </button>
              </div>
              <small className="ws-muted">
                转交包含目标、简报、完整核对原文和执笔员工编号。接收方需另行授权。
              </small>
            </article>
          )}
        </>
      )}
      {ready && !invalid && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <b>本次授权</b>
            <label>
              最多{' '}
              <select
                aria-label="决策轮数"
                value={rounds}
                onChange={(e) => {
                  setRounds(Number(e.target.value))
                  clear()
                }}
              >
                {Array.from({ length: maxRounds }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1} 轮
                  </option>
                ))}
              </select>
            </label>
            {remote && (
              <button className="ws-btn" onClick={openBudget}>
                查看额度
              </button>
            )}
          </div>
          <p className="ws-muted">
            每轮仅执行当前计划的第一步，再按结果调整。可用工具为查找原文、同单位整数求和、逐行摘录、请求补料和核对交付。整单最多
            8 轮。
          </p>
          {remote && route && staff && (
            <div className="m48-notice">
              <b>
                {route.model} · {route.destination}
              </b>
              <p>
                每轮最多提交 1
                次，向所选模型发送员工职位和工作说明、目标、编号原文以及已有步骤。请先移除不宜外发的内容。公司剩余{' '}
                {budget ? left : '待同步'} 次。
              </p>
              <details>
                <summary>核对员工工作说明</summary>
                <p>{profileOf(staff).system || '无附加说明'}</p>
              </details>
            </div>
          )}
          {issue ? (
            <div className="ws-row">
              <p role="alert" className="m48-alert">
                {issue}
              </p>
              {remote && (
                <button className="ws-btn" onClick={() => navigate?.(30)}>
                  检查模型配置
                </button>
              )}
            </div>
          ) : (
            <div className="ws-row m48-grant">
              <label>
                <input
                  type="checkbox"
                  aria-label="授权本次决策"
                  disabled={!!inputError}
                  checked={authorized}
                  onChange={(e) => confirm(e.target.checked ? signature : '')}
                />
                已核对本次范围，授权{remote ? '该模型' : '本机规则'}执行至多 {allowance} 轮
              </label>
              <button className="ws-primary" onClick={start} disabled={!authorized}>
                <Play size={14} />
                {paused ? '继续决策' : '开始决策'}
              </button>
            </div>
          )}
        </section>
      )}
      {invalid && (
        <p role="alert" className="m48-alert">
          决策员工、模型或授权范围已变化，请重新核对材料。
        </p>
      )}
      {error && (
        <p role="alert" className="m48-alert">
          {error}
        </p>
      )}
      {view && !busy && (
        <div className="ws-row">
          <button
            className="ws-btn"
            onClick={() => {
              edit(draft)
              top()
            }}
          >
            修改目标或材料
          </button>
          <button className="ws-btn" onClick={() => share(47, '执行链路', view.id)}>
            查看执行链路
          </button>
          <button
            className="ws-btn"
            onClick={() => {
              edit(blank)
              top()
            }}
          >
            清空本单
          </button>
        </div>
      )}
      <small className="ws-muted">
        本机规则按关键词和行号处理材料。模型模式通过本机服务逐轮申请额度。离开模块会停止执行，已发出的请求可能产生费用，请先保存需要的简报。
      </small>
    </div>
  )
}
