import { uid } from '../../../../shared/domain/office/journal'
import { linkTrace, trace } from '../../quality/application/trace'

export const kinds56 = {
  input: '输入',
  gate: '条件分支',
  include: '保留匹配句',
  exclude: '排除匹配句',
  check: '必须命中',
  batch: '循环去重',
  pass: '原样传递',
  output: '输出',
}
export type Kind56 = keyof typeof kinds56
export type Node56 = {
  id: string
  kind: Kind56
  label: string
  rule: string
  limit: number
  x: number
  y: number
}
export type Port56 = 'next' | 'yes' | 'no'
export type Edge56 = { from: string; to: string; port: Port56 }
export type Graph56 = { nodes: Node56[]; edges: Edge56[] }
export type Source56 = { name: string; text: string; goal?: string }
export type Step56 = {
  id: string
  stage: number
  status: 'running' | 'done' | 'failed' | 'skipped' | 'stopped' | 'blocked'
  received: number
  sent: number
  rounds: number
  elapsed: number
  detail: string
  port?: Port56
  reused?: boolean
}
export type Result56 = {
  run: string
  status: 'done' | 'failed' | 'stopped'
  text: string
  steps: Step56[]
  message: string
}
export type Options56 = {
  graph?: Graph56
  company?: string
  parentRun?: string
  signal?: AbortSignal
  retry?: Result56
  delay?: number
  onProgress?: (steps: Step56[]) => void
}

export const card56 = { width: 134, height: 68 }
export const batchSize56 = 8
export const hasRule56 = (k: Kind56) => ['gate', 'include', 'exclude', 'check'].includes(k)
export const ports56 = (k: Kind56): Port56[] =>
  k === 'gate' ? ['yes', 'no'] : k === 'output' ? [] : ['next']
const keys = (rule: string) =>
  rule
    .split(/[|、，,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)

export function default56(): Graph56 {
  const terms =
    '退款|退货|换货|退换|退回|签收|到账|维修|保修|质保|售后|工作日|期限|时限|天内|小时内|日内|原路|运费|发票'
  const limits = '例外|除外|除非|定制|不支持|不适用|不予|无理由|仅限|不得|不含'
  const node = (
    id: string,
    kind: Kind56,
    label: string,
    x: number,
    y: number,
    rule = '',
  ): Node56 => ({ id, kind, label, x, y, rule, limit: 12 })
  const edge = (from: string, to: string, port: Port56 = 'next'): Edge56 => ({ from, to, port })
  return {
    nodes: [
      node('source', 'input', '读取资料', 20, 98),
      node('route', 'gate', '含售后条款？', 190, 98, terms),
      node('policy', 'include', '提取售后规则', 372, 18, terms),
      node('except', 'include', '保留例外条件', 372, 112, limits),
      node('keep', 'pass', '保留全部原句', 372, 206),
      node('merge', 'batch', '合并去重', 544, 65),
      node('result', 'output', '按原序输出', 716, 129),
    ],
    edges: [
      edge('source', 'route'),
      edge('route', 'policy', 'yes'),
      edge('route', 'except', 'yes'),
      edge('route', 'keep', 'no'),
      edge('policy', 'merge'),
      edge('except', 'merge'),
      edge('merge', 'result'),
      edge('keep', 'result'),
    ],
  }
}

// Both the renderer and the runner use this graph. Only the local batch node
// can iterate. Reject cycles, dead branches, and orphaned components up front.
export function plan56(graph: Graph56) {
  if (
    !Array.isArray(graph?.nodes) ||
    !Array.isArray(graph.edges) ||
    graph.nodes.length < 2 ||
    graph.nodes.length > 24 ||
    graph.edges.length > 60
  )
    throw Error('工作流需要 2 至 24 个节点，最多 60 条连线。')
  const nodes = new Map<string, Node56>()
  for (const node of graph.nodes) {
    if (
      !node ||
      typeof node.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,40}$/.test(node.id) ||
      nodes.has(node.id) ||
      typeof node.kind !== 'string' ||
      !Object.hasOwn(kinds56, node.kind) ||
      typeof node.label !== 'string' ||
      !node.label.trim() ||
      node.label.length > 24 ||
      typeof node.rule !== 'string' ||
      node.rule.length > 256 ||
      ![node.x, node.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 6000)
    )
      throw Error('检查节点编号、名称、坐标与参数。')
    if (hasRule56(node.kind) && !keys(node.rule).length)
      throw Error(node.label + ' 需要至少一个关键词。')
    if (!Number.isInteger(node.limit) || node.limit < 1 || node.limit > 30)
      throw Error(node.label + ' 的循环上限应为 1 至 30。')
    nodes.set(node.id, node)
  }
  for (const k of ['input', 'output'] as const) {
    if (graph.nodes.filter((n) => n.kind === k).length !== 1)
      throw Error('需要唯一的输入和输出节点。')
  }
  const seen = new Set<string>()
  for (const e of graph.edges) {
    const src = nodes.get(e?.from)
    const dst = nodes.get(e?.to)
    if (!src || !dst || src === dst || dst.kind === 'input' || !ports56(src.kind).includes(e.port))
      throw Error('连线的起点、终点或端口无效。')
    const key = e.from + ':' + e.port + ':' + e.to
    if (seen.has(key)) throw Error('请删除重复的连线。')
    seen.add(key)
  }
  for (const node of graph.nodes) {
    if (node.kind !== 'input' && !graph.edges.some((e) => e.to === node.id))
      throw Error(node.label + ' 缺少输入连线。')
    for (const port of ports56(node.kind)) {
      if (!graph.edges.some((e) => e.from === node.id && e.port === port))
        throw Error(
          node.label + ' 缺少' + { yes: '「是」', no: '「否」', next: '输出' }[port] + '连线。',
        )
    }
  }
  const pending = new Set(nodes.keys())
  const stages: Node56[][] = []
  while (pending.size) {
    const ready = graph.nodes.filter(
      (n) => pending.has(n.id) && !graph.edges.some((e) => e.to === n.id && pending.has(e.from)),
    )
    if (!ready.length) throw Error('检测到环路。重复处理请使用有上限的循环节点。')
    for (const n of ready) pending.delete(n.id)
    stages.push(ready)
  }
  return stages
}

