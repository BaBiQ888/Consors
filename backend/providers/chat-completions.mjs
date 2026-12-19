// Provider-specific wire format and response validation. Employee authorization
// and instruction selection are performed by the generation use case.
import { deadline, discard, readJson } from './response.mjs'

const field = (v, size) => typeof v === 'string' && v.trim() && v.length <= size
const tokenCount = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null)
class ProviderError extends Error {
  constructor(message, usage, uncertain = false) {
    super(message)
    this.usage = usage
    this.uncertain = uncertain
  }
}

export async function complete(
  { endpoint, key, model },
  { system, input, tools, invalidTool },
  signal,
  transport,
) {
  const timeout = deadline(signal, 90000)
  try {
    timeout.signal.throwIfAborted()
    const response = await transport(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
      },
      body: JSON.stringify({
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
      const message =
        {
          400: '请求不兼容或超出模型上下文，请精简资料并核对模型。',
          401: '密钥无效，请检查本机模型配置。',
          403: '该模型未授权。',
          404: '找不到模型或接口，请核对地址与模型名。',
          429: '模型服务限流或额度不足。',
        }[response.status] || '模型服务请求失败，请稍后重试。'
      throw new ProviderError(message)
    }
    const result = await readJson(response, timeout.signal),
      choice = result?.choices?.[0],
      body = choice?.message?.content
    const usage = {
      input: tokenCount(result?.usage?.prompt_tokens),
      output: tokenCount(result?.usage?.completion_tokens),
    }
    if (choice?.finish_reason === 'length')
      throw new ProviderError('模型输出达到上限，内容不完整，请缩短任务后重试。', usage)
    if (tools.length) {
      const calls = choice?.message?.tool_calls,
        tool = calls?.[0]?.function
      if (
        choice?.finish_reason !== 'tool_calls' ||
        !Array.isArray(calls) ||
        calls.length !== 1 ||
        choice?.message?.refusal ||
        calls[0]?.type !== 'function' ||
        !tools.some((t) => t.name === tool?.name) ||
        !field(tool?.arguments, tool?.name === 'draft_markdown' ? 72000 : 2048)
      )
        throw new ProviderError(invalidTool, usage)
      let args
      try {
        args = JSON.parse(tool.arguments)
      } catch {
        throw new ProviderError('模型返回了无效的工具参数。', usage)
      }
      return { body: JSON.stringify({ name: tool.name, arguments: args }), usage }
    }
    if (
      !field(body, 72000) ||
      choice?.message?.refusal ||
      (choice?.finish_reason && choice.finish_reason !== 'stop')
    )
      throw new ProviderError('模型没有返回可用正文。', usage)
    return { body, usage }
  } catch (e) {
    if (e instanceof ProviderError) throw e
    throw new ProviderError(
      timeout.expired
        ? '模型 90 秒未响应，请稍后重试。'
        : signal.aborted
          ? '请求已取消。'
          : '连接模型失败，请检查服务是否启动，接口是否兼容。',
      undefined,
      true,
    )
  } finally {
    timeout.close()
  }
}
