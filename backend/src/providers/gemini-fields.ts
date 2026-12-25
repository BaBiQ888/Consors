import { record } from '../../../shared/contracts/agent-runtime.ts'
import type { ModelInput } from '../application/model-provider.ts'

// Gemini can emit invalid nested JSON inside a string. Expose data fields
// directly in this protocol only. No business action or value is selected here.
export function declaration({ name, description, parameters }: ModelInput['tools'][number]) {
  const original = { name, description, parametersJsonSchema: parameters }
  if (name !== 'business_execute' || !record(parameters) || !record(parameters.properties) ||
      !record(parameters.properties.input) || parameters.properties.input.type !== 'string') return original
  const input = {
    type: 'array', maxItems: 64,
    description: '按目录字段逐项提供参数，key 是英文参数名，value 是字符串。无参数则省略 input。',
    items: {
      type: 'object', additionalProperties: false, required: ['key', 'value'],
      properties: {
        key: { type: 'string', minLength: 1, maxLength: 100 },
        value: { type: 'string', minLength: 1, maxLength: 4096 },
      },
    },
  }
  return {
    name, description: '执行所选业务操作。按业务目录填写字段列表，不得传入凭据、确认状态、公司身份或未知字段。系统核查权限并处理必要确认。',
    parametersJsonSchema: { ...parameters, properties: { ...parameters.properties, input } },
  }
}

// Non-list inputs still pass through the original validator. Reject malformed
// lists without coercion, dropping extra fields or taking the last duplicate.
export function normalizeFields(name: unknown, args: unknown): unknown {
  if (name !== 'business_execute' || !record(args) || !Array.isArray(args.input)) return args
  if (args.input.length > 64) throw Error('业务参数过多。')
  const fields: Record<string, string> = Object.create(null)
  for (const item of args.input) {
    if (!record(item) || Object.keys(item).length !== 2 || !Object.hasOwn(item, 'key') ||
        !Object.hasOwn(item, 'value') || typeof item.key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,99}$/.test(item.key) ||
        typeof item.value !== 'string' || !item.value.trim() || item.value.length > 4096 ||
        Object.hasOwn(fields, item.key)) throw Error('请核对业务参数名和文本，不能重名或附带额外字段。')
    fields[item.key] = item.value
  }
  return { ...args, input: JSON.stringify(fields) }
}