export function issue56(graph: Graph56) {
  try {
    plan56(graph)
    return ''
  } catch (error) {
    return (error as Error).message
  }
}

// Serialize only known fields. Neither the input nor an execution grant belongs to a template.
export function template56(graph: Graph56): Graph56 {
  plan56(graph)
  return {
    nodes: graph.nodes.map(({ id, kind, label, x, y, rule, limit }) => ({
      id,
      kind,
      label,
      x,
      y,
      rule: hasRule56(kind) ? rule : '',
      limit,
    })),
    edges: graph.edges.map(({ from, to, port }) => ({ from, to, port })),
  }
}

export function validateSource56(src: Source56) {
  if (typeof src?.name !== 'string' || !src.name.trim() || src.name.length > 160)
    return '请填写资料名称，最多 160 字。'
  if (typeof src.text !== 'string' || !src.text.trim() || src.text.length > 24000)
    return '请提供 1 至 24,000 字原文。'
  if (src.goal !== undefined && (typeof src.goal !== 'string' || src.goal.length > 2000))
    return '评测目标最多 2,000 字。'
  return ''
}

type Packet = { rows: number[]; port: Port56; rounds: number }
type Checkpoint = { run: string; source: string; graph: Graph56; packets: Map<string, Packet> }
const saved = new WeakMap<Result56, Checkpoint>()

function samePlan(old: Graph56, next: Graph56, done: Map<string, Packet>) {
  if (
    old.nodes.length !== next.nodes.length ||
    JSON.stringify(old.edges) !== JSON.stringify(next.edges)
  )
    return false
  return old.nodes.every((n, i) => {
    const fresh = next.nodes[i]
    return (
      n.id === fresh.id &&
      n.kind === fresh.kind &&
      (!done.has(n.id) || (n.rule === fresh.rule && n.limit === fresh.limit))
    )
  })
}

