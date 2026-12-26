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
export type AlertState = 'off' | 'on' | 'asking' | 'denied' | 'error' | 'unsupported'
export type Destination = { source: 'expired' } | {
  source: 'harness' | 'duty'; root: string; state: string; target?: string
}
export interface DesktopTransport {
  alerts(change?: boolean): Promise<AlertState>
  resolve(company: string, token: string): Promise<Destination>
  saveMarkdown(name: string, body: string): Promise<boolean>
  request(path: string, body: string, revision: string, signal?: AbortSignal): Promise<Response>
  hide(): Promise<void>
}
export type UpdateAction = 'status' | 'enable' | 'disable' | 'check' | 'cancel' | 'install'
export interface UpdateStatus {
  phase: 'unavailable' | 'idle' | 'checking' | 'downloading' | 'current' | 'ready' | 'error' | 'installing'
  automatic: boolean
  build?: number
  version?: string
  nextBuild?: number
  received?: number
  size?: number
  checked?: number
  result?: 'installed' | 'incomplete'
}
export interface DesktopClient extends DesktopTransport {
  updates(action: UpdateAction): Promise<UpdateStatus>
  readonly platform: 'windows' | 'mac'
  workspace: DesktopWorkspace
  identity(): string
}
export let desktopClient: DesktopClient | undefined

export function installDesktopClient(client: DesktopClient) {
  if (desktopClient) throw Error('桌面服务已接入。')
  desktopClient = Object.freeze(client)
}
