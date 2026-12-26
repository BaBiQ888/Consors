import { defaultWorkflow, planWorkflow, runWorkflow, workflowTemplate, validateWorkflowSource, type WorkflowGraph, type WorkflowKind, type WorkflowResult } from '../../../projects/application/workflow'
import { action, type BusinessModule } from './contracts'
import { download, flag, json, list, object, text } from './projectSupport'

import { gradeEvaluation, exportEvaluation } from '../../../quality/application/evaluation'
import { material } from './resourceSupport'
import { takePluginResult } from './resourcePlugins'

type Template = { name: string; graph: WorkflowGraph }
const key = (id: string) => 'consors:m56:templates:v1:' + id
const lastFailure = new WeakMap<object, { company: string; until: number; result: WorkflowResult }>()
const schema = 'graph 为 JSON 字符串，对象含 nodes 数组 {id,kind,label?,rule?,limit?,x?,y?} 与 edges 数组 {from,to,port?}。kind 可选 input、gate、include、exclude、check、batch、pass、output。节点 id 使用 1 至 40 位英数字、下划线或短横线。input 和 output 各一个，include 是保留匹配行，gate、include、exclude、check 的 rule 必填关键词文本。gate 需 yes、no 两支，其他 port=next。坐标和 limit 可省略。'
function kind(value: unknown): WorkflowKind {
  switch (value) {
    case 'input': case 'gate': case 'include': case 'exclude': case 'check': case 'batch': case 'pass': case 'output':
      return value
    default: throw Error('不支持的工作流节点类型。')
  }
}
function number(value: unknown, fallback: number) {
  if (value === undefined) return fallback
  if (typeof value !== 'number') throw Error('坐标和轮次应为整数。')
  return value
}
function graph(value: unknown): WorkflowGraph {
  object(value, 'nodes edges')
  return workflowTemplate({
    nodes: list(value.nodes).map((node, i) => {
      object(node, 'id kind label x y rule limit')
      const id = text(node.id)
      return { id, kind: kind(node.kind), label: text(node.label ?? id), rule: node.rule === undefined || node.rule === '' ? '' : text(node.rule),
        x: number(node.x, 20 + i % 5 * 160), y: number(node.y, 20 + Math.floor(i / 5) * 100), limit: number(node.limit, 30) }
    }),
    edges: list(value.edges).map(e => {
      object(e, 'from to port')
      const port = e.port ?? 'next'
      if (port !== 'next' && port !== 'yes' && port !== 'no') throw Error('请核对工作流连线端口。')
      return { from: text(e.from), to: text(e.to), port }
    }),
  })
}
function templates(raw: string | null): Template[] {
  if (!raw) return []
  if (raw.length > 350000) throw Error('本机工作流模板过大。')
  const items = json(raw)
  if (!Array.isArray(items) || items.length > 8) throw Error('工作流模板数量异常。')
  return items.map((row: unknown) => {
    object(row, 'name graph')
    const name = text(row.name)
    if (name.length > 32) throw Error('模板名称过长。')
    return { name, graph: graph(row.graph) }
  })
}
function selected(a: Record<string, string>, raw: string | null) {
  if (!a.template && !a.graph) return defaultWorkflow()
  if (a.template && a.graph) throw Error('模板和自定义图不能同时指定。')
  if (a.graph) return graph(json(a.graph))
  const found = templates(raw).find(t => t.name === a.template)
  if (!found) throw Error('模板不存在。')
  return found.graph
}
export const workflow: BusinessModule = {
  id: 56, name: '可视化工作流',
  scope: '自定义流程需传 graph 字符串，内含 nodes、edges 两个数组，先查目录核对结构。plan 校验图，成功返回按并行层分组的二维数组，外层数组长度就是层数，无须再规划。template 用 name 和 graph 保存，list 一次返回本公司全部模板，name 为名称、nodes 为节点数。run 用 template 指定已有模板、name 指定资料名、body 传入资料原文。未指定图或模板会使用售后示例',
  actions: {
    list: action('查询本机工作流模板及节点数。', '', ({ c, ports }) =>
      ({ observation: templates(ports.storage.getItem(key(c.id))).map(t => ({ name: t.name, nodes: t.graph.nodes.length })) })),
    plan: action('校验自定义图并计算并行层级，返回数组每项代表一层。也可指定 template 模板。' + schema, 'graph? template?', ({ c, ports }, a) => {
      const next = selected(a, a.template ? ports.storage.getItem(key(c.id)) : null)
      return { observation: planWorkflow(next).map(stage => stage.map(n => ({ id: n.id, kind: n.kind }))) }
    }),
    template: action('保存本机模板时指定 name 和 graph，删除填 remove=yes 并省略 graph。' + schema, 'name graph? remove?', ({ c, ports }, a) => {
      const slot = key(c.id)
      const before = ports.storage.getItem(slot)
      const rows = templates(before)
      const remove = flag(a.remove)
      const prior = rows.find(t => t.name === a.name)
      if (a.name.length > 32 || remove === !!a.graph || !!prior !== remove || (!remove && rows.length >= 8))
        throw Error('请核对模板名称、格式、当前状态和剩余容量。')
      const after = JSON.stringify(remove ? rows.filter(r => r !== prior) : [...rows, { name: a.name, graph: graph(json(a.graph)) }])
      if (after.length > 350000) throw Error('模板超过存储上限。')
      const label = (remove ? '删除' : '保存') + '工作流模板 · ' + a.name
      return { observation: { staged: true }, preview: [label, a.graph ?? '本机模板将被删除。'],
        effect: remove ? 'delete' : 'local',
        execute: async signal => {
          signal.throwIfAborted()
          if (!ports.current() || ports.storage.getItem(slot) !== before) throw Error('模板或授权已变化。')
          ports.storage.setItem(slot, after)
          return label
        } }
    }),
    run: action('body 原文、file 办公稿编号或 attachment、plugin 本次已授权结果的插件编号，三选一。grade=yes 按 goal 转 M57 本地评分。可指定 template 或 graph，省略则用原售后示例图。download=yes 下载。retry 可填同公司最近失败的 run 编号，限五分钟。' + schema,
      'name body? file? plugin? goal? template? graph? retry? download? grade?', async (ctx, a) => {
        const { c, ports } = ctx
        if ([a.body, a.file, a.plugin].filter(Boolean).length !== 1) throw Error('请选择原文、文件或已授权插件结果。')
        const grade = flag(a.grade)
        if (grade && !a.goal) throw Error('请提供评测目标。')
        const session = ports.session ?? ports.storage
        const source = { name: a.name, text: a.plugin ? takePluginResult(ctx, a.plugin) : await material(ctx, a, 24000), goal: a.goal }
        const issue = validateWorkflowSource(source)
        if (issue) throw Error(issue)
        const file = flag(a.download)
        const before = a.template ? ports.storage.getItem(key(c.id)) : null
        const next = selected(a, before)
        const prior = lastFailure.get(session)
        return { observation: { staged: true }, preview: ['运行本机工作流 · ' + source.name, JSON.stringify(next),
          ...(a.plugin ? ['转交插件结果 · ' + a.plugin] : []), source.text,
          ...(grade ? ['转交本机评测 · ' + a.goal] : []), ...(file ? ['下载工作流结果'] : [])],
          // Deterministic local workflow, no model call.
          effect: 'local',
          execute: async signal => {
            signal.throwIfAborted()
            const current = () => ports.current() && (!a.plugin || takePluginResult(ctx, a.plugin) === source.text) &&
              (!a.template || before === ports.storage.getItem(key(c.id)))
            if (!current()) throw Error('模板或授权已变化。')
            if (a.retry && (!prior || prior.company !== c.id || prior.result.run !== a.retry ||
                prior.until <= Date.now() || lastFailure.get(session) !== prior)) throw Error('没有可复用的失败记录。')
            const result = await runWorkflow(source, { company: c.id, graph: next, signal, retry: a.retry ? prior?.result : undefined })
            if (result.status !== 'done' && result.steps.length) lastFailure.set(session,
              { company: c.id, until: Date.now() + 300000, result })
            else if (a.retry && result.status === 'done') lastFailure.delete(session)
            signal.throwIfAborted()
            if (!current()) throw Error('模板或授权已变化，未交付。')
            const label = result.run + ' · ' + result.message
            if (result.status !== 'done') throw Error(label)
            const summary = grade ? (result.text.length > 30000 ? '结果超过 30000 字，未评分。' :
              '评测 · ' + JSON.stringify(exportEvaluation(gradeEvaluation({ text: result.text, reference: source.text, goal: a.goal })))) : ''
            return label + (summary ? '\n' + summary : '') + '\n' + (file ? download('工作流结果.txt', result.text) : result.text)
          } }
      }),
  },
}
