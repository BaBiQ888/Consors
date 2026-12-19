import { deadline, readJson } from '../../../providers/response.mjs'
import { routeFor } from '../../../providers/model-routes.mjs'
import { catalog, interpret } from '../domain/decision.mjs'

const unsent = (reason) => Object.assign(Error(reason), { unsent: true })
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// Version 1 is a synchronous JSON codec for trusted, in-process adapters.
// Transport, credentials, timeout and settlement stay with the platform.
export const chatCompletions = {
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
    const usage = { input: data?.usage?.prompt_tokens, output: data?.usage?.completion_tokens }
    const choice = data?.choices?.[0]
    const message = choice?.message
    if (
      !object(message) ||
      !Array.isArray(data.choices) ||
      data.choices.length !== 1 ||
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
      calls.length !== 1 ||
      calls[0]?.type !== 'function' ||
      !object(calls[0].function)
    )
      return { usage }
    const { name, arguments: raw } = calls[0].function
    return { kind: 'call', content, name, arguments: raw, usage }
  },
}

export async function runDecisionModel({
  alias,
  system,
  input,
  tools,
  settings,
  signal,
  transport,
  modelAdapter = chatCompletions,
}) {
  let route, functions, body
  try {
    route = routeFor(settings, alias)
    functions = catalog(tools)
    if (modelAdapter.version !== 1 || typeof modelAdapter.decode !== 'function') throw Error()
    const payload = modelAdapter.encode({
      model: route.model,
      system,
      input,
      tools: structuredClone(functions),
    })
    if (!object(payload) || payload.model !== route.model) throw Error()
    body = JSON.stringify(payload)
    if (Buffer.byteLength(body) > 1024 * 1024 || JSON.parse(body)?.model !== route.model)
      throw Error()
  } catch {
    throw unsent('本次请求未发出，请核对模型别名、适配器和工具目录。')
  }
  const { endpoint, key } = route
  const timeout = deadline(signal, 90000)
  const live = timeout.signal
  let data
  try {
    const response = await transport(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: live,
      body,
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
      },
    })
    data = await readJson(response, live)
    live.throwIfAborted()
  } catch (err) {
    if (err?.unsent === true) throw err
    throw Error(
      timeout.expired
        ? '模型 90 秒内未返回可核对的结果，请先核账。'
        : '未取得有效模型回执，请先核对服务与用量。',
    )
  } finally {
    timeout.close()
  }
  let decoded
  try {
    decoded = structuredClone(modelAdapter.decode(data))
  } catch {
    throw Error('模型回执转换失败，请先核对用量。')
  }
  return interpret(decoded, functions, key)
}
