import { useLayoutEffect, useRef, useState } from 'react'
import { Download, Play, Plus, Square } from 'lucide-react'
import { profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import { remaining, type Receipt } from '../../platform/application/duty'
import { uid } from '../../../../shared/domain/office/journal'
import { money } from '../../../../shared/domain/organization/finance'
import { gateway } from '../../employees/application/pi'
import { trialInput } from '../../../application/pipeline'
import { available } from '../../../../shared/domain/employees/plan'
import { linkTrace, trace } from '../application/trace'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  compare57,
  defaultSuite57,
  export57,
  faults57,
  grade57,
  issueLabels,
  limits57,
  suggest57,
  summarize57,
  validate57,
  type Grade57,
  type Result57,
  type Strategy57,
  type Task57,
} from '../application/evaluation'

const sides = [0, 1] as const
const plans = { lead: '本地 · 首两句', match: '本地 · 目标检索' }
const status = { done: '对比完成', failed: '执行失败', stopped: '已停止', blocked: '已阻止' }
const duration = (ms: number) => (ms < 0.01 ? '< 0.01 ms' : ms.toFixed(ms < 1 ? 2 : 0) + ' ms')
const expectedLines = (s: string) =>
  s
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean)
type Editable = Omit<Task57, 'expected'> & { expected: string }
const benchmark = () => defaultSuite57().map((t) => ({ ...t, expected: t.expected.join('\n') }))
function initial(seed: ModuleProps['seed']) {
  const first = benchmark()[0]
  const goal = seed ? seed.goal?.trim() || '提取关键数字、条件与例外，保留原句。' : first.goal
  const reference = seed ? (seed.reference ?? '') : first.reference
  return {
    goal,
    reference,
    text: seed ? seed.text : suggest57(reference, goal).join('\n'),
    expected: suggest57(reference, goal).join('\n'),
  }
}
function engines({ c, model }: ModuleProps) {
  const choices = Object.entries(plans).map(([key, label]) => ({ key, label, signature: key }))
  if (model)
    for (const s of available(c)) {
      const route = gateway(s, 'draft_markdown')
      if (!route) continue
      try {
        validateAccess(profileOf(s), 'private', 'model')
      } catch {
        continue
      }
      choices.push({
        key: 'model/' + s.id,
        label: s.name + ' · ' + route.model + ' → ' + route.destination,
        signature: JSON.stringify([
          s.id,
          s.role,
          s.name,
          profileOf(s),
          route.model,
          route.destination,
          route.routes.find((r) => r.alias === route.model),
          c.duty?.ledger?.limits[''],
        ]),
      })
    }
  return choices
}
const strategy = (key: string): Strategy57 =>
  key === 'lead' || key === 'match' ? { kind: key } : { kind: 'model', owner: key.slice(6) }
function signature(props: ModuleProps, keys: string[], choices = engines(props)) {
  return JSON.stringify([
    props.c.id,
    ...keys.map((key) => choices.find((o) => o.key === key)?.signature),
  ])
}

