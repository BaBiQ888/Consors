import { createServer } from 'node:http'
import { openDuty, rates } from './duty.mjs'
import { readFile, mkdir } from 'node:fs/promises'
import { config, createHandler, httpListener } from './gateway.mjs'
try {
  try {
    process.loadEnvFile('.env.local')
  } catch (err) {
    if (err.code !== 'ENOENT') throw Error('无法读取 .env.local')
  }
  const settings = config(process.env, true)
  const html = await readFile(new URL('../Consors.html', import.meta.url), 'utf8')
  await mkdir('.consors', { recursive: true, mode: 0o700 })
  const duty = openDuty({ path: '.consors/duty.sqlite', settings, prices: rates(process.env) })
  const server = createServer(httpListener(createHandler(settings, html, fetch, duty), settings))
  server.on('close', () => duty.close())
  server.on('error', (err) => {
    console.error('本机服务启动失败', err.code)
    duty.close()
    process.exitCode = 1
  })
  server.listen(settings.port, '127.0.0.1', () =>
    console.log(
      'Consors 已启动，请打开',
      settings.origin,
      settings.model
        ? '\n模型 ' + settings.model + ' · ' + new URL(settings.endpoint).origin
        : '\n本机 Pi 值班中 · 未配置模型',
      '\n按 Ctrl+C 停止',
    ),
  )
} catch (err) {
  console.error(
    err.errcode === 5
      ? '值班数据库已在使用，请打开已启动的 Consors 服务。'
      : err.code === 'ERR_INVALID_URL'
        ? '模型地址格式不正确'
        : err.message,
  )
  process.exitCode = 1
}
