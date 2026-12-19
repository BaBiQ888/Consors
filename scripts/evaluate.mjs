// Keep the command line a thin host. Never print configuration or provider errors.
import { evaluateCommand } from '../backend/dist/modules/evaluation/controller.js'

const controller = new AbortController()
const stop = () => controller.abort()
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
try {
  const result = await evaluateCommand(process.argv.slice(2), process.env, controller.signal)
  console.log(JSON.stringify(result, null, 2))
  if ('summary' in result && result.summary.passed !== result.summary.total) process.exitCode = 1
  if (controller.signal.aborted) process.exitCode = 130
} catch {
  console.error(controller.signal.aborted
    ? '评测已中止，请先核对在途请求和用量。'
    : '评测未完成。请核对参数、模型配置和授权预算。结果不明时请先核账，勿直接重发。')
  process.exitCode = controller.signal.aborted ? 130 : 2
} finally {
  process.removeListener('SIGINT', stop)
  process.removeListener('SIGTERM', stop)
}
