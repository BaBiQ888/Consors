import { modelInfo } from '../../../infrastructure/transport/http'
import { profileOf, type Ability } from '../../../../shared/domain/employees/agent'
import { autonomousSwitch } from '../../../../shared/contracts/work-order'
import type { Staff } from '../../../../shared/domain/office/model'
import type { Generator, ModelInfo, Job } from '../../../../shared/domain/employees/pi'
import { runPi as run } from '../../../../shared/domain/employees/pi'
export * from '../../../../shared/domain/employees/pi'
export function gateway(staff?: Staff, capability?: Ability | 'autonomous'): ModelInfo | null {
  const p = staff ? profileOf(staff) : undefined
  if (p && (p.model === null || (capability === 'autonomous'
    ? !autonomousSwitch(p)
    : capability && !p.tools.includes(capability)))) return null
  return modelInfo(p?.model || undefined, p?.system || '')
}
// The page never calls a model itself. With the local service running, model work
// goes through its duty queue; the page only runs extracts while offline.
export const offlineModel: Generator = async () => {
  throw Error('当前是单文件版，请通过本地模型服务启动，或改用资料摘录。')
}
export { currentModel } from '../../../infrastructure/transport/http'
export function runPi(job: Job) {
  return run({ ...job, generate: job.generate ?? offlineModel })
}
