import { record as object } from '../../../../../shared/contracts/agent-runtime.ts'
import type { DecisionModelAdapter, ModelRequest } from '../model-ports.ts'
import { wire } from '../../../providers/protocols.ts'
import { connectionIssue, deadline, readJson } from '../../../providers/response.ts'
import { connectionHint } from '../../../application/model-provider.ts'
import { routeFor } from '../../../providers/model-routes.ts'
import { catalog, interpret } from '../domain/decision.ts'

const unsent = (reason: string) => Object.assign(Error(reason), { unsent: true })

// Version 1 is a synchronous JSON codec for trusted, in-process adapters.
// Transport, credentials, timeout and settlement stay with the platform.
export const chatCompletions: DecisionModelAdapter = {
  version: 1,
  encode({ model, system, input, tools }) {
    return {
      model,
      stream: false,
      max_tokens: 4096,
      tool_choice: 'auto',
      parallel_tool_calls: false,
      tools: tools.map((fn) => ({ type: 'function', function: fn })),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: input },
      ],
    }
  },
  decode(data) {
    const meter = object(data) && object(data.usage) ? data.usage : undefined
    const usage = { input: meter?.prompt_tokens, output: meter?.completion_tokens }
    if (!object(data) || !Array.isArray(data.choices) || data.choices.length !== 1) return { usage }
    const choice: unknown = data.choices[0]
    if (!object(choice)) return { usage }
    const message = choice.message
    if (
      !object(message) ||
      message.refusal ||
      (message.role && message.role !== 'assistant')
    )
      return { usage }
    const { content, tool_calls: calls } = message
    if (choice.finish_reason === 'length') return { usage, truncated: true }
    if (message.function_call) return { usage }
    if (
      choice.finish_reason === 'stop' &&
      (calls == null || (Array.isArray(calls) && !calls.length))
    )
      return { kind: 'text', content, usage }
    if (
      choice.finish_reason !== 'tool_calls' ||
      !Array.isArray(calls) ||
      calls.length !== 1
    )
      return { usage }
    const call: unknown = calls[0]
    if (!object(call) || call.type !== 'function' || !object(call.function)) return { usage }
    const { name, arguments: raw } = call.function
    return { kind: 'call', content, name, arguments: raw, usage }
  },
}

export async function runDecisionModel({
  outcomeVersion,
  alias,
  system,
  input,
  tools,
  settings,
  signal,
  transport,
  modelAdapter = chatCompletions,
}: ModelRequest) {
  let route: ReturnType<typeof routeFor>
  let functions: ReturnType<typeof catalog>
  let body: string
  let codec: ReturnType<typeof wire>
  try {
    route = routeFor(settings, alias)
    functions = catalog(tools, outcomeVersion)
    if (modelAdapter.version !== 1 || typeof modelAdapter.decode !== 'function') throw Error()
    codec = wire(route)
    const nativeBody = codec.encode({ system, input, tools: functions }, false)
    const payload = nativeBody ?? modelAdapter.encode({
      model: route.model,
      system,
      input,
      tools: structuredClone(functions),
    })
    if (!object(payload) || (route.protocol !== 'gemini' && payload.model !== route.model)) throw Error()
    body = JSON.stringify(payload)
    if (Buffer.byteLength(body) > 1024 * 1024) throw Error()
    const serialized: unknown = JSON.parse(body)
    if (!object(serialized) || (route.protocol !== 'gemini' && serialized.model !== route.model)) throw Error()
  } catch {
    throw unsent('本次请求未发出，请核对模型别名、适配器和工具目录。')
  }
  const { endpoint, key } = route
  const timeout = deadline(signal, 90000)
  const live = timeout.signal
  let data: unknown
  try {
    const response = await transport(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: live,
      body,
      headers: codec.headers,
    })
    data = await readJson(response, live)
    live.throwIfAborted()
  } catch (err) {
    if (object(err) && err.unsent === true) throw err
    if (timeout.expired) throw Error('模型 90 秒内未返回可核对的结果，请先核账。')
    const hint = connectionHint(connectionIssue(err))
    throw Error((hint ?? '未取得有效模型回执，') + '请先核对服务与用量。')
  } finally {
    timeout.close()
  }
  let decoded: unknown
  try {
    decoded = structuredClone(modelAdapter.decode(codec.decode(data)))
  } catch {
    throw Error('模型回执转换失败，请先核对用量。')
  }
  return interpret(decoded, functions, key, outcomeVersion)
}
