import { ModelConnections } from './application/model-connections.ts'
import { modelFile } from './infrastructure/storage/model-connections.ts'
import { storageMode } from './infrastructure/storage/config.ts'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { reloadApplications } from './bootstrap/open-apps.ts'
import { options, services } from './bootstrap/services.ts'
import { localHandler } from './bootstrap/handler.ts'
import { httpListener } from './http/gateway.ts'
import { execFile } from 'node:child_process'

let active: Awaited<ReturnType<typeof services>> | undefined
try {
  try {
    process.loadEnvFile('.env.local')
  } catch (e) {
    if (!(e instanceof Error) || !('code' in e) || e.code !== 'ENOENT') throw Error('无法读取 .env.local')
  }
  const opts = options(process.argv.slice(2), process.env)
  // This machine credential belongs to the gateway alone. Keep process.env
  // identity intact for local adapters, but never pass it to child processes.
  const appsFile = process.env.CONSORS_OPEN_WORK_APPS_FILE
  delete process.env.CONSORS_OPEN_WORK_APPS_FILE
  delete process.env.CONSORS_OPEN_WORK
  const { settings, only, tools, apiOnly } = opts
  const connections = !only && !process.env.CONSORS_CONTAINER && process.env.CONSORS_MODEL_SETUP !== 'off'
    ? new ModelConnections(settings, modelFile('.consors-models.local.json'),
      storageMode(process.env) === 'postgres' || !!settings.openWork || !!settings.openApps)
    : undefined
  const html = apiOnly ? null : await readFile(new URL('../../Consors.html', import.meta.url), 'utf8')
  active = await services(opts, process.env, '.consors')
  const { duty, cloud, harness, close } = active
  const server = createServer(
    { headersTimeout: 10000, requestTimeout: 30000, connectionsCheckingInterval: 1000 },
    httpListener(localHandler(settings, html, fetch, duty, cloud, harness, connections?.request), settings),
  )
  const apps = settings.openApps
  if (apps && appsFile) {
    const reload = () => {
      try {
        reloadApplications(apps, appsFile)
        console.log('开放应用授权已更新。')
      } catch {
        console.error('开放应用授权更新失败，原授权仍有效。')
      }
    }
    process.on('SIGHUP', reload)
    server.once('close', () => process.off('SIGHUP', reload))
  }
  server.maxConnections = 128
  server.timeout = 180000
  server.once('close', close)
  const stop = () => {
    server.close()
    server.closeAllConnections()
    close()
  }
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, stop)
  server.once('error', (e: NodeJS.ErrnoException) => {
    console.error('本机服务启动失败', e.code)
    close()
    process.exitCode = 1
  })
  const host = only && process.env.CONSORS_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1'
  server.listen(settings.port, host, () => {
    if (tools) console.log('本机工具已启用。请在工作台打开「技能市场」核对连接并授权。')
    console.log(
      apiOnly ? 'Consors API 已启动' : 'Consors 已启动，请打开',
      settings.origin,
      only
        ? '\n独立同步服务 · 监听本机端口 ' + settings.port
        : settings.model
          ? '\n模型 ' + settings.model + ' · ' + new URL(settings.endpoint).origin
          : '\n本机 Pi 值班中 · 未配置模型',
      '\n按 Ctrl+C 停止',
    )
    process.send?.('ready')
    if (!apiOnly && process.platform === 'darwin' && process.argv.includes('--open')) {
      execFile('/usr/bin/open', [settings.origin], (e) => {
        if (e) console.log('请手动打开', settings.origin)
      })
    }
  })
} catch (err) {
  active?.close()
  console.error(
    err instanceof Error && 'errcode' in err && err.errcode === 5
      ? '值班数据库已在使用，请打开已启动的 Consors 服务。'
      : err instanceof Error && 'code' in err && err.code === 'ERR_INVALID_URL'
        ? '模型地址格式不正确'
        : err instanceof Error ? err.message : '服务启动失败。',
  )
  process.exitCode = 1
}
