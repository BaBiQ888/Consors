import type { DesktopTransport, UpdateAction, UpdateStatus } from '../../frontend/infrastructure/transport/desktop'
import type { PublicSession } from '../../shared/contracts/session'

type Invoke = <T>(name: string, args: Record<string, unknown>) => Promise<T>
type Chunk = { status: number; data: string; offset: number; done: boolean }

function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const host = window as Window & { __TAURI__?: { core: { invoke: Invoke } } }
  if (window !== window.top || !host.__TAURI__) throw Error('未连接桌面宿主。')
  return host.__TAURI__.core.invoke<T>(name, args)
}

const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n =>
  n.toString(16).padStart(2, '0')).join('')

export class OfficeActive extends Error {}

export async function workspace<T>(input: object): Promise<T> {
  const result = await call<T & { error?: string; active?: boolean }>('office', {
    request: { kind: 'workspace', id: id(), input },
  })
  if (result.error) throw result.active ? new OfficeActive(result.error) : Error(result.error)
  return result
}

export async function update(action: UpdateAction, binding?: object): Promise<UpdateStatus> {
  const result = await call<UpdateStatus & { error?: string; active?: boolean; cancelled?: boolean }>(
    'desktop_update', { action, binding })
  if (result.error) throw result.active ? new OfficeActive(result.error) : Error(result.error)
  if (result.cancelled) throw new OfficeActive('已取消安装。')
  return result
}

export const action = (action: 'windows' | 'ready' | 'hide' | 'show' | 'settings' | 'wake' | 'inbox' | 'passed' | 'failed', step?: number) =>
  call<boolean>('desktop_window', { action, step })

export const session = () => call<PublicSession>('office', {
  request: { kind: 'session', id: id(), input: {} },
})

export const client: DesktopTransport = {
  async hide() { await action('hide') },
  alerts: (change = false) => call('desktop_alerts', { change }),
  resolve: (company, token) => call('office', {
    request: { kind: 'activity', id: id(), input: { op: 'resolve', company, token } },
  }),
  async saveMarkdown(name, body) {
    const report = (text: string) => {
      document.querySelector('.desktop-receipt')?.remove()
      const note = document.createElement('div')
      note.className = 'desktop-receipt'
      note.setAttribute('role', 'status')
      note.textContent = text
      const parent = document.querySelector('dialog[open]') ?? document.body
      parent.append(note)
      window.setTimeout(() => note.remove(), 4000)
    }
    try {
      const saved = await call<boolean>('save_markdown', { name: name.replace(/^\.+/, ''), body })
      report(saved ? '已保存 Markdown 副本。' : '已取消保存，原稿未变。')
      return saved
    } catch {
      report('未能保存副本。请检查文件名、权限及剩余空间。')
      throw Error('保存失败。')
    }
  },
  async request(path, body, revision, signal) {
    signal?.throwIfAborted()
    const key = id()
    const send = (kind: 'open' | 'read' | 'cancel', input: object) =>
      call<Chunk>('office', { request: { kind, id: key, input } })
    let cancelled = false
    let offset = 0
    let rejectAbort!: (error: unknown) => void
    const aborted = new Promise<never>((_, reject) => { rejectAbort = reject })
    const cancel = () => {
      if (cancelled) return
      cancelled = true
      signal?.removeEventListener('abort', cancel)
      rejectAbort(signal?.reason ?? Error('已停止读取。'))
      void send('cancel', {}).catch(() => {})
    }
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      let first: Chunk | undefined = await Promise.race([send('open', { path, body, revision }), aborted])
      const status = first.status
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const part = first ?? await Promise.race([send('read', { offset }), aborted])
            first = undefined
            signal?.throwIfAborted()
            if (part.offset !== offset || part.status !== status || typeof part.done !== 'boolean' ||
                typeof part.data !== 'string' || part.data.length > 87384) throw Error('服务回执不匹配。')
            const data = Uint8Array.from(atob(part.data), c => c.charCodeAt(0))
            if (!data.length && !part.done) throw Error('服务回执为空。')
            offset += data.length
            controller.enqueue(data)
            if (part.done) {
              signal?.removeEventListener('abort', cancel)
              controller.close()
            }
          } catch (error) {
            cancel()
            controller.error(error)
          }
        },
        cancel,
      })
      return new Response(stream, { status, headers: { 'Content-Type': 'application/json' } })
    } catch (error) {
      cancel()
      throw error instanceof Error ? error : Error('本机服务请求未确认，请先核对原单。')
    }
  },
}
