import { isEntry } from './is-entry.mjs'
// A read-only, account-free probe of the private station and its task worker.
import { checkStation } from './m31-check.mjs'

export async function checkJobs(port = '4400') {
  return checkStation(port, { jobs: true })
}

if (isEntry(import.meta.url)) {
  try {
    const { origin, code } = await checkJobs(process.argv[2])
    console.log('独立同步站任务队列已就绪', origin, '· 连接码', code)
  } catch (error) {
    console.error(error.name === 'Error' ? error.message : '检查失败，请核对同步站及本机端口转发。')
    process.exitCode = 1
  }
}
