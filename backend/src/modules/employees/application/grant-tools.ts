import type {
  Grant, Employee, WorkState, WorkTask, ToolCall, ToolSchema, ToolDefinition, McpItem,
} from '../domain/types.ts'
import type { Transport } from '../model-ports.ts'
import type { Destination } from './board-view.ts'
import type { ToolOptions } from './ports.ts'
import type { Plugin } from '../../../../../shared/plugins/m55-sdk.mjs'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { authorized, enabled } from '../domain/turns.ts'
import {
  check,
  object,
  exact,
  text,
  id,
  mcpSchema,
  validateToolArguments,
} from '../domain/schema.ts'
import { maxSumLines, sumLines } from '../domain/line-sum.ts'

type Scope = WorkState & { grants: Grant[] }
interface ExecutionOptions extends ToolOptions {
  env?: NodeJS.ProcessEnv
  transport?: Transport
  current?(): Scope | undefined
}
interface ToolPorts {
  transport: Transport
  staffTextCatalog: readonly { id: string; name: string; about: string }[]
  allowsTextTool(id: string, abilities: readonly string[]): boolean
  transformText(id: string, input: string): string
  blockedPlugins(plugins: readonly Plugin[]): Map<string, string>
  pluginSelectionIssue(grants: Pick<Grant, 'kind' | 'item' | 'owners'>[]): string
  definePlugin(value: unknown): Plugin
  runPlugin(item: Plugin, source: string): { text: string }
  previewDestination(item: McpItem, env?: NodeJS.ProcessEnv): Promise<Destination>
  runMcp(input: {
    item: McpItem
    company: string
    owner: string
    space?: string
    taskId: string
    root: string
    requestTakeover?(): void
    args: ToolCall['args']
    signal?: AbortSignal
    transport: Transport
    env?: NodeJS.ProcessEnv
    verify(): void
  }): Promise<string>
}

