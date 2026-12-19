import type { HistoryEntry, ToolAudit, ToolDefinition } from './types.ts'
import { exact } from './schema.ts'
import { toolErrorCode, toolRisk, validToolVersion } from './tool-contract.ts'

// One receipt belongs to one platform call. Counts describe the returned
// observation, never provider billing, raw payload size or private arguments.
export function auditTool(
  tool: { contract?: ToolDefinition['contract'] | ToolAudit } | undefined,
  code: string,
  result?: string,
  truncated = false,
): { audit?: ToolAudit } {
  const contract = tool?.contract
  if (!contract && code !== 'TOOL_UNAVAILABLE') return {}
  if (code === 'OK' && result === undefined) throw Error('工具未返回可用结果。')
  const { family, version, risk, approval } = contract ?? {
    family: 'unknown', version: 'unknown', risk: 'unknown', approval: 'none',
  }
  return {
    audit: {
      family, version, risk, approval, code,
      bytes: code === 'OK' && result !== undefined ? Buffer.byteLength(result) : 0,
      truncated: code === 'OK' && truncated,
    },
  }
}

const keys = ['family', 'version', 'risk', 'approval', 'code', 'bytes', 'truncated']
const families = ['builtin', 'plugin', 'skill', 'mcp', 'team', 'memory', 'experience', 'rework']

// Old journals contain no audit field. For new receipts, reject extra data
// and impossible outcomes before a persisted entry is exposed to the desk.
export function validToolAudit(e: HistoryEntry) {
  if (e.audit === undefined) return true
  if (!exact(e.audit, keys) || !e.call || !e.name) return false
  const { family, version, risk, approval, code, bytes, truncated } = e.audit
  if (
    !validToolVersion(version) ||
    typeof truncated !== 'boolean' || !Number.isSafeInteger(bytes) ||
    approval !== (family === 'mcp' ? 'each' : 'none')
  ) return false
  if (family === 'unknown') {
    if (risk !== 'unknown' || version !== 'unknown' || code !== 'TOOL_UNAVAILABLE') return false
  } else if (!families.includes(family) || risk !== toolRisk(family, e.name)) return false
  if (e.type === 'tool')
    return code === 'OK' && typeof e.text === 'string' && e.text.length <= 30000 &&
      bytes > 0 && bytes === Buffer.byteLength(e.text)
  if (bytes !== 0 || truncated) return false
  if (e.type === 'approval') return family === 'mcp' && code === 'APPROVAL_REQUIRED'
  if (e.type === 'help') return family === 'mcp' && code === 'TOOL_REJECTED'
  return e.type === 'error' && toolErrorCode({ code }) === code
}
