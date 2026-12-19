import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  FileCheck2,
  FileInput,
  FileOutput,
  Filter,
  FilterX,
  GitBranch,
  Plus,
  Repeat2,
  Trash2,
} from 'lucide-react'
import { uid } from '../../../../shared/domain/office/journal'
import {
  batchSize56,
  card56,
  hasRule56,
  issue56,
  kinds56,
  plan56,
  ports56,
  type Edge56,
  type Graph56,
  type Kind56,
  type Node56,
  type Port56,
  type Step56,
} from '../application/workflow'

const icons = {
  input: FileInput,
  output: FileOutput,
  gate: GitBranch,
  include: Filter,
  exclude: FilterX,
  check: FileCheck2,
  batch: Repeat2,
  pass: ArrowRight,
}
const meanings = {
  input: '按换行和句末标点拆句。拖动右侧端口到其他节点可建立连线。',
  output: '汇合到达的句子。同一来源位置仅取一次，并按原文顺序排列。',
  gate: '任一句命中则全部走「是」，否则走「否」。同一端口多条线会并行分发。',
  include: '仅输出含任意一个关键词的原句。',
  exclude: '仅输出不含任何关键词的原句。',
  check: '任一句命中则全部通过。无匹配时暂停交付，可改词后重试。',
  batch: '逐批读取，跨批去掉内容完全相同的句子。超出上限会报错。',
  pass: '原样传递上游句子。多条输入按原文顺序汇合。',
}
const portName = { next: '输出', yes: '是', no: '否' }
export const status56 = {
  done: '完成',
  skipped: '跳过',
  running: '运行中',
  failed: '失败',
  stopped: '停止',
  blocked: '阻塞',
}
const { width: w, height: h } = card56
const gap = 44
type Point = { x: number; y: number }
type Wire = Omit<Edge56, 'to'>
type Drag = {
  pointer: number
  origin: Point
  node: Node56
  port?: Port56
  edge?: number
  moved: boolean
}
function point(n: Node56, port: Port56) {
  return { x: n.x + w, y: n.y + { yes: 18, no: h - 18, next: h / 2 }[port] }
}
function cable(a: Point, b: Point) {
  const start = `M ${a.x} ${a.y}`
  if (b.x <= a.x && Math.abs(a.y - b.y) < h) {
    const y = Math.max(a.y, b.y) + h / 2 + 18
    return [
      start,
      `C ${a.x + 45} ${a.y}, ${a.x + 45} ${y}, ${a.x} ${y}`,
      `L ${b.x} ${y} Q ${b.x - 44} ${y}, ${b.x - 16} ${b.y} L ${b.x} ${b.y}`,
    ].join(' ')
  }
  const mid = Math.max(24, Math.abs(b.x - a.x) * 0.48)
  return `${start} C ${a.x + mid} ${a.y}, ${b.x - mid} ${b.y}, ${b.x} ${b.y}`
}

function arrange(graph: Graph56) {
  const stages = plan56(graph)
  const height = Math.max(...stages.map((s) => s.length))
  return {
    ...graph,
    nodes: stages.flatMap((stage, i) =>
      stage.map((n, j) => ({
        ...n,
        x: 20 + i * (w + gap),
        y: 18 + (j + (height - stage.length) / 2) * (h + 26),
      })),
    ),
  }
}