export function createGrantedTools({
  blockedPlugins, definePlugin, pluginSelectionIssue, runPlugin,
  staffTextCatalog, allowsTextTool, transformText,
  previewDestination, runMcp, transport: defaultTransport,
}: ToolPorts) {
  const knownTextTool = (item: unknown) => staffTextCatalog.some((v) => isDeepStrictEqual(v, item))

  function validateGrants(grants: unknown, employees: Employee[]): asserts grants is Grant[] {
    check(Array.isArray(grants) && grants.length <= 56 && Array.isArray(employees))
    const roster = new Set(employees.map((e) => e.id))
    const seen = new Set<string>()
    const supplied: unknown[] = grants
    const plugins: Pick<Grant, 'kind' | 'item' | 'owners'>[] = []
    for (const g of supplied) {
      check(exact(g, ['id', 'kind', 'item', 'owners']))
      const { kind, item, owners } = g
      check((kind === 'plugin' || kind === 'skill' || kind === 'mcp' || kind === 'local') &&
        object(item) && text(item.id, 226))
      check((g.id === item.id || g.id === kind + ':' + item.id) && !seen.has(item.id))
      seen.add(item.id)
      check(
        Array.isArray(owners) &&
          new Set(owners).size === owners.length &&
          owners.every((o: unknown) => id(o) && roster.has(o)),
      )
      if (kind === 'local') {
        const toolId = item.id
        check(knownTextTool(item), '请核对内置工具定义。')
        check(owners.every((owner: unknown) => {
          const employee = employees.find((person) => person.id === owner)
          return employee && allowsTextTool(toolId, employee.profile.tools)
        }), '请核对员工使用内置工具的权限。')
        continue
      }
      if (kind === 'plugin') {
        const plugin = definePlugin(item)
        check(plugin.permissions.includes('result.transfer'), '插件需要声明结果转交权限。')
        plugins.push({ kind, item: plugin, owners })
        continue
      }
      const base = ['type', 'id', 'name', 'about']
      check(item.type === kind && text(item.name, 100) && text(item.about, 360))
      if (kind === 'skill') {
        check(
          exact(item, [...base, 'body']) &&
            /^skill-[a-z0-9]{1,60}$/.test(item.id) &&
            text(item.body, 12000),
        )
      } else {
        check(
          exact(item, [...base, 'connector', 'key', 'tool', 'schema']) &&
            id(item.connector) &&
            typeof item.key === 'string' &&
            /^[a-f0-9]{64}$/.test(item.key) &&
            typeof item.tool === 'string' &&
            /^[a-zA-Z0-9_.-]{1,96}$/.test(item.tool) &&
            item.id === item.connector + '/' + item.tool + '/' + item.key &&
            text(item.schema, 6000),
        )
        mcpSchema({ schema: item.schema })
      }
    }
    const issue = pluginSelectionIssue(plugins)
    check(!issue, issue)
  }

  // Names include a definition fingerprint. A delayed tool request cannot silently
  // bind to a different plugin version, skill body, server or argument schema.
  function grantedToolName({ kind, item }: Grant) {
    const tag = (kind === 'mcp' ? item.tool : item.id).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 37)
    const hash = createHash('sha256').update(JSON.stringify(item)).digest('hex').slice(0, 16)
    return kind + '_' + tag + '_' + hash
  }
  const params = (properties: Record<string, ToolSchema> = {}): ToolSchema => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  })
  function entry(g: Grant, task: WorkTask): ToolDefinition {
    const { item, kind } = g
    const name = grantedToolName(g)
    if (kind === 'local') {
      const hasSource = !!task.source.trim()
      return {
        name,
        version: 'def-' + name.slice(-16),
        kind: 'builtin',
        description: '运行内置工具「' + item.name + '」。' + item.about +
          (hasSource ? '处理整份本单资料时传空对象。' : '本单未附资料，请从工作目标提取待处理文字。') +
          'text 只复制待处理的连续原句，不含指令，不要改写。',
        parameters: {
          type: 'object',
          properties: { text: { type: 'string', minLength: 1, maxLength: 6000 } },
          required: hasSource ? [] : ['text'],
          additionalProperties: false,
        },
      }
    }
    const description =
      kind === 'plugin'
        ? '在本任务原文上运行本地插件「' + item.name + '」' + item.version + '，返回匹配原句。'
        : kind === 'skill'
          ? '加载技能「' + item.name + '」的工作指引。' + item.about
          : '调用需逐次确认的 MCP 工具「' + item.tool + '」。' + item.about
    return {
      name,
      version: kind === 'plugin' ? item.version : 'def-' + name.slice(-16),
      description,
      kind,
      parameters: kind === 'mcp' ? mcpSchema(item) : params(),
    }
  }
  function registry(state: Scope, task: WorkTask) {
    const employee = state.employees.find((e) => e.id === task.owner)
    check(employee && task.team.includes(task.owner), '员工已不在任务授权名单中。')
    check(enabled(employee, task.engine), '员工执行权限已变更。')
    const builtins: ToolDefinition[] = [
      {
        name: 'read_source',
        kind: 'builtin',
        description: '只读取本任务获准的原文，保留原始行号。',
        parameters: params(),
      },
      {
        name: 'find',
        kind: 'builtin',
        description: '在本任务原文中逐行查找包含指定文字的原句。',
        parameters: params({ query: { type: 'string', minLength: 1, maxLength: 240 } }),
      },
      {
        name: 'sum_lines',
        kind: 'builtin',
        description: '按行号把本任务原文中 2 至 24 行同单位的整数相加，由平台计算合计并注明行号。每行只能有一个非负整数。',
        parameters: params({
          lines: {
            type: 'array',
            minItems: 2,
            maxItems: maxSumLines,
            items: { type: 'integer', minimum: 1, maximum: 100000 },
          },
        }),
      },
    ]
    const tools: { tool: ToolDefinition; grant?: Grant }[] = builtins.map((tool) => ({ tool }))
    const allowed = state.grants.filter((g) => g.owners.includes(task.owner))
    // Grant validation checked shapes on ingress. Re-evaluate transitive pins
    // against this employee's remaining approvals each time the AI observes.
    const blocked = blockedPlugins(allowed.flatMap((g) =>
      g.kind === 'plugin' && g.item.permissions.includes('result.transfer') ? [g.item] : [],
    ))
    for (const grant of allowed) {
      if (grant.kind === 'local' && (
        task.engine !== 'model' || !knownTextTool(grant.item) ||
        !allowsTextTool(grant.item.id, employee.profile.tools)
      )) continue
      if (
        grant.kind === 'plugin' &&
        (blocked.has(grant.item.id) || !grant.item.permissions.includes('result.transfer'))
      ) continue
      tools.push({ tool: entry(grant, task), grant })
    }
    return tools
  }
  function grantedTools(state: Scope, task: WorkTask) {
    return registry(state, task).map((row) => row.tool)
  }

  function resolve(state: Scope, task: WorkTask, call: ToolCall) {
    const row = registry(state, task).find((r) => r.tool.name === call?.name)
    check(row, '工具已变更或未获授权。')
    validateToolArguments(row.tool, call.args)
    return row
  }

  async function previewTool(state: Scope, task: WorkTask, call: ToolCall, { env }: ExecutionOptions = {}) {
    const { grant } = resolve(state, task, call)
    check(grant?.kind === 'mcp', '仅 MCP 调用需要确认。')

    return previewDestination(grant.item, env)
  }

  function sourceLines(source: string, query?: string) {
    if (!source.trim()) return '本任务没有提供资料。'
    const rows = source.split(/\r\n?|\n/)
    const result = rows.flatMap((s, i) =>
      !query || s.includes(query) ? ['〔第 ' + (i + 1) + ' 行〕' + s] : [],
    )
    if (!result.length) return '本任务资料中没有匹配的原句。'
    const body = result.join('\n')
    if (body.length > 30000) return '编号后内容过长，未返回原文。请使用 find 查找更具体的词语。'
    return body
  }

  async function executeTool(
    state: Scope,
    task: WorkTask,
    call: ToolCall,
    { signal, transport = defaultTransport, env, approved = false, current, space, requestTakeover }: ExecutionOptions = {},
  ) {
    signal?.throwIfAborted()
    const { tool, grant } = resolve(state, task, call)
    if (tool.kind === 'builtin' && !grant && tool.name === 'sum_lines') {
      const lines = call.args.lines
      check(Array.isArray(lines) && lines.every((n) => typeof n === 'number'), '请提供行号。')
      return sumLines(task.source, lines)
    }
    if (tool.kind === 'builtin' && !grant) {
      const query = call.args.query
      check(query === undefined || typeof query === 'string')
      if (tool.name === 'find') check(query?.trim(), '请提供查找文字。')
      return sourceLines(task.source, query)
    }
    check(grant)
    const { kind, item } = grant
    if (kind === 'skill') return item.body
    if (kind === 'plugin' || kind === 'local') {
      if (current) {
        const live = current()
        const target = live?.tasks.find((t) => t.id === task.id)
        check(
          live && target && target.owner === task.owner &&
            authorized(live, target) === authorized(state, task),
          kind === 'plugin' ? '插件工作授权已变更。' : '内置工具工作授权已变更。',
        )
        resolve(live, target, call)
      }
      if (kind === 'local') {
        const input = call.args.text ?? task.source
        check(text(input, 30000) && (task.source.includes(input) || task.goal?.includes(input)),
          '只能处理本单资料或工作目标中的连续原文。')
        return transformText(item.id, input)
      }
      check(item.permissions.includes('result.transfer'), '插件未授权结果转交。')
      return runPlugin(item, task.source).text || '插件没有匹配到原句。'
    }
    check(approved === true, '请先核对并确认本次 MCP 调用。')
    const snapshot = structuredClone(call)
    const { id: taskId, owner, root } = task
    const company = state.company

    const pending = !!task.pending
    const external = task.pending?.external
    const access = authorized(state, task)
    const phase = task.phase
    const verify = () => {
      signal?.throwIfAborted()
      const live = current ? current() : state
      const target = current ? live?.tasks.find((t) => t.id === taskId) : task
      check(
        live && target &&
          live.company === company &&
          target.owner === owner &&
          target.root === root &&
          target.phase === phase &&
          (phase === undefined || phase === 'running') &&
          authorized(live, target) === access,
        'MCP 任务或员工授权已变更。',
      )
      const p = target.pending
      check(
        (!pending && !p && phase === undefined) ||
          (p &&
            p.id === snapshot.id &&
            p.external === external &&
            (phase === undefined || p.external === true) &&
            p.name === snapshot.name &&
            isDeepStrictEqual(p.args, snapshot.args)),
        'MCP 待确认的调用已变更。',
      )
      resolve(live, target, snapshot)
    }

    return runMcp({
      item, company, owner, taskId, root, space, requestTakeover,
      args: snapshot.args, signal, transport, env, verify,
    })
  }

  return { validateGrants, validateToolArguments, grantedTools, grantedToolName, executeTool, previewTool }
}
