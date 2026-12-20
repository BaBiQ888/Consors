import { request } from 'node:http'
import { pathToFileURL } from 'node:url'

// An empty machine command must be rejected by the station before claiming any
// work. This reaches the service worker without downloading the HTML workspace.
export function probe(port, origin) {
  return new Promise((resolve) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/worker60',
        method: 'POST',
        signal: AbortSignal.timeout(3000),
        headers: {
          Host: origin ? new URL(origin).host : '127.0.0.1:' + port,
          'Content-Type': 'application/json',
        },
      },
      (res) => {
        res.on('error', () => resolve(false))
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          text += chunk
          if (text.length > 256) res.destroy()
        })
        res.on('close', () =>
          resolve(
            res.complete && res.statusCode === 403 && text === '{"error":"节点请求未完成。"}',
          ),
        )
      },
    )
    req.on('error', () => resolve(false))
    req.end('{}')
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.CONSORS_CLOUD_PORT || 4400)
  const ok = Number.isInteger(port) && port >= 1024 && port <= 65535 &&
    await probe(port, process.env.CONSORS_CLOUD_ORIGIN)
  process.exitCode = ok ? 0 : 1
}
