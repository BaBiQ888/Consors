import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import { ModelConnections } from '../application/model-connections.ts'
import { modelFile } from '../infrastructure/storage/model-connections.ts'
import { DesktopWorkspace } from '../infrastructure/storage/desktop-workspace.ts'
import { requireState, WorkspaceError } from '../infrastructure/storage/desktop-files.ts'
import { options, services } from './services.ts'
import { localHandler } from './handler.ts'
import { DesktopActivity } from './desktop-activity.ts'
import { DesktopChannel } from './desktop-channel.ts'
import { DesktopUpdates } from '../infrastructure/updates/desktop-updates.ts'
import { channel } from '../infrastructure/updates/manifest.ts'
import { prepare } from '../infrastructure/updates/platform.ts'

// Only the packaged child changes directory. The browser, cloud station and
// existing CLI keep their original startup and storage contracts.
export class DesktopRuntime {
  private readonly root = process.cwd()
  private readonly workspace: DesktopWorkspace
  private live?: { activity: DesktopActivity; channel: DesktopChannel; close: () => Promise<unknown>; client: string; canSnapshot: () => boolean }
  private busy = false
  private running = 0

  private readonly updates: DesktopUpdates

  constructor(build: string, settings?: string) {
    this.workspace = new DesktopWorkspace(this.root, build)
    const config = settings ? channel(JSON.parse(settings), process.platform + '-' + process.arch) : undefined
    requireState(!config || config.version === build)
    this.updates = new DesktopUpdates(this.root, config, prepare)
  }

  private async start(input: Record<string, unknown>) {
    const { root, ...binding } = this.workspace.link(input)
    if (this.live) {
      requireState(this.live.client === binding.client && this.workspace.focus)
      await this.live.activity.baseline(this.workspace.focus)
      return binding
    }
    const station = join(this.root, '.consors')
    mkdirSync(station, { recursive: true, mode: 0o700 })
    process.chdir(root)
    const opts = options(['--api-only'], {})
    const connections = new ModelConnections(opts.settings,
      modelFile(join(this.root, '.consors-models.local.json')), false)
    const resources = await services(opts, {}, '.consors', station)
    try {
      this.workspace.initialized()
      const { duty, cloud, harness } = resources
      const channel = new DesktopChannel(opts.settings,
        localHandler(opts.settings, null, fetch, duty, cloud, harness, connections.request), binding.client)
      requireState(resources.canSnapshot && harness && this.workspace.focus)
      const activity = new DesktopActivity(binding.client, harness)
      await activity.baseline(this.workspace.focus)
      this.updates.start()
      this.live = { activity, channel, close: resources.close, client: binding.client, canSnapshot: resources.canSnapshot }
      return binding
    } catch (error) {
      await resources.close()
      throw error
    }
  }

  async run(kind: string, id: string, input: unknown) {
    if (this.busy) throw Error()
    if (kind === 'update') {
      requireState(this.live && record(input))
      if (input.action !== 'install') return this.updates.command(input.action)
      this.busy = true
      try {
        const binding = input.binding
        requireState(record(binding) && binding.client === this.live.client)
        this.canStop()
        return await this.updates.install(async () => {
          this.canStop()
          await this.close()
          this.workspace.maintain({ op: 'backup', id: binding.id, revision: binding.revision })
        })
      } catch (error) {
        return { active: !!this.live, error: error instanceof WorkspaceError ? error.message :
          '新版校验或升级准备失败。请核对安装位置和磁盘空间，重新检查更新。' }
      } finally { this.busy = false }
    }
    if (kind !== 'workspace') {
      if (!this.live) throw Error()
      if (kind === 'activity') {
        const focus = this.workspace.focus
        const live = this.live
        requireState(focus)
        const result = await live.activity.read(focus, input)
        requireState(this.workspace.focus === focus && this.live === live)
        return result
      }
      this.running++
      try { return await this.live.channel.run(kind, id, input) }
      finally { this.running-- }
    }
    this.busy = true
    try {
      requireState(record(input))
      switch (input.op) {
        case 'status': return this.workspace.status()
        case 'link': return await this.start(input)
        case 'page': return this.workspace.chunk(input.revision, input.offset)
        case 'commit': {
          requireState(this.live)
          const result = this.workspace.commit(input)
          requireState(this.workspace.focus)
          await this.live.activity.baseline(this.workspace.focus)
          return result
        }
        case 'remove':
          this.workspace.maintain(input)
          return { ok: true }
        case 'backup':
        case 'restore':
          this.canStop()
          await this.close()
          this.workspace.maintain(input)
          return { ok: true }
        default: throw Error()
      }
    } catch (error) {
      return { active: !!this.live, error: error instanceof WorkspaceError ? error.message :
        '无法读写本机工作区。请检查空间、文件权限和存档完整性。' }
    } finally { this.busy = false }
  }

  private canStop() {
    requireState(!this.running && !this.live?.channel.pending,
      '正在收取工作回执，请稍候再试。')
    requireState(!this.live || this.live.canSnapshot(),
      '还有运行中的工作或定时计划，请先结束或暂停，再创建或恢复备份。')
  }

  async close() {
    const live = this.live
    this.live = undefined
    if (!live) return
    live.channel.close()
    await live.close()
    process.chdir(this.root)
  }
}
