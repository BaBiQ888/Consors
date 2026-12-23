import { isEntry } from './is-entry.mjs'
// Read-only check for a machine hosting the cloud-only service or for the
// loopback end of its private SSH tunnel. No account, data, or model is used.

export async function checkStation(port = '4400', { jobs = false } = {}) {
  if (!/^\d{4,5}$/.test(String(port)) || Number(port) < 1024 || Number(port) > 65535)
    throw Error('请填写 1024 至 65535 之间的同步站端口。')
  const origin = 'http://127.0.0.1:' + Number(port)
  const options = {
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(8000),
  }
  const response = await fetch(origin + '/', options)
  if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html'))
    throw Error('未找到同步站首页。请确认服务或本地转发已启动，且两端端口相同。')
  const head = (await response.text()).split('</head>', 1)[0]
  const token = head.match(/<meta name="consors-cloud" data-token="([a-f0-9]{48})">/)?.[1]
  if (!token || head.includes('name="consors-duty"') || head.includes('name="consors-gateway"'))
    throw Error('请仅连接以 --cloud 独立启动的同步站，不要转发含模型、值班或工具的工作台。')
  // Both checks must use the same page token. A restart invalidates it.
  const query = (action) => fetch(origin + '/api/cloud', {
    ...options,
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Consors': token },
    body: JSON.stringify({ action }),
  })
  const reply = await query('station')
  const code = (await reply.json().catch(() => null))?.station
  if (!reply.ok || typeof code !== 'string' || !/^[a-f0-9]{12}$/.test(code))
    throw Error('同步站未返回有效连接码。请核对服务版本、Host 和 Origin。')
  if (!jobs) return { origin, code }
  const queue = await query('jobsHealth')
  const result = await queue.json().catch(() => null)
  if (!queue.ok || result?.service !== 'cloud-jobs' || result.version !== 1 || result.ready !== true)
    throw Error('任务队列未就绪。若站点刚重启，请重新核对连接码和队列。')
  return { origin, code, ready: true }
}

if (isEntry(import.meta.url)) {
  try {
    const { origin, code } = await checkStation(process.argv[2])
    console.log('已连接独立同步站', origin)
    console.log('本站连接码', code, '· 请在另一台 Mac 上核对同一个码。服务重启后会更换。')
  } catch (error) {
    console.error(
      error.name === 'Error' ? error.message : '连接失败，请确认独立同步站或本机端口转发正在运行。',
    )
    process.exitCode = 1
  }
}
