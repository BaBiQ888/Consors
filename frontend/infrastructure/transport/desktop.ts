// Only the packaged entry point installs a client. Browser and legacy Swift
// pages cannot obtain native capabilities from a user agent or a URL.
export interface RecoverySet {
  slot: string
  created: number
  count: number
  name: string
  size: number
  build: string
}
export interface DesktopWorkspace {
  inspect(): void
  saved(raw: string): void
  flush(): Promise<void>
  list(): Promise<RecoverySet[]>
  maintain(op: 'backup' | 'restore' | 'remove', slot?: string): Promise<void>
}
export interface DesktopTransport {
  request(path: string, body: string, revision: string, signal?: AbortSignal): Promise<Response>
  hide(): Promise<void>
}
export interface DesktopClient extends DesktopTransport {
  workspace: DesktopWorkspace
  identity(): string
}
export let desktopClient: DesktopClient | undefined

export function installDesktopClient(client: DesktopClient) {
  if (desktopClient) throw Error('桌面服务已接入。')
  desktopClient = Object.freeze(client)
}
