// Provider-specific wire format and response validation. Employee authorization
// and instruction selection are performed by the generation use case.
import { wire } from './protocols.ts'
import { connectionIssue, deadline, discard, readJson } from './response.ts'

import {
  connectionHint, ProviderError, type ModelProvider, type ModelTarget, type ModelInput,
} from '../application/model-provider.ts'

type Transport = (endpoint: string, init: RequestInit) => Promise<Response>
const field = (v: unknown, size: number): v is string =>
  typeof v === 'string' && !!v.trim() && v.length <= size
const tokenCount = (n: unknown) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function fields(value: unknown): Record<string, unknown> {
  return isObject(value) ? value : {}
}
export class ChatCompletionsProvider implements ModelProvider {
  readonly #transport: Transport
  constructor(transport: Transport) {
    this.#transport = transport
  }

  complete(route: ModelTarget, request: ModelInput, signal: AbortSignal) {
    return complete(route, request, signal, this.#transport)
  }
}

// The function entry is also used by legacy background jobs.
export async function complete(
  route: ModelTarget,
  { system, input, tools, invalidTool }: ModelInput,
  signal: AbortSignal,
  transport: Transport,
) {
  const { endpoint, model } = route
  const codec = wire(route)
  const timeout = deadline(signal, 90000)
  try {
    timeout.signal.throwIfAborted()
    const response = await transport(endpoint, {
      method: 'POST',
      headers: codec.headers,
      body: JSON.stringify(codec.encode({ system, input, tools }, true) ?? {
        model,
        stream: false,
        max_tokens: 4096,
        ...(tools.length
          ? {
              tools: tools.map((tool) => ({ type: 'function', function: tool })),
              tool_choice: 'required',
            }
          : {}),
        messages: [
          { role: 'system', content: system },
          {
            role: 'user',
            content: input,
          },
        ],
      }),
      signal: timeout.signal,
      redirect: 'error',
    })
    if (!response.ok) {
      discard(response)
      const errors: Record<number, string> = {
        400: '请求不兼容或超出模型上下文，请精简资料并核对模型。',
        401: '密钥无效，请检查本机模型配置。',
        403: '该模型未授权。',
        404: '找不到模型或接口，请核对地址与模型名。',
        429: '模型服务限流或额度不足。',
      }
      const message = errors[response.status] || '模型服务请求失败，请稍后重试。'
      throw new ProviderError(message)
    }
    const result = fields(codec.decode(await readJson(response, timeout.signal)))
    const choice = fields(Array.isArray(result.choices) && result.choices.length === 1 ? result.choices[0] : undefined)
    const message = fields(choice.message)
    const body = message.content
    const counts = fields(result.usage)
    const usage = {
      input: tokenCount(counts.prompt_tokens),
      output: tokenCount(counts.completion_tokens),
    }
    const leaksKey = (s: string) => route.key && (s === route.key || (route.key.length >= 6 && s.includes(route.key)))
    if (typeof body === 'string' && leaksKey(body))
      throw new ProviderError('模型返回了服务凭据，已丢弃结果。', usage)
    if (choice.finish_reason === 'length')
      throw new ProviderError('模型输出达到上限，内容不完整，请缩短任务后重试。', usage)
    if (tools.length) {
      const calls = message.tool_calls
      const call = fields(Array.isArray(calls) ? calls[0] : undefined)
      const tool = fields(call.function)
      if (
        choice.finish_reason !== 'tool_calls' ||
        !Array.isArray(calls) ||
        calls.length !== 1 ||
        message.refusal ||
        call.type !== 'function' ||
        !tools.some((t) => t.name === tool.name) ||
        !field(tool.arguments, tool.name === 'draft_markdown' ? 72000 : 2048)
      )
        throw new ProviderError(invalidTool, usage)
      let args: unknown
      try {
        args = JSON.parse(tool.arguments)
      } catch {
        throw new ProviderError('模型返回了无效的工具参数。', usage)
      }
      if (leaksKey(JSON.stringify(args))) throw new ProviderError('模型返回了服务凭据，已丢弃结果。', usage)
      return { body: JSON.stringify({ name: tool.name, arguments: args }), usage }
    }
    if (
      !field(body, 72000) ||
      message.refusal ||
      (choice.finish_reason && choice.finish_reason !== 'stop')
    )
      throw new ProviderError('模型没有返回可用正文。', usage)
    return { body, usage }
  } catch (e) {
    if (e instanceof ProviderError) throw e
    const hint = connectionHint(connectionIssue(e))
    throw new ProviderError(
      timeout.expired
        ? '模型 90 秒未响应，请稍后重试。'
        : signal?.aborted
          ? '请求已取消。'
          : hint
            ? hint + '请先核对用量再发送。'
            : '连接模型失败，请检查服务是否启动，接口是否兼容。',
      undefined,
      true,
    )
  } finally {
    timeout.close()
  }
}
