export const check = (ok, message = '请检查工具定义和员工授权。') => {
  if (!ok) throw Error(message)
}
export const object = (v) =>
  !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype
export const exact = (v, keys) =>
  object(v) && Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k))
const clean = (v) =>
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v)
export const text = (v, n) => typeof v === 'string' && v.length <= n && v.trim() && clean(v)
export const id = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const safeKey = (k) => text(k, 160) && !['__proto__', 'constructor', 'prototype'].includes(k)
const simple = (v) =>
  v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)
const common = ['type', 'title', 'description', 'default', 'examples', 'enum', 'const', '$schema']
const fields = {
  object: ['properties', 'required', 'additionalProperties'],
  array: ['items', 'minItems', 'maxItems'],
  string: ['minLength', 'maxLength'],
  number: ['minimum', 'maximum'],
  integer: ['minimum', 'maximum'],
  boolean: [],
  null: [],
}

// Deliberately bounded JSON Schema dialect. Never compile patterns or fetch references
// from a connector. Reject constraints we cannot enforce before any external call.
function schema(s, depth = 0) {
  const unsupported = '工具参数定义不受支持，请检查 MCP 的 JSON Schema。'
  check(
    depth < 12 && object(s) && typeof s.type === 'string' && Object.hasOwn(fields, s.type),
    unsupported,
  )
  const keys = fields[s.type]
  check(
    Object.keys(s).every((k) => keys.includes(k) || common.includes(k)),
    unsupported,
  )
  for (const k of ['title', 'description', '$schema']) {
    if (s[k] !== undefined) check(typeof s[k] === 'string' && clean(s[k]), unsupported)
  }
  if (s.enum !== undefined)
    check(Array.isArray(s.enum) && s.enum.length && s.enum.every(simple), unsupported)
  if (s.const !== undefined) check(simple(s.const), unsupported)
  if (s.type === 'object') {
    const props = s.properties === undefined ? {} : s.properties
    check(object(props) && Object.keys(props).every(safeKey), unsupported)
    if (s.required !== undefined)
      check(
        Array.isArray(s.required) && s.required.every((k) => safeKey(k) && Object.hasOwn(props, k)),
        unsupported,
      )
    if (s.additionalProperties !== undefined)
      check(typeof s.additionalProperties === 'boolean', unsupported)
    for (const sub of Object.values(props)) schema(sub, depth + 1)
  } else {
    if (s.type === 'array') schema(s.items, depth + 1)
    for (const k of keys)
      if (k !== 'items' && s[k] !== undefined) {
        check(
          k === 'minimum' || k === 'maximum'
            ? Number.isFinite(s[k])
            : Number.isSafeInteger(s[k]) && s[k] >= 0,
          unsupported,
        )
      }
  }
}

function value(s, v, depth = 0) {
  const invalid = '工具参数类型、长度或取值范围不正确。'
  check(depth < 14, invalid)
  if (s?.enum) check(s.enum.includes(v), invalid)
  if (s && Object.hasOwn(s, 'const')) check(v === s.const, invalid)
  if (object(v)) {
    check(!s || s.type === 'object', invalid)
    check(!s?.required || s.required.every((k) => Object.hasOwn(v, k)), '缺少工具必填参数。')
    for (const [k, item] of Object.entries(v)) {
      check(safeKey(k), invalid)
      const known = Object.hasOwn(s?.properties || {}, k)
      check(known || s?.additionalProperties !== false, '工具参数包含未知字段。')
      value(known ? s.properties[k] : undefined, item, depth + 1)
    }
  } else if (Array.isArray(v)) {
    check(!s || s.type === 'array', invalid)
    check(!(v.length < s?.minItems || v.length > s?.maxItems), invalid)
    for (const item of v) value(s?.items, item, depth + 1)
  } else {
    check(
      simple(v) &&
        (!s ||
          (v === null
            ? s.type === 'null'
            : s.type === typeof v || (s.type === 'integer' && Number.isSafeInteger(v)))),
      invalid,
    )
    if (typeof v === 'string') {
      const length = Array.from(v).length
      check(clean(v) && !(length < s?.minLength || length > s?.maxLength), invalid)
    }
    if (typeof v === 'number') check(!(v < s?.minimum || v > s?.maximum), invalid)
  }
}

export function validateArgs69(tool, args) {
  check(object(args) && tool?.parameters?.type === 'object', '工具参数应为 JSON 对象。')
  schema(tool.parameters)
  value(tool.parameters, args)
  check(Buffer.byteLength(JSON.stringify(args)) <= 24000, '工具参数超过 24,000 字节。')
}

export function mcpSchema(item) {
  let result
  try {
    result = JSON.parse(item.schema)
  } catch {
    throw Error('MCP 参数定义无效。')
  }
  check(result?.type === 'object', 'MCP 参数定义需要对象类型。')
  schema(result)
  // Only pass constraints and documentation to the model. Connector defaults
  // and examples may contain data from a different workspace.
  function discardExamples(node) {
    delete node.examples
    delete node.default
    delete node.$schema
    if (node.items) discardExamples(node.items)
    for (const child of Object.values(node.properties ?? {})) discardExamples(child)
  }
  discardExamples(result)
  return result
}
