import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Download, Play, RotateCcw, Save, Square, Trash2, Workflow } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { trialInput } from '../../../application/pipeline'
import {
  default56,
  issue56,
  run56,
  template56,
  validateSource56,
  type Graph56,
  type Result56,
  type Source56,
  type Step56,
} from '../application/workflow'
import M56Canvas, { status56 } from './WorkflowCanvas'

type Template = { name: string; graph: Graph56 }
function readTemplates(key: string): Template[] {
  const raw = localStorage.getItem(key)
  if (!raw) return []
  if (raw.length > 350000) throw Error()
  const list = JSON.parse(raw)
  if (!Array.isArray(list) || list.length > 8) throw Error()
  return list.map(({ name, graph }) => {
    if (typeof name !== 'string' || !name.trim() || name.length > 32) throw Error()
    return { name, graph: template56(graph) }
  })
}
function exportText(text: string) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  a.href = url
  a.download = '工作流结果.txt'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function M56Panel(props: ModuleProps) {
  const { c, seed } = props
  return (
    <Desk
      key={JSON.stringify([c.id, seed?.name, seed?.text, seed?.goal, seed?.parentRun])}
      {...props}
    />
  )
}

function Desk({ c, seed, share, canWrite }: ModuleProps) {
  const [source, setSource] = useState<Source56>({
    name: seed?.name ?? '本次资料.txt',
    goal: seed?.goal ?? '',
    text: seed?.text ?? '',
  })
  const [parent, setParent] = useState(seed?.parentRun)
  const [active, select] = useState('route')
  const [graph, setGraph] = useState(default56)
  const [version, setVersion] = useState(0)
  const [granted, grant] = useState(false)
  const [result, finish] = useState<Result56>()
  const [steps, display] = useState<Step56[]>([])
  const [busy, lock] = useState(false)
  const [warning, warn] = useState('')
  const [note, tell] = useState('')
  const [templates, list] = useState<Template[]>([])
  const [title, name] = useState('')
  const [deleting, confirm] = useState('')
  const key = 'consors:m56:templates:v1:' + c.id
  const job = useRef<AbortController | null>(null)
  const access = useRef(canWrite)
  const allowed = () => access.current?.() ?? true
  useLayoutEffect(() => {
    access.current = canWrite
  })
  useLayoutEffect(() => {
    try {
      list(readTemplates(key))
    } catch {
      tell('本机模板无法读取，仍可临时编辑和运行。')
    }
    return () => {
      job.current?.abort()
      job.current = null
    }
  }, [key])
  const problem = issue56(graph) || validateSource56(source)
  const ready = !problem && granted && !busy
  const retry = result && result.status !== 'done' && result.steps.length > 0
  function reset() {
    grant(false)
    finish(undefined)
    display([])
    warn('')
    tell('')
    confirm('')
  }
  function edit(change: Partial<Source56>) {
    reset()
    setSource({ ...source, ...change })
    if (change.text !== undefined || change.name !== undefined) setParent(undefined)
  }
  function load(graph: Graph56) {
    reset()
    setGraph(graph)
    select(graph.nodes.find((n) => n.kind === 'gate')?.id ?? graph.nodes[0].id)
    setVersion((v) => v + 1)
  }
  function modify(next: Graph56) {
    if (job.current) return
    const repair =
      retry &&
      next.edges === graph.edges &&
      next.nodes.length === graph.nodes.length &&
      next.nodes.every(
        (n, i) => n === graph.nodes[i] || steps.some((s) => s.id === n.id && s.status === 'failed'),
      )
    if (!repair) reset()
    else grant(false)
    setGraph(next)
  }
  function save(remove?: Template) {
    if (!allowed()) return tell('当前存档已过期，请刷新后重试。')
    const label = title.trim()
    try {
      const current = readTemplates(key)
      if (!remove) {
        if (!label) return tell('请填写模板名称。')
        if (current.some((t) => t.name === label)) return tell('该名称已经存在，请换一个名称。')
        if (current.length >= 8) return tell('已存满 8 个模板，请先删除不用的模板。')
      }
      const next = remove
        ? current.filter((t) => t.name !== remove.name)
        : [...current, { name: label, graph: template56(graph) }]
      localStorage.setItem(key, JSON.stringify(next))
      list(next)
      confirm('')
      if (!remove) name('')
      tell(remove ? '模板已删除。' : '已在本机保存模板「' + label + '」。')
    } catch {
      tell('本机模板存储不可用或数据异常，未保存更改。')
    }
  }
  function expire() {
    reset()
    warn('存档已变更，请刷新后重新运行。')
  }
  async function execute(previous?: Result56) {
    if (!ready || job.current) return
    if (!allowed()) return expire()
    const controller = new AbortController()
    job.current = controller
    reset()
    lock(true)
    try {
      const next = await run56(source, {
        company: c.id,
        parentRun: parent,
        graph,
        retry: previous,
        signal: controller.signal,
        delay: 65,
        onProgress: (progress) => {
          if (job.current !== controller || controller.signal.aborted) return
          if (!allowed()) {
            controller.abort()
            return
          }
          display(progress)
        },
      })
      if (job.current !== controller) return
      if (!allowed()) return expire()
      display(next.steps)
      finish(next)
      const failed = next.steps.find((s) => s.status === 'failed')
      if (failed) select(failed.id)
    } catch {
      if (job.current === controller) warn('执行中断，请检查工作流后重新运行。')
    } finally {
      if (job.current === controller) {
        job.current = null
        lock(false)
      }
    }
  }
  return (
    <div className="m56 ws-stack">
      <section className="ws-stack ws-card">
        <div className="ws-row m56-heading">
          <h3>
            <Workflow size={18} />
            工作流输入
          </h3>
          <span className="ws-muted">仅在本机执行 · {source.text.length.toLocaleString()} 字</span>
          <button
            className="ws-btn"
            disabled={busy}
            onClick={() => {
              edit(trialInput)
              load(default56())
            }}
          >
            载入售后示例
          </button>
        </div>
        <div className="ws-row m56-edit">
          <label className="ws-field">
            资料名称
            <input
              disabled={busy}
              value={source.name}
              onChange={(e) => edit({ name: e.target.value })}
            />
          </label>
          <label className="ws-field">
            评测目标（随结果转交）
            <input
              disabled={busy}
              value={source.goal ?? ''}
              onChange={(e) => edit({ goal: e.target.value })}
              placeholder="例如，核对期限和例外条件"
            />
          </label>
        </div>
        <label className="ws-field">
          原文
          <textarea
            rows={3}
            disabled={busy}
            value={source.text}
            onChange={(e) => edit({ text: e.target.value })}
            placeholder="粘贴最多 24,000 字的资料，或载入售后示例。处理规则由下方节点决定。"
          />
        </label>
        <div className="ws-row m56-action">
          <label>
            <input
              type="checkbox"
              aria-label="授权本次工作流"
              checked={granted}
              disabled={busy || !!problem}
              onChange={(e) => grant(e.target.checked)}
            />
            授权本次工作流
          </label>
          {busy ? (
            <button className="ws-btn" onClick={() => job.current?.abort()}>
              <Square size={14} />
              停止执行
            </button>
          ) : (
            <>
              {retry && (
                <button className="ws-primary" disabled={!ready} onClick={() => execute(result)}>
                  <RotateCcw size={14} />
                  重试未完成节点
                </button>
              )}
              <button
                className={retry ? 'ws-btn' : 'ws-primary'}
                disabled={!ready}
                onClick={() => execute()}
              >
                <Play size={14} />
                运行工作流
              </button>
            </>
          )}
          <span
            role="status"
            className={(problem && source.text) || warning || retry ? 'm56-error' : 'ws-muted'}
          >
            {warning ||
              (source.text && problem) ||
              (busy
                ? '正在执行 ' +
                  steps
                    .filter((s) => s.status === 'running')
                    .map((s) => graph.nodes.find((n) => n.id === s.id)?.label)
                    .join('、')
                : result?.message)}
          </span>
        </div>
        {result?.status === 'done' && (
          <div className="m56-result ws-stack">
            <strong>执行结果</strong>
            <pre>{result.text}</pre>
            <div className="ws-row">
              <button
                className="ws-primary"
                disabled={result.text.length > 30000}
                onClick={() =>
                  allowed()
                    ? share(
                        57,
                        source.name,
                        result.text,
                        source.goal,
                        undefined,
                        result.run,
                        source.text,
                      )
                    : expire()
                }
              >
                转交 Agent 评测
                <ArrowRight size={15} />
              </button>
              <button
                className="ws-btn"
                onClick={() => (allowed() ? exportText(result.text) : expire())}
              >
                <Download size={14} />
                导出结果
              </button>
              <span className="ws-muted">
                {result.text.length > 30000
                  ? '按句分行后超过 30,000 字，请减少输入后再转交。'
                  : '转交时附上原文供评测对照。'}
              </span>
            </div>
          </div>
        )}
      </section>
      <section className="ws-stack ws-card">
        <M56Canvas
          key={version}
          graph={graph}
          active={active}
          busy={busy}
          steps={steps}
          select={select}
          change={modify}
        />
        <div className="ws-row m56-library">
          <button className="ws-btn" disabled={busy} onClick={() => load(default56())}>
            <RotateCcw size={14} />
            还原默认图
          </button>
          <input
            aria-label="模板名称"
            placeholder="为此流程命名"
            value={title}
            maxLength={32}
            onChange={(e) => name(e.target.value)}
            disabled={busy}
          />
          <button className="ws-btn" disabled={busy || !!issue56(graph)} onClick={() => save()}>
            <Save size={14} />
            保存模板
          </button>
        </div>
        <span className="ws-muted">
          本机模板仅保存节点、关键词和连线。请勿在名称和规则中填写隐私信息。
        </span>
        {note && <span role="status">{note}</span>}
        {templates.length > 0 && (
          <div className="ws-row">
            {templates.map((t) => (
              <div className="ws-row m56-template" key={t.name}>
                <button className="ws-btn" disabled={busy} onClick={() => load(t.graph)}>
                  载入 · {t.name}
                </button>
                {deleting === t.name ? (
                  <>
                    <button className="m56-remove" onClick={() => save(t)}>
                      确认删除
                    </button>
                    <button className="ws-btn" onClick={() => confirm('')}>
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    className="m56-remove"
                    aria-label={'删除模板 ' + t.name}
                    disabled={busy}
                    onClick={() => confirm(t.name)}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="ws-card ws-stack">
        <div className="ws-row m56-heading">
          <h3>执行记录</h3>
          <span className="ws-muted">同一阶段并行执行。数量单位为句。</span>
          {result && (
            <button className="ws-btn" onClick={() => share(47, '执行链路', result.run)}>
              查看执行链路
            </button>
          )}
        </div>
        {steps.length === 0 ? (
          <span className="ws-muted">运行后可查看每个节点的输入、输出、轮数与耗时。</span>
        ) : (
          <ol className="m56-log">
            {steps.map((s) => (
              <li key={s.id} data-step={s.status}>
                <span>阶段 {s.stage}</span>
                <button onClick={() => select(s.id)}>
                  {graph.nodes.find((n) => n.id === s.id)?.label}
                </button>
                <strong>{status56[s.status]}</strong>
                <span>
                  {s.received} → {s.sent}
                </span>
                <span>{s.elapsed} ms</span>
                <span>{s.detail}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}
