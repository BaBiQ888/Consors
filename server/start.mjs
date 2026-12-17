import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { config, createHandler, httpListener } from './gateway.mjs'
try {
  try {
    process.loadEnvFile('.env.local')
  } catch (err) {
    if (err.code !== 'ENOENT') throw Error('无法读取 .env.local')
  }
  const settings = config(process.env)
  const html = await readFile(new URL('../Consors.html', import.meta.url), 'utf8')
  const server = createServer(httpListener(createHandler(settings, html), settings))
  server.on('error', (err) => {
    console.error('本机服务启动失败', err.code)
    process.exitCode = 1
  })
  server.listen(settings.port, '127.0.0.1', () =>
    console.log(
      'Consors 已启动，请打开',
      settings.origin,
      '\n模型',
      settings.model,
      '·',
      new URL(settings.endpoint).origin,
      '\n按 Ctrl+C 停止',
    ),
  )
} catch (err) {
  console.error(err instanceof TypeError ? '模型地址格式不正确' : err.message)
  process.exitCode = 1
}
