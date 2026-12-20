import { createServer } from 'node:http'
import { webHandler, ports } from './host/bridge.mjs'
import { pageSource } from './host/page.mjs'
const config = ports(process.env)
const page = await pageSource(new URL('../Consors.html', import.meta.url))
const server = createServer(
  { headersTimeout: 10000, requestTimeout: 30000, connectionsCheckingInterval: 1000 },
  webHandler(page, config),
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
