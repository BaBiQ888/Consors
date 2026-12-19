import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { webHandler, ports } from './host/bridge.mjs'
const config = ports(process.env)
const html = await readFile(new URL('../Consors.html', import.meta.url), 'utf8')
const server = createServer(
  { headersTimeout: 10000, requestTimeout: 30000, connectionsCheckingInterval: 1000 },
  webHandler(html, config),
)
server.maxConnections = 128
server.timeout = 180000
server.on('error', (e) => {
  console.error('网页启动失败', e.code)
  process.exitCode = 1
})
server.listen(config.web, '127.0.0.1', () => {
  console.log('Consors 网页 · http://127.0.0.1:' + config.web)
  process.send?.('ready')
})
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    server.close()
    server.closeAllConnections()
  })
