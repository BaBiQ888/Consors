// Only the operations needed by the two local browser adapters are available here.
// Selectors, navigation rules and all evaluation callbacks stay inside those adapters.
export interface Download {
  suggestedFilename(): string
  createReadStream(): Promise<AsyncIterable<Uint8Array> & { destroy?(): void }>
  url(): string
  cancel(): Promise<void>
  delete(): Promise<void>
}

interface ControlNode {
  localName: string
  innerText: string
  href?: string
  type: string
  getAttribute(name: string): string | null
}
interface TableRow {
  cells: ArrayLike<{ textContent: string | null }>
}
export interface ControlHandle {
  isVisible(): Promise<boolean>
  isEnabled(): Promise<boolean>
  evaluate<T>(read: (element: ControlNode) => T): Promise<T>
  evaluate<T, A>(read: (element: ControlNode, arg: A) => T, arg: A): Promise<T>
  click(): Promise<void>
  fill(value: string): Promise<void>
  press(key: 'Enter'): Promise<void>
  dispose(): Promise<void>
}

interface Locator {
  isVisible(): Promise<boolean>
  click(): Promise<void>
  fill(value: string): Promise<void>
  count(): Promise<number>
  waitFor(options?: { state: 'attached' }): Promise<void>
  innerText(): Promise<string>
  elementHandles(): Promise<ControlHandle[]>
  setInputFiles(input: { name: string; mimeType: string; buffer: Buffer }): Promise<void>
}

type Navigation = { timeout?: number; waitUntil: 'domcontentloaded' }
export interface BrowserPage {
  url(): string
  title(): Promise<string>
  locator(selector: 'tbody tr'): Locator & {
    evaluateAll<T>(read: (rows: TableRow[]) => T): Promise<T>
  }
  locator(selector: string): Locator
  goto(address: string, options: Navigation): Promise<unknown>
  reload(options: Navigation): Promise<unknown>
  waitForEvent(event: 'download'): Promise<Download>
  waitForFunction(check: (value: string) => boolean, value: string): Promise<unknown>
  waitForLoadState(state: 'domcontentloaded'): Promise<void>
  on(event: 'close', listener: () => void): void
  on(event: 'download', listener: (download: Download) => void): void
  on(event: 'dialog', listener: (dialog: { dismiss(): Promise<void> }) => void): void
  close(): Promise<void>
}

export interface Resource {
  status: number
  headers: Record<string, string>
  contentType?: string
  body: string | Buffer
}
interface Route {
  request(): { method(): string; url(): string; resourceType(): string }
  abort(): Promise<void>
  continue(): Promise<void>
  fulfill(data: Resource): Promise<void>
}
export interface BrowserContext {
  setDefaultTimeout(ms: number): void
  newPage(): Promise<BrowserPage>
  on(event: 'page', listener: (page: BrowserPage) => void): void
  routeWebSocket(
    pattern: '**/*',
    handle: (socket: { close(): Promise<void> }) => void,
  ): Promise<void>
  route(pattern: '**/*', handle: (route: Route) => Promise<void>): Promise<void>
}

export interface Browser {
  newContext(options: {
    permissions: never[]
    acceptDownloads: boolean
    serviceWorkers: 'block'
  }): Promise<BrowserContext>
  on(event: 'disconnected', listener: () => void): void
  close(): Promise<void>
}

export interface Chromium {
  executablePath(): string
  launch(options: {
    executablePath: string
    headless: boolean
    chromiumSandbox: true
    timeout: number
    proxy?: { server: string }
    env: Record<string, string>
    args: string[]
  }): Promise<Browser>
}
