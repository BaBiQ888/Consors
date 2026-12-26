import { declaration, normalizeFields } from './gemini-fields.ts'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import type { Protocol } from '../../../shared/contracts/model-protocols.ts'
import type { ModelInput, ModelTarget } from '../application/model-provider.ts'

type Codec = {
  headers(key: string): Record<string, string>
  encode(model: string, input: ModelInput, required: boolean): object
  decode(result: Row): unknown
}
type Row = Record<string, unknown>
const row = (value: unknown): Row => record(value) ? value : {}
const single = (values: unknown) => Array.isArray(values) && values.length === 1 ? row(values[0]) : {}
const bearer = (key: string): Record<string, string> => key ? { Authorization: 'Bearer ' + key } : {}
const limit = 4096
const metered = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
function total(base: unknown, ...extra: unknown[]) {
  if (!metered(base)) return null
  let n = base
  for (const x of extra) {
    if (x === undefined) continue
    if (!metered(x)) return null
    n += x
  }
  return metered(n) ? n : null
}

// Native codecs produce the single-turn envelope expected by both the
// employee interpreter and legacy generation. Reject an entire ambiguous
// turn, preserving metering even for truncated or invalid responses.
type Call = { name: unknown; args: unknown }
function choice(input: unknown, output: unknown, text?: string, call?: Call, truncated = false) {
  const usage = { prompt_tokens: input, completion_tokens: output }
  if (truncated) return { usage, choices: [{ finish_reason: 'length', message: {} }] }
  if (text === undefined || (call && (typeof call.name !== 'string' ||
      !(typeof call.args === 'string' || record(call.args))))) return { usage, choices: [] }
  const args = call && (typeof call.args === 'string' ? call.args : JSON.stringify(call.args))
  return { usage, choices: [{
    finish_reason: call ? 'tool_calls' : 'stop',
    message: { role: 'assistant', content: text, ...(call ? {
      tool_calls: [{ type: 'function', function: { name: call.name, arguments: args } }],
    } : {}) },
  }] }
}

const responses: Codec = {
  headers: bearer,
  encode(model, { system, input, tools }, required) {
    return {
      model, instructions: system, input, stream: false, store: false, max_output_tokens: limit,
      ...(tools.length ? {
        tools: tools.map(({ name, description, parameters }) =>
          ({ type: 'function', name, description, parameters, strict: false })),
        tool_choice: required ? 'required' : 'auto', parallel_tool_calls: false,
      } : {}),
    }
  },
  decode(result) {
    const meter = row(result.usage)
    const done = (text?: string, call?: Call) =>
      choice(meter.input_tokens, meter.output_tokens, text, call, result.status === 'incomplete')
    if (result.error || result.status !== 'completed' || !Array.isArray(result.output)) return done()
    let text = '', call: Call | undefined
    for (const item of result.output) {
      if (!record(item) || (item.status && item.status !== 'completed')) return done()
      if (item.type === 'reasoning') continue
      if (item.type === 'function_call' && !call && typeof item.arguments === 'string') {
        call = { name: item.name, args: item.arguments }
      } else if (item.type === 'message' && item.role === 'assistant' && Array.isArray(item.content)) {
        for (const part of item.content) {
          if (!record(part) || part.type !== 'output_text' || typeof part.text !== 'string') return done()
          text += part.text
        }
      } else return done()
    }
    return done(text, call)
  },
}

const anthropic: Codec = {
  headers: key => ({ 'anthropic-version': '2023-06-01', ...(key ? { 'x-api-key': key } : {}) }),
  encode(model, { system, input, tools }, required) {
    return {
      model, system, max_tokens: limit, stream: false, messages: [{ role: 'user', content: input }],
      ...(tools.length ? {
        tools: tools.map(({ name, description, parameters }) => ({ name, description, input_schema: parameters })),
        tool_choice: { type: required ? 'any' : 'auto', disable_parallel_tool_use: true },
      } : {}),
    }
  },
  decode(result) {
    const meter = row(result.usage)
    const stop = result.stop_reason
    const done = (text?: string, call?: Call) => choice(
      total(meter.input_tokens, meter.cache_creation_input_tokens, meter.cache_read_input_tokens),
      meter.output_tokens, text, call, stop === 'max_tokens' || stop === 'model_context_window_exceeded',
    )
    if (result.error || result.role !== 'assistant' || !Array.isArray(result.content)) return done()
    let text = '', call: Call | undefined
    for (const part of result.content) {
      if (!record(part)) return done()
      if (part.type === 'thinking' || part.type === 'redacted_thinking') continue
      if (part.type === 'text' && typeof part.text === 'string') text += part.text
      else if (part.type === 'tool_use' && !call && record(part.input))
        call = { name: part.name, args: part.input }
      else return done()
    }
    return (call ? stop === 'tool_use' : stop === 'end_turn') ? done(text, call) : done()
  },
}

