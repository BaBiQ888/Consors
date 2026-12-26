import { desktopClient } from './desktop'
import { api } from '../../../shared/contracts/api'
import { runtimeVersion, type RuntimeSource as Source } from '../../../shared/contracts/agent-runtime'
import { boundedJson } from '../../../shared/contracts/bytes'
import type { ModelInfo } from '../../../shared/domain/employees/pi'
import type { ModelRoute } from '../../../shared/domain/employees/models'

// Deliberate allow-list. The worker and billing callback do not use page credentials.
const paths = Object.freeze({
  generate: api.generate,
  modelConnections: api.modelConnections,
  duty: api.duty,
  harness: api.harness,
  tools: api.tools,
  browser: api.browser,
  apps: api.apps,
  speech: api.speech,
  embeddings: api.embeddings,
  runtime: api.runtime,
  recipe: api.recipe,
  desktop: api.desktop,
  market: api.market,
  dynamic: api.dynamic,
  workspace: api.workspace,
  cloud: api.cloud,
})
type PageRoute = keyof typeof paths

const meta = (name: 'duty' | 'gateway' | 'cloud') =>
  typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLMetaElement>('meta[name="consors-' + name + '"]')?.dataset

const dutyCredential = () => meta('duty')?.token
const cloudCredential = () => meta('cloud')?.token || dutyCredential()
export const hasLocalService = () => !!dutyCredential()
export const supportsEntryWork = () => hasLocalService() && meta('duty')?.entryWork === '1'
export const supportsEntryFeedback = () => supportsEntryWork() && meta('duty')?.entryFeedback === '1'
export const hasCloudService = () => !!cloudCredential()

// Bind a public configuration to the page that issued it. No string token is returned
// to the panel or copied when callers serialize, spread or clone a model selection.
type Binding = {
  page: Document
  credential: string
  duty?: string
  models?: string
  routes?: string
  model?: string
  destination?: string
}
const bindings = new WeakMap<ModelInfo, Binding>()
export function modelInfo(choice?: string, system = ''): ModelInfo | null {
  const data = meta('gateway')
  if (!data?.token || !data.model || !data.destination) return null
  const model = choice || data.model
  try {
    const models: string[] = data.models ? JSON.parse(data.models) : [data.model]
    if (!Array.isArray(models) || !models.includes(model)) return null
    const routes: ModelRoute[] = data.routes
      ? JSON.parse(data.routes)
      : models.map((alias) => ({
          alias,
          model: alias,
          destination: data.destination!,
          prices: null,
        }))
    const route = routes.find((r) => r.alias === model)
    if (!route?.destination) return null
    const info = { model, models, routes, system, destination: route.destination }
    bindings.set(info, {
      page: document,
      credential: data.token,
      duty: dutyCredential(),
      models: data.models,
      routes: data.routes,
      model: data.model,
      destination: data.destination,
    })
    return info
  } catch {
    return null
  }
}
export function currentModel(info: ModelInfo) {
  const value = bindings.get(info)
  const data = meta('gateway')
  return (
    !!value &&
    !!data &&
    value.page === document &&
    value.credential === data.token &&
    value.duty === dutyCredential() &&
    value.models === data.models &&
    value.routes === data.routes &&
    value.model === data.model &&
    value.destination === data.destination
  )
}

// Offer a check instead of a page key for local approvals retained across renders.
export function localApproval() {
  const token = dutyCredential()
  const page = globalThis.document
  return () => !!token && page === globalThis.document && token === dutyCredential()
}

type PostArgs = [
  payload: unknown,
  signal: AbortSignal | undefined,
  offline: string,
  approval?: ModelInfo,
]

function runtimeAction(source: Source, command: unknown) {
  const field = source === 'duty' ? 'action' : 'op'
  const action = (command as Record<string, unknown> | null)?.[field]
  if (typeof action !== 'string' || !action) throw Error('员工命令缺少动作。')
  return { source, action }
}

// The body is read exactly once, under the caller's original byte and abort
// policy. Rebuilding a Response here would re-encode the full company ledger.
function employeeReply(
  response: Response,
  signal?: AbortSignal,
  expected?: ReturnType<typeof runtimeAction>,
) {
  const { ok, status, body } = response
  return {
    ok,
    status,
    body,
    async json(limit?: number) {
      // A protocol error contains one message, never a ledger or model result.
      const budget = expected && !ok ? 64 * 1024 : limit
      const value =
        budget === undefined
          ? await response.json()
          : await boundedJson(response, budget + (expected && ok ? 128 : 0), signal)
      signal?.throwIfAborted()
      if (!expected) return value
      if (!ok) {
        if (typeof value?.error === 'string' && value.error && Object.keys(value).length === 1)
          return value
      } else if (
        value?.version === runtimeVersion &&
        value.source === expected.source &&
        value.action === expected.action &&
        Object.keys(value).length === 4 &&
        value.receipt &&
        typeof value.receipt === 'object' &&
        !Array.isArray(value.receipt) &&
        !Object.hasOwn(value.receipt, 'error')
      ) {
        return value.receipt
      }
      throw Error('员工服务回执不匹配，操作结果未知，请先核对记录。')
    },
  }
}

export function post(name: Exclude<PageRoute, Source>, ...args: PostArgs): Promise<Response>
export function post(name: PageRoute, ...args: PostArgs): Promise<ReturnType<typeof employeeReply>>
export async function post(name: PageRoute, ...[payload, signal, offline, approval]: PostArgs) {
  if (typeof name !== 'string' || !Object.hasOwn(paths, name)) throw Error('此接口不接受页面请求。')
  signal?.throwIfAborted()
  const credential =
    name === 'cloud'
      ? cloudCredential()
      : name === 'generate'
        ? meta('gateway')?.token
        : dutyCredential()
  if (!credential) throw Error(offline)
  if (approval && (!currentModel(approval) || bindings.get(approval)?.credential !== credential))
    throw Error('服务配置已更新，请刷新后重新授权。')
  const close =
    name === 'dynamic' &&
    !!payload &&
    typeof payload === 'object' &&
    (('action' in payload && payload.action === 'close') ||
      ('op' in payload && payload.op === 'close'))
  const source = name === 'duty' || name === 'harness' ? name : undefined
  const expected =
    source && meta('duty')?.agentRuntime?.split(' ').includes(source)
      ? runtimeAction(source, payload)
      : undefined
  const path = expected ? api.agentRuntime : paths[name]
  const body = JSON.stringify(expected ? { version: runtimeVersion, source, command: payload } : payload)
  const response = desktopClient
    ? await desktopClient.request(path, body, credential, signal)
    : await fetch(path, {
        method: 'POST',
        mode: 'same-origin',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-Consors': credential },
        signal,
        keepalive: close,
        body,
      })
  return source ? employeeReply(response, signal, expected) : response
}
