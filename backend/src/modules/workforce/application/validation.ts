import { assistantOwner, assistantInstruction, companyTools, staffingInstruction, staffingTools } from '../../../../../shared/contracts/company-assistant.ts'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import type { Ticket } from '../../../generated/worker.js'
import type { Prices } from '../domain/budget.ts'
import type { Settings } from '../ports.ts'
import { chosenModel, providerInput } from '../../../application/generation-policy.ts'
import {
  validAgent,
  numberedSource,
  validDelegation,
  plannerInput,
  validPlan,
  validStyle,
  validateAccess,
} from '../../../generated/worker.js'
import { cost } from '../domain/budget.ts'
const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const field = (v: unknown, n: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= n
const terminal = new Set(['done', 'needsInput', 'failed', 'cancelled', 'uncertain'])
function check(condition: unknown, message = '请检查任务编号和授权资料'): asserts condition {
  if (!condition) throw Object.assign(Error(message), { name: 'DutyError' })
}
function validate(j: unknown, company: string, settings: Settings): asserts j is Ticket {
  check(
    record(j) &&
      validId(j.id) &&
      validId(j.target) && typeof j.kind === 'string' &&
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
  check(j.chatOnly === undefined || (j.chatOnly === true && j.kind === 'private' && j.engine === 'model'))
  check(j.staffing === undefined || (j.staffing === true && j.kind === 'private' &&
    j.engine === 'model' && !!j.profile && !j.chatOnly && record(scope) && scope.owner !== assistantOwner))
  const access = j.staffing ? 'delegate' : j.chatOnly ? 'chat' : j.kind
  check(
    record(scope) && scope.company === company &&
      validId(scope.owner) &&
      validId(scope.task) &&
      validId(scope.source),
  )
  if (scope.owner === assistantOwner)
    check(j.kind === 'private' && j.engine === 'model' && j.omitPreference === true &&
      (!j.chatOnly || !!j.profile))
  check(record(source) && source.id === scope.source && field(source.name, 150) && field(source.text, 30000))
  check(
    field(j.role, 20) && field(j.name, 128) && field(j.prompt, j.engine === 'model' ? 1200 : 3000),
  )
  check(j.engine === 'model' || j.engine === 'extract')
  try {
    if (j.profile !== undefined || j.kind === 'agent' || j.kind === 'delegate') {
      check(validAgent(j.profile), '无效的 AI 设置')
      validateAccess(j.profile, access, j.engine)
    }
    if (j.engine === 'model')
      check(
        j.name === chosenModel(settings, j.profile, access) && j.kind !== 'cover',
        '模型配置已变更，请重新授权',
      )
  } catch (e) {
    check(false, e instanceof Error ? e.message : undefined)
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
  if (j.kind === 'revision') check(j.id === scope.task && record(j.feedback) && field(j.feedback.note, 800))
  if (j.kind === 'article') {
    const d = j.designer
    check(
      j.target === scope.source &&
        field(j.title, 100) &&
        record(j.decision) && (j.decision.route === 'feature' || j.decision.route === 'story'),
    )
    check(j.decision.route !== 'story' || field(j.decision.evidence, 800))
    check(
      record(d) && d.company === company &&
        validId(d.owner) &&
        d.owner !== scope.owner &&
        validId(d.task) &&
        d.source === scope.task,
    )
  }
}
type TeamStep = Pick<Ticket, 'role' | 'profile' | 'prompt'> & { kind: 'private'; source: { text: string } }
const managementBytes = Buffer.byteLength(assistantInstruction + JSON.stringify(companyTools))
function allocation(prices: Prices, j: Ticket | TeamStep, preference = '') {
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
      ('scope' in j && j.scope.owner === assistantOwner && !j.chatOnly ? managementBytes : 0) +
      ('staffing' in j && j.staffing ? Buffer.byteLength(staffingInstruction + JSON.stringify(staffingTools)) : 0) +
      Buffer.byteLength(j.profile?.system || '') +
      (preference ? Buffer.byteLength(JSON.stringify(preference)) + 256 : 0) +
      (j.kind === 'agent' ? 4096 : j.kind === 'audit' ? 3072 : 1024),
    output: 4096,
  })
}
export { validId, terminal, check, validate, allocation }
