import { assistantOwner } from '../../contracts/company-assistant'
import { toolNames, type Profile } from './agent'
import { checkedCall, permittedTools, runDecision, localCall } from './decide'
import type { ModelRoute } from './models'
import type { Style } from '../office/people'
import { auditTools, choice, report, selectLocal, unpack } from '../knowledge/audit'
import { piDriver } from '../../adapters/pi'
import type { StepCall, DriverStep, StepDriver } from '../../contracts/runtime/step-driver'
import { brief, sources } from '../platform/brief'
import {
  missing,
  type Scope,
  type Grant,
  type Engine,
  type Output,
  type Work,
  type Material,
  type Usage,
} from '../platform/work'

export type ModelInfo = {
  model: string
  models: string[]
  routes: ModelRoute[]
  destination: string
  system: string
}
export type ModelRequest = {
  management?: true
  staffing?: true
  chatOnly?: true
  planning?: boolean
  prompt: string
  source: string
  role: string
  audit?: boolean
  auto?: boolean
  profile?: Profile
  reply?: boolean
}
export type Generator = (req: ModelRequest, signal: AbortSignal) => Promise<Output>
const noModel: Generator = async () => {
  throw Error('没有配置模型调用服务。')
}
export type Job = {
  staffing?: true
  chatOnly?: true
  scope: Scope
  grant: Grant
  engine: Engine
  prompt: string
  role: string
  name: string
  signal: AbortSignal
  step: (phase: Work['step']) => void
  audit?: boolean
  auto?: boolean
  profile?: Profile
  style?: Style
  reply?: boolean
  appendSource?: boolean
  compose?: (source: Material) => string
  generate?: Generator
}

const readTool = {
  name: 'read_source',
  description: 'Read a single document granted to this run',
  parameters: {
    type: 'object',
    properties: { source: { type: 'string' } },
    additionalProperties: false,
    required: ['source'],
  },
}
const invalid = () => Error('执行步骤或工具回执与本次任务不匹配。')

// Legacy short jobs only. One read, at most one decision, then delivery.
// Keep the default binding for existing browser, mission and worker callers.
export async function runPi(job: Job, driver: StepDriver = piDriver): Promise<Output> {
  const { scope, engine } = job
  const lifetime = new AbortController()
  const { signal } = lifetime
  const cancel = () => lifetime.abort(job.signal.reason)
  // read() checks the same frozen capability in O(1). It does not reload
  // material, emit a tool event or copy the document.
  function verifyGrant() {
    signal.throwIfAborted()
    job.grant.read(scope)
  }
  const trace: Work['step'][] = []
  const step = (name: Work['step']) => {
    signal.throwIfAborted()
    trace.push(name)
    job.step(name)
    if (name === '读取资料') signal.throwIfAborted()
    else verifyGrant()
  }
  const guided = job.audit || job.auto
  let allowed: ReturnType<typeof toolNames>
  let usage: Usage = engine === 'extract' ? { input: 0, output: 0 } : { input: null, output: null }
  let source: Material | undefined
  let result: Pick<Output, 'body' | 'decision' | 'need' | 'citations'> | undefined
  let pending: StepCall | undefined
  let delivered: string | undefined
  let ready = true

  function issue(call: StepCall): DriverStep {
    pending = call
    return { kind: 'call', ...structuredClone(call), usage: { ...usage } }
  }
  function invoke(call: StepCall) {
    signal.throwIfAborted()
    const expected = pending
    pending = undefined
    if (
      !expected ||
      expected.id !== call.id ||
      expected.name !== call.name ||
      JSON.stringify(expected.args) !== JSON.stringify(call.args)
    )
      throw invalid()
    if (expected.name === 'read_source') {
      step('读取资料')
      const { name, text } = job.grant.read(scope)
      source = { id: scope.source, name, text }
      if (!source.name) throw Error(missing)
      ready = true
      return source.text
    }
    const origin = job.grant.read(scope)
    const action = { name: expected.name, arguments: expected.args }
    try {
      result = job.auto
        ? runDecision(origin, job.prompt, checkedCall(action, allowed), job.style)
        : report(unpack(origin), job.prompt, choice(action))
    } catch {
      throw Error('引用的文件或行号无效，已拒绝生成核查结果。')
    }
    if (result.need) step('待补资料')
    else if (result.citations) step('核对行号')
    ready = true
    return result.body
  }
  async function next(): Promise<DriverStep> {
    signal.throwIfAborted()
    // Claim the step before awaiting user code. Only a successful, matching
    // tool receipt can unlock another decision, never an SDK retry.
    if (!ready) throw invalid()
    ready = false
    if (!source) return issue({ id: 'input', name: 'read_source', args: { source: scope.source } })
    if (!source.text) throw Error(guided ? '核查工具未返回资料' : '资料为空')
    let body: string
    if (result) {
      if (!result.need) step('生成文件')
      body = result.body
    } else if (guided) {
      let action
      if (engine === 'model') {
        step('请求模型')
        const response = await (job.generate ?? noModel)(
          {
            role: job.role,
            prompt: job.prompt,
            source: source.text,
            ...(job.auto ? { auto: true } : { audit: true }),
            ...(job.profile ? { profile: job.profile } : {}),
          },
          signal,
        )
        verifyGrant()
        usage = response.usage
        const call = JSON.parse(response.body)
        action = job.auto ? checkedCall(call, allowed) : choice(call)
      } else {
        step('检索原文')
        action = job.auto
          ? localCall(source, job.prompt, allowed)
          : selectLocal(unpack(source), job.prompt)
      }
      return issue({ id: 'decision', name: action.name, args: action.arguments })
    } else {
      if (engine === 'extract') {
        step('整理要点')
        body = job.compose ? job.compose(source) : brief(job.prompt, source)
      } else {
        step('请求模型')
        const response = await (job.generate ?? noModel)(
          {
            role: job.role,
            prompt: job.prompt,
            source: source.text,
            ...(job.profile ? { profile: job.profile } : {}),
            ...(job.reply ? { reply: true } : {}),
            ...(job.staffing ? { staffing: true as const } : {}),
            ...(job.chatOnly ? { chatOnly: true as const } : {}),
            ...(job.scope.owner === assistantOwner && !job.chatOnly ? { management: true as const } : {}),
          },
          signal,
        )
        verifyGrant()
        usage = response.usage
        if (!response.body.trim()) throw Error('模型未返回正文')
        body =
          response.body.trim() + (job.appendSource === false ? '' : '\n\n' + sources(source)) + '\n'
      }
      if (body.length > 80000) throw Error('结果过长，请缩短材料后重试')
      step('生成文件')
    }
    verifyGrant()
    delivered = body
    return { kind: 'finish', body, usage: { ...usage } }
  }

  try {
    job.signal.throwIfAborted()
    if (driver.version !== 1) throw invalid()
    job.signal.addEventListener('abort', cancel, { once: true })
    allowed = job.auto && job.profile ? toolNames(job.profile, engine) : []
    const tools = job.auto ? permittedTools(allowed) : job.audit ? auditTools : []
    await driver.run({
      name: job.name,
      prompt: job.prompt,
      signal,
      tools: structuredClone([readTool, ...tools]),
      next,
      invoke,
    })
    verifyGrant()
    if (!delivered) throw invalid()
    return {
      body: delivered,
      usage,
      ...(result
        ? {
            need: !!result.need,
            trace,
            citations: result.citations,
            ...(result.decision ? { decision: result.decision } : {}),
          }
        : {}),
    }
  } finally {
    job.signal.removeEventListener('abort', cancel)
    lifetime.abort()
    job.grant.revoke()
  }
}
