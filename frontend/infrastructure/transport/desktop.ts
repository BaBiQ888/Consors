// Only the packaged entry point installs a client. Browser and legacy Swift
// pages cannot obtain native capabilities from a user agent or a URL.
export interface DesktopClient {
  request(path: string, body: string, revision: string, signal?: AbortSignal): Promise<Response>
  hide(): Promise<void>
}
export let desktopClient: DesktopClient | undefined

export function installDesktopClient(client: DesktopClient) {
  if (desktopClient) throw Error('桌面服务已接入。')
  desktopClient = Object.freeze(client)
}
