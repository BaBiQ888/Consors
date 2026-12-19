import { chosenModel, providerInput } from '../../../application/generation.mjs'
import {
  numberedSource,
  validDelegation,
  plannerInput,
  validPlan,
  validStyle,
  validateAccess,
} from '../../../generated/worker.mjs'
import { cost } from '../domain/budget.mjs'
const validId = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const field = (v, n) => typeof v === 'string' && v.trim() && v.length <= n
const terminal = new Set(['done', 'needsInput', 'failed', 'cancelled', 'uncertain'])
function check(condition, message = '请检查任务编号和授权资料') {
  if (!condition) throw Object.assign(Error(message), { name: 'DutyError' })
}
function validate(j, company, settings) {
  check(
    j &&
      validId(j.id) &&
      validId(j.target) &&
      [
        'delegate',
        'agent',
        'private',
        'mission',
        'audit',
        'reply',
        'revision',
        'article',
        'cover',
      ].includes(j.kind),
  )
  const { scope, source } = j
  check(
    scope?.company === company &&
      validId(scope.owner) &&
      validId(scope.task) &&
      validId(scope.source),
  )
  check(source?.id === scope.source && field(source.name, 150) && field(source.text, 30000))
  check(
    field(j.role, 20) && field(j.name, 128) && field(j.prompt, j.engine === 'model' ? 1200 : 3000),
  )
  check(['model', 'extract'].includes(j.engine))
  try {
    if (j.profile !== undefined || j.kind === 'agent' || j.kind === 'delegate')
      validateAccess(j.profile, j.kind, j.engine)
    if (j.engine === 'model')
      check(
        j.name === chosenModel(settings, j.profile, j.kind) && j.kind !== 'cover',
        '模型配置已变更，请重新授权',
      )
  } catch (e) {
    check(false, e.message)
  }
  if (j.kind === 'delegate')
    check(
      j.target === scope.task &&
        field(j.prompt, 600) &&
        validDelegation(j.delegation, scope.owner) &&
        j.plan === undefined,
      '请检查主管与协作范围',
    )
  if (j.kind === 'mission')
    check(
      j.engine === 'extract' && j.target === scope.task && validPlan(j.plan, scope.owner),
      '请检查团队派工计划',
    )
  if (j.style !== undefined && (j.kind === 'private' || j.kind === 'agent'))
    check(j.engine === 'extract' && validStyle(j.style))
  if (j.kind === 'audit') {
    try {
      numberedSource(source.text)
    } catch {
      check(false, '请检查核查资料')
    }
  }
  if (j.kind === 'agent' || j.kind === 'private' || j.kind === 'audit')
    check(j.target === scope.task)
  if (j.kind === 'reply') check(j.engine === 'model' && j.id === scope.task)
  if (j.kind === 'revision') check(j.id === scope.task && field(j.feedback?.note, 800))
  if (j.kind === 'article') {
    const d = j.designer
    check(
      j.target === scope.source &&
        field(j.title, 100) &&
        ['feature', 'story'].includes(j.decision?.route),
    )
    check(j.decision.route !== 'story' || field(j.decision.evidence, 800))
    check(
      d?.company === company &&
        validId(d.owner) &&
        d.owner !== scope.owner &&
        validId(d.task) &&
        d.source === scope.task,
    )
  }
}
function allocation(prices, j, preference = '') {
  const bytes = Buffer.byteLength(
    providerInput({
      role: j.role,
      prompt: j.prompt,
      source: j.kind === 'delegate' ? plannerInput(j.delegation) : j.source.text,
      audit: j.kind === 'audit',
      auto: j.kind === 'agent',
    }),
  )
  return cost(prices, {
    input:
      bytes +
      Buffer.byteLength(j.profile?.system || '') +
      (preference ? Buffer.byteLength(JSON.stringify(preference)) + 256 : 0) +
      (j.kind === 'agent' ? 4096 : j.kind === 'audit' ? 3072 : 1024),
    output: 4096,
  })
}
export { validId, terminal, check, validate, allocation }
