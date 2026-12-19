export const leaseMs60 = 15_000
export const hardLimit = 120_000
const attempts = 3
export const credential = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
export const text = (s, max) =>
  typeof s === 'string' &&
  s.length <= max &&
  s.trim() &&
  s.isWellFormed() &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffd]/.test(s)
export const title = (s, max) => text(s, max) && !/[\r\n\t]/.test(s)
const record = (s) => !!s && typeof s === 'object' && !Array.isArray(s)
export function check(ok, status = 400, message = '请检查调度操作和参数。') {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
export function fields(cmd, keys) {
  check(record(cmd) && Object.keys(cmd).every((k) => keys.includes(k)))
}

export function permission60(command) {
  switch (command?.op) {
    case 'list':
      return 'read'
    case 'register':
    case 'local':
    case 'revoke':
      return 'manage'
    case 'submit':
    case 'cancel':
      return 'dispatch'
    default:
      check(false, 400, '不支持该调度操作。')
  }
}

// Both the worker and the accepting station run the same bounded pure rules.
// The station verifies outputs before recording a billable completion.
export function execute60({ text: source, kind = 'seats', goal }) {
  check(text(source, 12000) && text(goal, 500), 400, '请填写任务目标和原文。')
  const rows = source
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (kind === 'seats') {
    const lines = []
    let total = 0
    for (const hall of ['东厅', '西厅']) {
      const matches = rows.filter((row) => row.includes(hall))
      const parts =
        matches.length === 1 &&
        matches[0].match(/^(东厅|西厅)\s*可预约\s*([0-9]{1,7})\s*席[。.!！]?$/)
      check(parts && parts[1] === hall, 400, '需要东厅和西厅各一条明确的预约名额，格式见市集示例。')
      lines.push(matches[0])
      total += Number(parts[2])
    }
    return [...lines, '可预约合计 ' + total + ' 席。'].join('\n')
  }
  check(kind === 'summary')
  const pairs = (s) =>
    new Set(Array.from(s.toLowerCase().matchAll(/(?=([\p{L}\p{N}]{2}))/gu), (m) => m[1]))
  const words = pairs(goal)
  const picks = rows
    .map((row, index) => ({
      row,
      index,
      score: [...pairs(row)].filter((word) => words.has(word)).length,
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 8)
    .sort((a, b) => a.index - b.index)
  check(picks.length, 400, '目标与原文没有连续两个字的匹配，请核对关键词。')
  return picks.map((p) => p.row).join('\n')
}

export function leaseDecision(job, now, canDispatch) {
  if (!canDispatch) return { status: 'cancelled', reason: '派单权限已撤销' }
  if (job.status !== 'running' || (job.until > now && !job.revoked)) return
  if (job.attempts >= attempts) return { status: 'failed', reason: '三次领取后仍未能按时交付' }
  return { status: 'queued', reason: job.revoked ? '节点已撤销，等待接管' : '租约到期，等待接管' }
}
