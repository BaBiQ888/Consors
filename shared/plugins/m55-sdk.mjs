// Consors plugin APIs 1 and 2. No imports, host I/O or code-loading hooks.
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

function pluginId(value) {
  const id = string(value, 64)
  check(
    /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u.test(id),
    '标识应使用小写命名空间，如 studio.terms。',
  )
  return id
}
function release(value) {
  const version = string(value, 17)
  check(
    /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/u.test(version),
    '版本应为三段整数，如 1.0.0。',
  )
  return version
}
function extension(value, id) {
  if (value.api === 1) return {}
  record(value.cost, ['currency', 'perRunMicros'])
  check(
    value.cost.currency === 'USD' && value.cost.perRunMicros === 0,
    '本地市场只支持免费的插件，每次费用请声明为 0 微美元。',
  )
  const deps = value.dependencies
  check(
    Array.isArray(deps) && deps.length <= 8 && Object.keys(deps).length === deps.length,
    '请声明至多 8 项精确版本依赖。',
  )
  const seen = new Set([id])
  const dependencies = Array.from(deps, (dep) => {
    record(dep, ['id', 'version'])
    const key = pluginId(dep.id)
    check(!seen.has(key), '插件不能依赖自身或重复声明依赖。')
    seen.add(key)
    return { id: key, version: release(dep.version) }
  })
  return { dependencies, cost: { currency: 'USD', perRunMicros: 0 } }
}

// Pass only validated, enabled packages for one scope. A dependency is a
// compatibility constraint, never implied consent to execute another package.
export function blockedPlugins(enabled) {
  check(Array.isArray(enabled) && enabled.length <= 56, '插件目录超过工作单容量。')
  const byId = new Map(enabled.map((item) => [item.id, item]))
  check(byId.size === enabled.length, '插件标识重复。')
  const blocked = new Map()
  const checked = new Set()
  const visiting = new Set()
  function visit(item) {
    if (checked.has(item.id)) return blocked.get(item.id)
    if (visiting.has(item.id)) return '循环依赖 ' + item.id
    visiting.add(item.id)
    for (const dep of item.dependencies ?? []) {
      const target = byId.get(dep.id)
      const reason = target?.version === dep.version
        ? visit(target)
        : '缺少可用依赖 ' + dep.id + ' v' + dep.version
      if (reason) {
        blocked.set(item.id, reason)
        break
      }
    }
    visiting.delete(item.id)
    checked.add(item.id)
    return blocked.get(item.id)
  }
  for (const item of enabled) visit(item)
  return blocked
}

// Both dispatch screens and admission use the same rule. Only inspect
// prevalidated manifests, never try to fill gaps by granting extra tools.
export function pluginSelectionIssue(grants) {
  const byOwner = new Map()
  for (const { kind, item, owners } of grants) {
    if (kind !== 'plugin') continue
    for (const owner of owners) {
      if (!byOwner.has(owner)) byOwner.set(owner, [])
      byOwner.get(owner).push(item)
    }
  }
  for (const plugins of byOwner.values()) {
    const failures = blockedPlugins(plugins)
    for (const [id, issue] of failures)
      return id + ' ' + issue + '。请为同一员工一并选择依赖，或取消勾选此插件。'
  }
  return ''
}

export function definePlugin(value) {
  const keys = ['api', 'id', 'name', 'version', 'permissions', 'steps', 'tests']
  record(value, value?.api === 2 ? [...keys, 'dependencies', 'cost'] : keys)
  check(value.api === 1 || value.api === 2, '只支持插件 API 1 或 2。')
  const id = pluginId(value.id)
  const name = string(value.name, 48)
  const version = release(value.version)
  const metadata = extension(value, id)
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
  const plugin = { api: value.api, id, name, version, permissions: grants, steps, tests, ...metadata }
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