type CanvasProps = {
  graph: Graph56
  active: string
  busy: boolean
  steps: Step56[]
  select: (id: string) => void
  change: (g: Graph56) => void
}
export default function M56Canvas({ graph, active, busy, steps, select, change }: CanvasProps) {
  const { nodes, edges } = graph
  const byId = (id: string) => nodes.find((n) => n.id === id)!
  const node = byId(active) ?? nodes[0]
  const missing = issue56(graph)
  const [kind, setKind] = useState<Kind56>('include')
  const [wire, setWire] = useState<Wire>()
  const [edge, setEdge] = useState<number>()
  const [error, setError] = useState('')
  const [cursor, setCursor] = useState<Point>()
  const [zoom, setZoom] = useState<number>()
  const [available, setAvailable] = useState(900)
  const board = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | undefined>(undefined)
  const width = Math.max(870, ...nodes.map((n) => n.x + w + 20))
  const height = Math.max(294, ...nodes.map((n) => n.y + h + 24))
  const scale = zoom ?? Math.max(0.78, Math.min(1, (available - 2) / width))
  const label = (e: Edge56) =>
    byId(e.from).label + ' · ' + portName[e.port] + ' → ' + byId(e.to).label
  useEffect(() => {
    const el = pane.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setAvailable(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  function clear() {
    setError('')
    setWire(undefined)
    setCursor(undefined)
    setEdge(undefined)
    drag.current = undefined
  }
  useEffect(() => {
    if (busy) clear()
  }, [busy])
  function focus(id: string) {
    select(id)
    clear()
  }
  function update(id: string, delta: Partial<Node56>) {
    if (!busy) change({ ...graph, nodes: nodes.map((n) => (n.id === id ? { ...n, ...delta } : n)) })
  }
  function connect(start: Wire, to: string, replace?: number) {
    if (busy) return
    const rest = edges.filter((_, i) => i !== replace)
    if (start.from === to || byId(to).kind === 'input')
      return setError('请选择其他处理节点或输出节点。')
    if (rest.some((e) => e.from === start.from && e.to === to && e.port === start.port))
      return setError('这条线已经存在。')
    if (rest.length >= 60) return setError('最多可连接 60 条线。')
    change({ ...graph, edges: [...rest, { ...start, to }] })
    focus(to)
  }
  function add() {
    if (busy || nodes.length >= 24) return
    const id = uid()
    const link = edge !== undefined ? edges[edge] : undefined
    const newNode: Node56 = {
      id,
      kind,
      label: kinds56[kind] + ' ' + (nodes.length + 1),
      rule: hasRule56(kind) ? '关键词' : '',
      limit: 12,
      x: Math.min(5900, node.x),
      y: Math.min(5900, height + 4),
    }
    const next: Graph56 = {
      nodes: [...nodes, newNode],
      edges: link
        ? [
            ...edges.filter((e) => e !== link),
            { ...link, to: id },
            { from: id, to: link.to, port: ports56(kind)[0] },
          ]
        : edges,
    }
    change(issue56(next) ? next : arrange(next))
    focus(id)
    requestAnimationFrame(() =>
      board.current
        ?.querySelector('[data-flow-id="' + id + '"]')
        ?.scrollIntoView?.({ block: 'nearest', inline: 'center' }),
    )
  }
  function move(n: Node56, x: number, y: number) {
    const snap = (v: number) => Math.min(5900, Math.max(16, Math.round(v / 2) * 2))
    update(n.id, { x: snap(x), y: snap(y) })
  }
  function local(ev: PointerEvent) {
    const box = board.current!.getBoundingClientRect()
    return { x: (ev.clientX - box.left) / scale, y: (ev.clientY - box.top) / scale }
  }
  function begin(ev: PointerEvent, n: Node56, port?: Port56, index?: number) {
    if (busy || ev.button !== 0 || drag.current) return
    if (wire && !port && wire.from !== n.id && n.kind !== 'input') {
      connect(wire, n.id)
      return
    }
    focus(n.id)
    if (index !== undefined) setEdge(index)
    if (port && index === undefined) setWire({ from: n.id, port })
    ev.currentTarget.setPointerCapture?.(ev.pointerId)
    drag.current = {
      pointer: ev.pointerId,
      origin: local(ev),
      node: n,
      port,
      edge: index,
      moved: false,
    }
  }
  function track(ev: PointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== ev.pointerId || busy) return
    const pos = local(ev)
    const dx = pos.x - d.origin.x,
      dy = pos.y - d.origin.y
    if (Math.abs(dx) + Math.abs(dy) < 5 && !d.moved) return
    d.moved = true
    if (d.port) setCursor(pos)
    else move(d.node, d.node.x + dx, d.node.y + dy)
  }
  function end(ev: PointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== ev.pointerId) return
    drag.current = undefined
    setCursor(undefined)
    if (!d.moved || !d.port || busy) return
    const pos = local(ev)
    const target = nodes.find(
      (n) =>
        n.kind !== 'input' &&
        n.id !== d.node.id &&
        pos.x >= n.x - 14 &&
        pos.x <= n.x + w + 8 &&
        pos.y >= n.y - 6 &&
        pos.y <= n.y + h + 6,
    )
    if (target) connect({ from: d.node.id, port: d.port }, target.id, d.edge)
    else clear()
  }
  const chosen = edge !== undefined ? edges[edge] : undefined
  const drafting = drag.current
  return (
    <section
      className="ws-stack m56-editor"
      onKeyDown={(ev) => {
        if (ev.key === 'Escape') clear()
      }}
    >
      <div className="ws-row m56-tools">
        <strong>流程图</strong>
        <span className="ws-muted">
          {nodes.length} 节点 · {edges.length} 连线
        </span>
        <div className="ws-row">
          <select
            aria-label="新节点类型"
            disabled={busy}
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind56)}
          >
            {(Object.keys(kinds56) as Kind56[])
              .filter((k) => k !== 'input' && k !== 'output')
              .map((k) => (
                <option key={k} value={k}>
                  {kinds56[k]}
                </option>
              ))}
          </select>
          <button className="ws-btn" onClick={add} disabled={busy || nodes.length >= 24}>
            <Plus size={15} />
            {chosen ? '插入节点' : '添加节点'}
          </button>
          <button
            className="ws-btn"
            disabled={busy || !!missing}
            onClick={() => {
              clear()
              change(arrange(graph))
            }}
          >
            自动布局
          </button>
        </div>
      </div>
      <div className="m56-frame">
        <div className="m56-scroll" ref={pane} tabIndex={0} role="region" aria-label="工作流画布">
          <div
            style={{
              width: width * scale,
              height: height * scale,
              position: 'relative',
              margin: 'auto',
              overflow: 'hidden',
            }}
          >
            <div
              className="m56-board"
              ref={board}
              style={{ width, height, transform: 'scale(' + scale + ')' }}
              onPointerMove={track}
              onPointerUp={end}
              onPointerCancel={clear}
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) clear()
              }}
            >
              <svg className="m56-lines" width={width} height={height} aria-hidden>
                {edges.map((e, i) => {
                  const dst = byId(e.to)
                  const path = cable(point(byId(e.from), e.port), { x: dst.x, y: dst.y + h / 2 })
                  const step = steps.find((s) => s.id === e.from)
                  const state =
                    edge === i ? 'chosen' : step?.port === e.port ? 'lit' : step ? 'idle' : e.port
                  return (
                    <g key={i} data-wire={state}>
                      <path className="m56-ink" d={path} />
                      <path
                        className="m56-hit"
                        d={path}
                        onPointerDown={(ev) => begin(ev, byId(e.from), e.port, i)}
                      >
                        <title>{label(e)} · 拖至其他终点或点击编辑</title>
                      </path>
                    </g>
                  )
                })}
                {cursor && drafting?.port && (
                  <path
                    d={cable(point(drafting.node, drafting.port), cursor)}
                    className="m56-preview"
                  />
                )}
              </svg>
              {nodes.map((n) => {
                const Icon = icons[n.kind]
                const step = steps.find((s) => s.id === n.id)
                return (
                  <div
                    className="m56-node"
                    key={n.id}
                    data-flow-id={n.id}
                    data-kind={n.kind}
                    data-step={step?.status}
                    data-selected={node.id === n.id}
                    style={{ left: n.x, top: n.y, width: w, height: h }}
                  >
                    {n.kind !== 'input' && (
                      <i
                        className={'m56-socket' + (wire && wire.from !== n.id ? ' ready' : '')}
                        onPointerDown={() => {
                          if (wire) connect(wire, n.id)
                        }}
                      />
                    )}
                    <button
                      className="m56-tile"
                      aria-label={'选择节点 ' + n.label}
                      aria-pressed={node.id === n.id}
                      onPointerDown={(ev) => begin(ev, n)}
                      onClick={(ev) => {
                        if (ev.detail === 0)
                          wire && wire.from !== n.id ? connect(wire, n.id) : focus(n.id)
                      }}
                      onKeyDown={(ev) => {
                        if (busy || !ev.key.startsWith('Arrow')) return
                        ev.preventDefault()
                        move(
                          n,
                          n.x + (ev.key === 'ArrowLeft' ? -10 : ev.key === 'ArrowRight' ? 10 : 0),
                          n.y + (ev.key === 'ArrowUp' ? -10 : ev.key === 'ArrowDown' ? 10 : 0),
                        )
                      }}
                    >
                      <span>
                        <Icon size={14} />
                        {step
                          ? status56[step.status] +
                            (step.status === 'done' ? ' ' + step.sent + ' 句' : '')
                          : kinds56[n.kind]}
                      </span>
                      <b title={n.label}>{n.label}</b>
                    </button>
                    {ports56(n.kind).map((p) => (
                      <button
                        key={p}
                        data-port={p}
                        disabled={busy}
                        aria-label={n.label + ' · ' + portName[p] + '端口'}
                        className="m56-port"
                        title="拖到终点或点击选择终点"
                        onPointerDown={(ev) => begin(ev, n, p)}
                        onClick={(ev) => {
                          if (ev.detail === 0) {
                            focus(n.id)
                            setWire({ from: n.id, port: p })
                          }
                        }}
                      >
                        {p === 'next' ? <ArrowRight size={12} /> : portName[p]}
                      </button>
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
        <div className="ws-row m56-bar">
          <span>
            {wire
              ? byId(wire.from).label + ' · ' + portName[wire.port] + '，请选择终点'
              : chosen
                ? '已选中连线，可拖动改接终点'
                : '拖动节点或连线改变布局与走向。点击右侧端口，再选终点。'}
          </span>
          <div>
            <button
              aria-label="缩小画布"
              disabled={scale <= 0.45}
              onClick={() => setZoom(Math.max(0.45, scale - 0.1))}
            >
              −
            </button>
            <button aria-label="恢复自适应缩放" onClick={() => setZoom(undefined)}>
              {Math.round(scale * 100)}%
            </button>
            <button
              aria-label="放大画布"
              disabled={scale >= 1.3}
              onClick={() => setZoom(Math.min(1.3, scale + 0.1))}
            >
              ＋
            </button>
          </div>
        </div>
      </div>
      {error && (
        <div role="alert" className="m56-warning">
          {error}
        </div>
      )}
      {wire ? (
        <div className="ws-row">
          <strong>连接到</strong>
          {nodes
            .filter((n) => n.id !== wire.from && n.kind !== 'input')
            .map((n) => (
              <button
                key={n.id}
                className="ws-btn"
                disabled={busy}
                onClick={() => connect(wire, n.id)}
              >
                {n.label}
                <ArrowUpRight size={14} />
              </button>
            ))}
          <button className="ws-btn" onClick={clear}>
            取消连线
          </button>
        </div>
      ) : chosen ? (
        <div className="ws-row">
          <b>{label(chosen)}</b>
          <button
            className="ws-btn"
            disabled={busy}
            onClick={() => {
              change({ ...graph, edges: edges.filter((e) => e !== chosen) })
              clear()
            }}
          >
            <Trash2 size={14} />
            删除连线
          </button>
          <button className="ws-btn" onClick={clear}>
            取消选择
          </button>
        </div>
      ) : (
        <div className="m56-inspector ws-stack">
          <div className="ws-row">
            <strong>{kinds56[node.kind]}</strong>
            <span className="ws-muted">{meanings[node.kind]}</span>
            {!['input', 'output'].includes(node.kind) && (
              <button
                className="m56-remove"
                disabled={busy}
                onClick={() => {
                  change({
                    nodes: nodes.filter((n) => n !== node),
                    edges: edges.filter((e) => e.from !== node.id && e.to !== node.id),
                  })
                  focus(nodes.find((n) => n.kind === 'input')!.id)
                }}
              >
                <Trash2 size={13} />
                删除节点
              </button>
            )}
          </div>
          <div className="ws-row m56-edit">
            <label className="ws-field">
              节点名称
              <input
                value={node.label}
                maxLength={24}
                disabled={busy}
                onChange={(e) => update(node.id, { label: e.target.value })}
              />
            </label>
            {hasRule56(node.kind) && (
              <label className="ws-field">
                关键词（用 | 分隔，匹配任一词）
                <input
                  value={node.rule}
                  maxLength={256}
                  disabled={busy}
                  onChange={(e) => update(node.id, { rule: e.target.value })}
                />
              </label>
            )}
            {node.kind === 'batch' && (
              <label className="ws-field">
                最多循环轮数（每轮 {batchSize56} 句）
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={node.limit || ''}
                  disabled={busy}
                  onChange={(e) => update(node.id, { limit: Number(e.target.value) })}
                />
              </label>
            )}
          </div>
          <div className="ws-row m56-chips">
            {edges.map((e, i) =>
              e.from === node.id || e.to === node.id ? (
                <button
                  key={i}
                  disabled={busy}
                  onClick={() => setEdge(i)}
                  aria-label={'编辑连线 ' + label(e)}
                >
                  {e.from === node.id
                    ? portName[e.port] + ' → ' + byId(e.to).label
                    : byId(e.from).label + ' → 此节点'}
                </button>
              ) : null,
            )}
            {ports56(node.kind).map((p) => (
              <button key={p} disabled={busy} onClick={() => setWire({ from: node.id, port: p })}>
                <Plus size={12} />
                连接{portName[p]}
              </button>
            ))}
          </div>
        </div>
      )}
      {missing && (
        <div className="m56-warning" role="alert">
          {missing}
        </div>
      )}
    </section>
  )
}
