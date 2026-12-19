import { deliveryIntent } from '../domain/employees/plan'
import { validateAccess } from '../domain/employees/agent'
import { validDelegation } from '../domain/office/people'
import { assigned, localAssignments, plannerInput } from '../domain/employees/supervision'
import type { Ticket } from '../contracts/runtime/contracts'
import type { Generator } from '../domain/employees/pi'
import { runMission, type MissionTurn } from '../domain/employees/runMission'
import { validateSource, type Output } from '../domain/platform/work'

export async function runDelegation(
  job: Extract<Ticket, { kind: 'delegate' }>,
  signal: AbortSignal,
  generate?: Generator,
  turn: MissionTurn = (_owner, run) => run(),
): Promise<Output> {
  const { delegation: d, scope, source, prompt, profile, engine } = job
  signal.throwIfAborted()
  if (
    !profile ||
    !validDelegation(d, scope.owner) ||
    scope.task !== job.target ||
    scope.source !== source.id ||
    !['model', 'extract'].includes(engine) ||
    !prompt.trim() ||
    prompt.length > 600
  )
    throw Error('主管或资料授权不匹配')
  validateAccess(profile, 'delegate', engine)
  validateSource(source)
  let args: unknown,
    usage: Output['usage'] = { input: 0, output: 0 }
  if (engine === 'model') {
    if (!generate) throw Error('请通过本机值班服务使用主管模型')
    const res = await turn(scope.owner, () => {
      signal.throwIfAborted()
      return generate(
        {
          prompt,
          role: job.role,
          profile,
          source: plannerInput(d),
          planning: true,
        },
        signal,
      )
    })
    signal.throwIfAborted()
    usage = res.usage
    let call
    try {
      call = JSON.parse(res.body)
    } catch {
      throw Error('模型未返回有效分工')
    }
    if (call?.name !== 'assign_team' || Object.keys(call).length !== 2)
      throw Error('主管只能调用已授权的分工工具')
    args = call.arguments
  } else args = { assignments: localAssignments(d, prompt) }
  const plan = assigned(d, args)
  if (engine === 'model') {
    const { requested, excluded } = deliveryIntent(prompt)
    if (plan.parts.some((p) => excluded.has(p.kind)))
      throw Error('主管模型选择了目标中明确排除的交付项，已停止派工')
    if (requested.some((k) => !plan.parts.some((p) => p.kind === k)))
      throw Error('主管模型遗漏了目标中的交付项，请检查要求或改用本地分工')
  }
  signal.throwIfAborted()
  const output = await runMission({ ...job, plan, engine: 'extract' }, signal, turn)
  return { ...output, plan, usage }
}