function Evidence({ grade }: { grade: Grade57 }) {
  return (
    <div className="m57-grade" data-pass={grade.pass}>
      <b>
        {grade.pass ? '通过' : '未通过'} · {grade.score} 分
      </b>
      <span>
        {' '}
        命中 {grade.matched} / {grade.expected.length} 条预期
      </span>
      {grade.issues.length > 0 && (
        <ul>
          {grade.issues.map((item, i) => (
            <li key={i}>
              {issueLabels[item.kind]}
              {item.detail && ' · ' + item.detail}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
function Comparison({
  result,
  tasks,
  labels,
  jobs,
}: {
  result: Result57
  tasks: Task57[]
  labels: string[]
  jobs: Receipt[]
}) {
  const [failedOnly, filter] = useState(false)
  const failures = result.rows.filter((r) => !r.grade?.pass)
  return (
    <>
      <div role="status" className="ws-row">
        <h3>{status[result.status]}</h3>
        <span>
          {result.rows.length} / {result.total} 项 · 总耗时 {duration(result.ms)}
        </span>
      </div>
      <div className="m57-cols">
        {sides.map((side) => {
          const s = summarize57(result, side, jobs)
          return (
            <div className="m57-stat" key={side}>
              <b>
                {side ? 'B' : 'A'} · {labels[side]}
              </b>
              <strong>{s.rate === null ? '—' : s.rate + '%'}</strong>
              <span>
                成功率 · {s.passed} / {s.count} 项通过
              </span>
              <span>平均耗时 {s.averageMs === null ? '—' : duration(s.averageMs)}</span>
              <span>
                Token 入 / 出 · {s.sent ? (s.input ?? '未知') + ' / ' + (s.output ?? '未知') : '—'}
              </span>
              <span>
                成本 ·{' '}
                {!s.sent
                  ? '未调用模型'
                  : s.actual !== null
                    ? '实付 ' + money(s.actual)
                    : s.estimate !== null
                      ? '预估 ' + money(s.estimate)
                      : '待核对'}
              </span>
            </div>
          )
        })}
      </div>
      <p className="ws-muted">
        按已记录的任务计算，未启动的任务不计入。
        {result.rows.some((r) => r.sent) &&
          '用量和费用取自该批次的模型回执，信息不全时请核对秘书简报。'}
      </p>
      <label>
        <input type="checkbox" checked={failedOnly} onChange={(e) => filter(e.target.checked)} />
        只看失败项（{failures.length}）
      </label>
      {(failedOnly ? failures : result.rows).map((r) => (
        <details className="m57-row" key={r.side + '-' + r.index} open={!r.grade?.pass}>
          <summary>
            {r.side ? 'B' : 'A'} · {tasks[r.index].name} ·{' '}
            {r.grade ? (r.grade.pass ? '通过' : '未通过') + ' ' + r.grade.score + ' 分' : '未交付'}{' '}
            · {duration(r.ms)}
          </summary>
          {r.fault && <div className="ws-alert">{faults57[r.fault]}</div>}
          {r.grade && <Evidence grade={r.grade} />}
          {r.text && <pre>{r.text}</pre>}
        </details>
      ))}
    </>
  )
}

export default function M57Panel(props: ModuleProps) {
  return <Desk key={props.c.id} {...props} />
}
function Desk(props: ModuleProps) {
  const { c, seed, share, openBudget } = props
  const [batch, setBatch] = useState(!seed)
  const [review, edit] = useState(() => initial(seed))
  const [cases, setCases] = useState(benchmark)
  const [selected, select] = useState(0)
  const [expanded, expand] = useState(false)
  const [keys, choose] = useState(['lead', 'match'])
  const [approval, approve] = useState('')
  const [error, message] = useState('')
  const [single, show] = useState<{ grade: Grade57; run: string }>()
  const [finished, report] = useState<{ result: Result57; labels: string[] }>()
  const [progress, update] = useState<number>()
  const busy = progress !== undefined
  const ctrl = useRef<AbortController | null>(null)
  const latest = useRef(props)
  const target = useRef<HTMLDivElement>(null)
  const tasks = cases.map((t) => ({ ...t, expected: expectedLines(t.expected) }))
  const choices = engines(props)
  const scope = signature(props, keys, choices)
  const planned = keys.filter((k) => k.startsWith('model/')).length * tasks.length
  const left = remaining(c)
  const allowed = approval === scope
  const task = cases[selected]
  const invalid =
    validate57(tasks) ||
    (keys[0] === keys[1]
      ? '请选择两种不同的策略或员工。'
      : keys.some((k) => !choices.some((o) => o.key === k))
        ? '所选员工或模型不可用，请重新选择。'
        : planned > left
          ? faults57.budget
          : '')
  const run = batch ? finished?.result.run : single?.run
  useLayoutEffect(() => {
    latest.current = props
  })
  useLayoutEffect(
    () => () => {
      ctrl.current?.abort()
      ctrl.current = null
    },
    [],
  )
  useLayoutEffect(() => {
    approve('')
  }, [scope])
  useLayoutEffect(() => {
    if (run) target.current?.scrollIntoView?.({ block: 'nearest' })
  }, [run])
  function reset() {
    approve('')
    message('')
    show(undefined)
    report(undefined)
  }
  function change(partial: Partial<typeof review>) {
    reset()
    edit({ ...review, ...partial })
  }
  function revise(partial: Partial<Editable>) {
    reset()
    setCases(cases.map((t, i) => (i === selected ? { ...t, ...partial } : t)))
  }
  function verify() {
    reset()
    if (
      !review.reference.trim() ||
      !review.goal.trim() ||
      review.goal.length > 2000 ||
      review.reference.length > limits57.reference ||
      review.text.length > limits57.reference
    )
      return message('请填写目标与原文。目标限 2000 字，原文和交付稿各限 30000 字。')
    const expected = expectedLines(review.expected)
    if (expected.length > limits57.expected) return message('请将预期限制在 30 条以内。')
    const run = uid(),
      start = Date.now()
    if (seed && review.text === seed.text) linkTrace(c.id, run, seed.parentRun)
    const grade = grade57({ ...review, expected })
    trace(c.id, {
      module: 57,
      run,
      step: '核验交付稿',
      status: grade.pass ? 'done' : 'failed',
      start,
      end: Date.now(),
    })
    show({ grade, run })
  }
  async function start() {
    if (ctrl.current || invalid || !allowed) return
    const controller = new AbortController()
    ctrl.current = controller
    const labels = keys.map((k) => choices.find((o) => o.key === k)!.label)
    reset()
    update(0)
    const stamp = Date.now()
    try {
      const result = await compare57(tasks, {
        approved: true,
        signal: controller.signal,
        strategies: [strategy(keys[0]), strategy(keys[1])],
        model: props.model,
        maxCalls: Math.min(left, planned),
        budget: () => remaining(latest.current.c),
        allowed: () =>
          signature(latest.current, keys) === scope &&
          (!planned || latest.current.canWrite?.() !== false),
        progress: (count) => {
          if (ctrl.current === controller) update(count)
        },
      })
      trace(c.id, {
        module: 57,
        run: result.run,
        step: '批量评测',
        start: stamp,
        end: Date.now(),
        status: result.status,
      })
      if (ctrl.current === controller) report({ result, labels })
    } catch {
      if (ctrl.current === controller) message('无法启动评测，请核对任务和权限后重试。')
    } finally {
      if (ctrl.current === controller) {
        ctrl.current = null
        update(undefined)
      }
    }
  }
  function download() {
    const value = batch ? finished?.result : single?.grade
    if (!value) return
    try {
      const data = JSON.stringify(export57(value, c.duty?.ledger?.jobs), null, 2)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
      a.download = 'consors-evaluation.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    } catch {
      message('下载失败，请检查浏览器权限。')
    }
  }
  return (
    <div className="m57 ws-stack">
      <div className="ws-row">
        <button
          className="ws-btn"
          aria-pressed={!batch}
          disabled={busy}
          onClick={() => {
            if (batch) {
              reset()
              setBatch(false)
            }
          }}
        >
          核验现有稿件
        </button>
        <button
          className="ws-btn"
          aria-pressed={batch}
          disabled={busy}
          onClick={() => {
            if (!batch) {
              reset()
              setBatch(true)
            }
          }}
        >
          批量评测
        </button>
        <button
          className="ws-btn m57-end"
          disabled={busy}
          onClick={() => {
            reset()
            setCases(benchmark())
            select(0)
            setBatch(true)
          }}
        >
          载入售后基准
        </button>
      </div>
      {!batch ? (
        <section className="ws-card ws-stack">
          <h3>{seed ? seed.name : '青禾耳机售后 · 试用稿'}</h3>
          <p className="ws-muted">
            核验完整原句、数字与例外。改写或额外说明会标为待核对。仅在本机运行。
          </p>
          {seed && (
            <div className="ws-row">
              <span className="ws-muted">
                这里的参考材料来自上一步输入，可能已经遗漏原文。可粘贴完整原文，再重新提取预期。
              </span>
              {seed.name === trialInput.name && (
                <button
                  className="ws-btn"
                  onClick={() =>
                    change({
                      reference: trialInput.text,
                      expected: suggest57(trialInput.text, review.goal).join('\n'),
                    })
                  }
                >
                  对照演练全文
                </button>
              )}
            </div>
          )}
          <label className="ws-field">
            目标
            <input
              value={review.goal}
              maxLength={2000}
              onChange={(e) => change({ goal: e.target.value })}
            />
          </label>
          <div className="m57-cols">
            <label className="ws-field">
              原始输入
              <textarea
                aria-label="原始输入"
                rows={6}
                value={review.reference}
                maxLength={limits57.reference}
                onChange={(e) => change({ reference: e.target.value })}
              />
            </label>
            <label className="ws-field">
              交付稿
              <textarea
                aria-label="交付稿"
                rows={6}
                value={review.text}
                maxLength={limits57.reference}
                onChange={(e) => change({ text: e.target.value })}
              />
            </label>
          </div>
          <label className="ws-field">
            预期原文 · 每行一条，留空自动提取
            <textarea
              value={review.expected}
              maxLength={limits57.reference}
              onChange={(e) => change({ expected: e.target.value })}
            />
          </label>
          <div className="ws-row">
            <button className="ws-primary" onClick={verify}>
              核验交付稿
            </button>
            <button
              className="ws-btn"
              onClick={() =>
                change({ expected: suggest57(review.reference, review.goal).join('\n') })
              }
            >
              重新提取预期
            </button>
            <button className="ws-btn" onClick={() => change(initial(seed))}>
              恢复初稿
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="ws-card ws-stack">
            <div className="ws-row">
              <h3>
                基准任务 · {tasks.length} / {limits57.cases}
              </h3>
              <button
                className="ws-btn m57-end"
                disabled={busy || tasks.length >= limits57.cases}
                onClick={() => {
                  reset()
                  expand(true)
                  select(tasks.length)
                  setCases([
                    ...cases,
                    { name: '新任务 ' + (cases.length + 1), reference: '', goal: '', expected: '' },
                  ])
                }}
              >
                <Plus size={14} /> 添加任务
              </button>
              <button
                className="ws-btn"
                disabled={busy || tasks.length === 1}
                onClick={() => {
                  reset()
                  setCases(cases.filter((_, i) => i !== selected))
                  select(Math.max(0, selected - 1))
                }}
              >
                移除所选
              </button>
            </div>
            <div className="ws-row">
              {tasks.map((t, i) => (
                <button
                  key={i}
                  className="ws-btn"
                  aria-pressed={selected === i}
                  onClick={() => select(i)}
                >
                  {i + 1} · {t.name || '未命名'}
                </button>
              ))}
            </div>
            <details open={expanded} onToggle={(event) => expand(event.currentTarget.open)}>
              <summary>编辑任务与预期 · {task.name}</summary>
              <div className="ws-stack">
                <label className="ws-field">
                  任务名
                  <input
                    disabled={busy}
                    value={task.name}
                    maxLength={100}
                    onChange={(e) => revise({ name: e.target.value })}
                  />
                </label>
                <label className="ws-field">
                  任务目标
                  <input
                    disabled={busy}
                    value={task.goal}
                    maxLength={limits57.goal}
                    onChange={(e) => revise({ goal: e.target.value })}
                  />
                </label>
                <div className="m57-cols">
                  <label className="ws-field">
                    任务原文
                    <textarea
                      disabled={busy}
                      rows={6}
                      maxLength={limits57.reference}
                      value={task.reference}
                      onChange={(e) => revise({ reference: e.target.value })}
                    />
                  </label>
                  <label className="ws-field">
                    预期原文 · 每行一条
                    <textarea
                      disabled={busy}
                      rows={6}
                      maxLength={limits57.reference}
                      value={task.expected}
                      onChange={(e) => revise({ expected: e.target.value })}
                    />
                  </label>
                </div>
              </div>
            </details>
          </section>
          <section className="ws-card ws-stack">
            <div className="m57-cols">
              {sides.map((side) => (
                <label className="ws-field" key={side}>
                  策略 {side ? 'B' : 'A'}
                  <select
                    aria-label={side ? '策略 B' : '策略 A'}
                    value={keys[side]}
                    disabled={busy}
                    onChange={(e) => {
                      reset()
                      choose(keys.map((k, i) => (side === i ? e.target.value : k)))
                    }}
                  >
                    {choices.map((o) => (
                      <option value={o.key} key={o.key}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p className="ws-muted">
              首两句按顺序摘录，目标检索按相邻字词匹配，最多取 6
              句。两边都要覆盖全部预期，且只能摘录原文完整句子。
            </p>
            {planned ? (
              <div className="ws-alert">
                将向所选模型发送各任务的目标与原文，最多 {planned} 次，剩余 {left}{' '}
                次。可能产生费用，受公司预算限制。
                <button className="link" onClick={openBudget}>
                  查看预算
                </button>
              </div>
            ) : (
              <p className="ws-muted">
                本次共 {tasks.length * 2} 项，全部离线运行。
                {choices.length === 2 && '连接本机服务并为员工开启模型写作权限后，可选择模型。'}
              </p>
            )}
            {invalid && !busy && (
              <div className="ws-alert" role="alert">
                {finished && '如需再次评测，请先处理以下问题。'}
                {invalid}
              </div>
            )}
            <div className="ws-row">
              <label>
                <input
                  type="checkbox"
                  aria-label="授权本次评测"
                  checked={allowed}
                  disabled={busy || !!invalid}
                  onChange={(e) => approve(e.target.checked ? scope : '')}
                />
                授权本次评测
              </label>
              {busy ? (
                <>
                  <span role="status">
                    {progress} / {tasks.length * 2} 项
                  </span>
                  <button className="ws-btn" onClick={() => ctrl.current?.abort()}>
                    <Square size={14} /> 停止评测
                  </button>
                </>
              ) : (
                <button className="ws-primary" disabled={!allowed || !!invalid} onClick={start}>
                  <Play size={14} /> 开始对比
                </button>
              )}
            </div>
          </section>
        </>
      )}
      {error && (
        <div className="ws-alert" role="alert">
          {error}
        </div>
      )}
      {run && (
        <div className="ws-card ws-stack" ref={target}>
          {single && <Evidence grade={single.grade} />}
          {finished && (
            <Comparison key={run} {...finished} tasks={tasks} jobs={c.duty?.ledger?.jobs ?? []} />
          )}
          <div className="ws-row">
            <button className="ws-btn" onClick={download}>
              <Download size={14} /> 导出脱敏报告
            </button>
            <button className="ws-btn" onClick={() => share(47, '执行链路', run)}>
              查看执行链路
            </button>
          </div>
          <small className="ws-muted">
            报告仅包含评测指标与问题类别，省略人名、模型名、材料、预期和交付稿。离开本页后不保留正文。
          </small>
        </div>
      )}
    </div>
  )
}
