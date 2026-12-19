import { isEntry } from './is-entry.mjs'
// A read-only, account-free probe of the private station and its task worker.
import { checkStation } from './m31-check.mjs'

export async function checkJobs(port = '4400') {
  const { origin, code } = await checkStation(port)
  const options = {
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(8000),
  }
  const page = await fetch(origin + '/', options)
  const head = (await page.text()).split('</head>', 1)[0]
  const token = head.match(/<meta name="consors-cloud" data-token="([a-f0-9]{48})">/)?.[1]
  if (
    !page.ok ||
    !token ||
    head.includes('name="consors-duty"') ||
    head.includes('name="consors-gateway"')
  )
    throw Error('未找到独立同步站，请核对启动方式和端口。')
  const reply = await fetch(origin + '/api/cloud', {
    ...options,
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Consors': token },
    body: JSON.stringify({ action: 'jobsHealth' }),
  })
  const result = await reply.json().catch(() => null)
  if (
    !reply.ok ||
    result?.service !== 'cloud-jobs' ||
    result.version !== 1 ||
    result.ready !== true
  )
    throw Error('任务队列未就绪。请核对站点版本、数据库可用性和服务日志。')
  return { origin, code, ready: true }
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
