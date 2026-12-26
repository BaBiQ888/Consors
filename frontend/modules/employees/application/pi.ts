import { modelInfo } from '../../../infrastructure/transport/http'
import { invoke } from '../../../infrastructure/transport/models'
import { profileOf, type Ability } from '../../../../shared/domain/employees/agent'
import { autonomousSwitch } from '../../../../shared/contracts/work-order'
import type { Staff } from '../../../../shared/domain/office/model'
import type { ModelInfo, Job } from '../../../../shared/domain/employees/pi'
import { runPi as run } from '../../../../shared/domain/employees/pi'
export * from '../../../../shared/domain/employees/pi'
export function gateway(staff?: Staff, capability?: Ability | 'autonomous'): ModelInfo | null {
  const p = staff ? profileOf(staff) : undefined
  if (p && (p.model === null || (capability === 'autonomous'
    ? !autonomousSwitch(p)
    : capability && !p.tools.includes(capability)))) return null
  return modelInfo(p?.model || undefined, p?.system || '')
}
export { invoke }
export { currentModel } from '../../../infrastructure/transport/http'
export function runPi(job: Job) {
  return run({ ...job, generate: job.generate ?? invoke })
}