const gemini: Codec = {
  headers: (key): Record<string, string> => key ? { 'x-goog-api-key': key } : {},
  encode(_model, { system, input, tools }, required) {
    return {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: input }] }],
      generationConfig: { maxOutputTokens: limit, candidateCount: 1 },
      ...(tools.length ? {
        tools: [{ functionDeclarations: tools.map(declaration) }],
        toolConfig: { functionCallingConfig: { mode: required ? 'ANY' : 'AUTO' } },
      } : {}),
    }
  },
  decode(result) {
    const meter = row(result.usageMetadata)
    const candidate = single(result.candidates)
    const done = (text?: string, call?: Call) => choice(
      meter.promptTokenCount, total(meter.candidatesTokenCount, meter.thoughtsTokenCount),
      text, call, candidate.finishReason === 'MAX_TOKENS',
    )
    const { role, parts } = row(candidate.content)
    if (result.error || row(result.promptFeedback).blockReason || candidate.finishReason !== 'STOP' ||
        (role && role !== 'model') || !Array.isArray(parts)) return done()
    let text = '', call: Call | undefined
    for (const part of parts) {
      if (!record(part)) return done()
      if (record(part.functionCall) && !call && !part.thought && part.text === undefined &&
          (part.functionCall.args === undefined || record(part.functionCall.args)))
        try {
          call = { name: part.functionCall.name, args: normalizeFields(part.functionCall.name, part.functionCall.args ?? {}) }
        } catch { return done() }
      else if (typeof part.text === 'string' && part.functionCall === undefined) {
        if (!part.thought) text += part.text
      } else return done()
    }
    return done(text, call)
  },
}

const ollama: Codec = {
  headers: bearer,
  encode(model, { system, input, tools }) {
    return {
      model, stream: false, options: { num_predict: limit },
      messages: [{ role: 'system', content: system }, { role: 'user', content: input }],
      ...(tools.length ? { tools: tools.map(fn => ({ type: 'function', function: fn })) } : {}),
    }
  },
  decode(result) {
    const done = (text?: string, call?: Call) =>
      choice(result.prompt_eval_count, result.eval_count, text, call, result.done_reason === 'length')
    const msg = row(result.message)
    if (result.error || result.done !== true || (result.done_reason && result.done_reason !== 'stop') ||
        msg.role !== 'assistant' || (msg.content !== undefined && typeof msg.content !== 'string')) return done()
    if (msg.tool_calls == null || (Array.isArray(msg.tool_calls) && msg.tool_calls.length === 0))
      return done(msg.content)
    const fn = row(single(msg.tool_calls).function)
    if (!record(fn.arguments)) return done()
    return done(msg.content ?? '', { name: fn.name, args: fn.arguments })
  },
}

const native: Record<Exclude<Protocol, 'openai-chat'>, Codec> = {
  'openai-responses': responses, anthropic, gemini, ollama,
}

// OpenAI Chat request body shared by the platform provider and the default
// employee decision adapter. Each caller chooses how strictly tools are required.
export function openAiChatBody(
  { model, system, input, tools }: { model: string; system: string; input: string; tools: readonly object[] },
  toolChoice?: 'required' | 'auto',
) {
  return {
    model,
    stream: false,
    max_tokens: 4096,
    ...(toolChoice ? { tools: tools.map((fn) => ({ type: 'function', function: fn })), tool_choice: toolChoice } : {}),
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: input },
    ],
  }
}

export function wire(target: ModelTarget) {
  const { protocol = 'openai-chat', key = '', model } = target
  const codec = protocol === 'openai-chat' ? undefined : native[protocol]
  if (protocol !== 'openai-chat' && !codec) throw Error('未注册的模型协议。')
  return {
    headers: { 'Content-Type': 'application/json', ...(codec ? codec.headers(key) : bearer(key)) },
    encode: (request: ModelInput, required: boolean) => codec?.encode(model, request, required),
    decode: (data: unknown) => codec ? codec.decode(row(data)) : data,
  }
}
