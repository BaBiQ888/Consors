// Consors plugin API 1. This file has no imports, host I/O or code-loading hooks.
export const maxPackageBytes = 16384
export const maxInputLength = 64000
const permissions = ['selection.read', 'result.transfer', 'result.download']

function check(ok, error) {
  if (!ok) throw new Error(error)
}
function record(value, keys) {
  check(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === keys.length &&
      keys.every((key) => Object.hasOwn(value, key)),
    '插件字段缺失或包含未声明的字段。',
  )
}
function list(items, limit) {
  check(
    Array.isArray(items) &&
      items.length > 0 &&
      items.length <= limit &&
      Object.keys(items).length === items.length,
    '列表为空、缺项或超出数量限制。',
  )
  return items
}
function string(value, limit, multiline = false) {
  check(
    typeof value === 'string' &&
      value.length <= limit &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\ufffd\ud800-\udfff]/u.test(
        value,
      ) &&
      (multiline || (value.trim() === value && !!value && !/[\r\n\t\u2028\u2029]/u.test(value))),
    '插件文本为空、过长或含有不可见控制字符。',
  )
  return value
}
function size(raw) {
  check(
    typeof raw === 'string' &&
      raw.length <= maxPackageBytes &&
      new TextEncoder().encode(raw).length <= maxPackageBytes,
    '插件 JSON 不得超过 16 KiB。',
  )
  return raw
}
function step(value) {
  const op = value?.op
  switch (op) {
    case 'keepAny':
    case 'excludeAny': {
      record(value, ['op', 'words'])
      const words = list(value.words, 16).map((word) => string(word, 40))
      check(new Set(words).size === words.length, '同一步骤的关键词不能重复。')
      return { op, words }
    }
    case 'unique':
      record(value, ['op'])
      return { op }
    case 'limit':
      record(value, ['op', 'count'])
      check(
        Number.isInteger(value.count) && value.count >= 1 && value.count <= 1000,
        '保留行数应为 1 至 1000 的整数。',
      )
      return { op, count: value.count }
    default:
      throw Error('不支持该操作。仅支持筛选、排除、去重和取前若干行。')
  }
}

// Keep original lines, including every qualifier, and track their source locations.
function transform(steps, text) {
  check(
    typeof text === 'string' && text.length <= maxInputLength && text.trim(),
    '请提供非空文本，长度上限为 64000。',
  )
  let rows = text
    .split(/\r\n?|\n/u)
    .map((line, i) => ({ line, number: i + 1 }))
    .filter((row) => row.line.trim())
  const inputCount = rows.length
  for (const rule of steps) {
    if (rule.op === 'unique') {
      const seen = new Set()
      rows = rows.filter(({ line }) => {
        const key = line.trim()
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    } else if (rule.op === 'limit') {
      rows = rows.slice(0, rule.count)
    } else {
      rows = rows.filter(
        ({ line }) => rule.words.some((word) => line.includes(word)) === (rule.op === 'keepAny'),
      )
    }
  }
  return {
    text: rows.map((row) => row.line).join('\n'),
    lines: rows.map((row) => row.number),
    inputCount,
  }
}

export function definePlugin(value) {
  record(value, ['api', 'id', 'name', 'version', 'permissions', 'steps', 'tests'])
  check(value.api === 1, '只支持插件 API 1。')
  const id = string(value.id, 64)
  check(
    /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u.test(id),
    '标识应使用小写命名空间，如 studio.terms。',
  )
  const name = string(value.name, 48)
  const version = string(value.version, 17)
  check(
    /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/u.test(version),
    '版本应为三段整数，如 1.0.0。',
  )
  const requested = list(value.permissions, permissions.length)
  const grants = permissions.filter((item) => requested.includes(item))
  check(
    grants.includes('selection.read') && requested.length === grants.length,
    '必须声明读取选区，且不能重复申请或包含未知权限。',
  )
  const steps = list(value.steps, 12).map(step)
  const tests = list(value.tests, 4).map((test, i) => {
    record(test, ['input', 'expected'])
    const input = string(test.input, 2048, true)
    const expected = string(test.expected, 2048, true)
    check(
      transform(steps, input).text === expected,
      '插件自检未通过，请核对测试 ' + (i + 1) + ' 的期望输出。',
    )
    return { input, expected }
  })
  const plugin = { api: 1, id, name, version, permissions: grants, steps, tests }
  size(JSON.stringify(plugin, null, 2))
  return plugin
}

export function parsePlugin(source) {
  size(source)
  let value
  try {
    value = JSON.parse(source)
  } catch {
    throw Error('无法解析 JSON，请检查插件文件。')
  }
  return definePlugin(value)
}

export function formatPlugin(plugin) {
  return JSON.stringify(definePlugin(plugin), null, 2)
}

// For authors to test their own package. The workbench separately requires one-time consent.
export function runPlugin(plugin, text) {
  return transform(definePlugin(plugin).steps, text)
}