// Retry can change failed-node parameters only. Cache contents and lineage
// are private, so mutating a prior result cannot inject rows into the graph.
export async function run56(source: Source56, opts: Options56 = {}): Promise<Result56> {
  const run = uid()
  const steps: Step56[] = []
  const company = opts.company
  const fail = (message: string, status: 'failed' | 'stopped' = 'failed'): Result56 => ({
    run,
    status,
    text: '',
    steps,
    message,
  })
  const error = validateSource56(source)
  if (error) return fail(error)
  let graph: Graph56
  try {
    graph = template56(opts.graph ?? default56())
  } catch (e) {
    return fail((e as Error).message)
  }
  const signature = JSON.stringify([company, source.name, source.text, source.goal])
  const checkpoint = opts.retry ? saved.get(opts.retry) : undefined
  if (
    opts.retry &&
    (!checkpoint ||
      checkpoint.source !== signature ||
      !samePlan(checkpoint.graph, graph, checkpoint.packets))
  )
    return fail('原文、连线或已完成步骤发生变化，请重新运行。')
  if (company) linkTrace(company, run, checkpoint?.run ?? opts.parentRun)
  const sentences = source.text
    .split(/\r\n?|\n|(?<=[。！？])(?=[^。！？”’」』])/u)
    .map((s) => s.trim())
    .filter(Boolean)
  const stages = plan56(graph)
  const packets = new Map<string, Packet>()
  const emit = () => opts.onProgress?.(steps.map((s) => ({ ...s })))
  const pause = async () => {
    if (opts.signal?.aborted) throw Error('已停止')
    // Yield between nodes and batches so the Stop control remains responsive.
    await new Promise<void>((resolve) =>
      setTimeout(resolve, Math.max(0, Math.min(opts.delay ?? 0, 120))),
    )
    if (opts.signal?.aborted) throw Error('已停止')
  }

  async function visit(node: Node56, stage: number, blocked: boolean) {
    const start = Date.now()
    const inputs = graph.edges
      .filter((e) => e.to === node.id)
      .flatMap((e) => {
        const packet = packets.get(e.from)
        return packet?.port === e.port ? [packet] : []
      })
    // Fan-in takes a stable union by source index. An inactive branch
    // supplies no packet, distinct from a filter that produced zero matches.
    const rows =
      node.kind === 'input'
        ? sentences.map((_, i) => i)
        : [...new Set(inputs.flatMap((p) => p.rows))].sort((a, b) => a - b)
    const step: Step56 = {
      id: node.id,
      stage,
      status: 'running',
      received: rows.length,
      sent: 0,
      rounds: 0,
      elapsed: 0,
      detail: '',
    }
    steps.push(step)
    const event = { run, module: 56 as const, step: kinds56[node.kind], start }
    const id = company ? trace(company, { ...event, status: 'running' }) : undefined
    try {
      if (opts.signal?.aborted) {
        step.status = 'stopped'
        step.detail = '已停止'
        return
      }
      if (blocked) {
        step.status = 'blocked'
        step.detail = '上游失败'
        return
      }
      if (node.kind !== 'input' && !inputs.length) {
        step.status = 'skipped'
        step.detail = '未走此分支'
        return
      }
      let packet = checkpoint?.packets.get(node.id)
      if (packet) {
        step.reused = true
        step.detail = '复用上次结果'
      } else {
        emit()
        await pause()
        const words = keys(node.rule)
        const hit = (i: number) => words.some((w) => sentences[i].includes(w))
        let out = rows,
          port: Port56 = 'next'
        switch (node.kind) {
          case 'gate':
            port = rows.some(hit) ? 'yes' : 'no'
            step.detail = port === 'yes' ? '是 · 命中条件' : '否 · 未命中'
            break
          case 'include':
            out = rows.filter(hit)
            break
          case 'exclude':
            out = rows.filter((i) => !hit(i))
            break
          case 'check':
            if (!rows.some(hit)) throw Error('未找到必需关键词，请调整校验条件。')
            break
          case 'batch': {
            if (rows.length > node.limit * batchSize56)
              throw Error(
                '需要 ' +
                  Math.ceil(rows.length / batchSize56) +
                  ' 轮，超出 ' +
                  node.limit +
                  ' 轮上限。请提高上限或减少输入。',
              )
            const seen = new Set<string>()
            out = []
            for (let at = 0; at < rows.length; at += batchSize56) {
              step.rounds++
              step.detail = '第 ' + step.rounds + ' 轮'
              emit()
              await pause()
              for (const index of rows.slice(at, at + batchSize56)) {
                const value = sentences[index]
                if (!seen.has(value)) out.push(index)
                seen.add(value)
              }
            }
            step.detail = '共 ' + step.rounds + ' 轮 · 去重 ' + (rows.length - out.length) + ' 句'
            break
          }
          case 'output':
            if (!rows.length) throw Error('没有可输出的句子，请检查筛选条件。')
            break
        }
        packet = { rows: out, port, rounds: step.rounds }
      }
      packets.set(node.id, packet)
      Object.assign(step, {
        status: 'done',
        sent: packet.rows.length,
        rounds: packet.rounds,
        port: packet.port,
      })
    } catch (e) {
      step.status = opts.signal?.aborted ? 'stopped' : 'failed'
      step.detail = (e as Error).message
    } finally {
      const end = Math.max(start, Date.now())
      step.elapsed = end - start
      if (company) trace(company, { ...event, id, status: step.status, end })
      emit()
    }
  }
  for (const [i, stage] of stages.entries()) {
    const blocked = steps.some((s) => s.status === 'failed')
    await Promise.all(stage.map((n) => visit(n, i + 1, blocked)))
  }
  const failed = steps.find((s) => s.status === 'failed')
  if (failed || opts.signal?.aborted) {
    const result = opts.signal?.aborted
      ? fail('已停止，未交付结果。', 'stopped')
      : fail(failed!.detail)
    saved.set(result, { run, source: signature, graph, packets })
    return result
  }
  const sink = graph.nodes.find((n) => n.kind === 'output')!
  const output = packets.get(sink.id)
  if (!output) return fail('没有可达的输出。')
  return {
    status: 'done',
    run,
    steps,
    text: output.rows.map((i) => sentences[i]).join('\n'),
    message: '完成，共 ' + output.rows.length + ' 句。',
  }
}
