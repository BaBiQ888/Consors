import { api } from '../../../shared/contracts/api.mjs'
import type { ModelInfo } from '../../../shared/domain/employees/pi'
import type { ModelRoute } from '../../../shared/domain/employees/models'

// Deliberate allow-list. The worker and billing callback do not use page credentials.
const paths = Object.freeze({
  generate: api.generate,
  duty: api.duty,
  harness: api.harness,
  tools: api.tools,
  browser: api.browser,
  apps: api.apps,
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

export async function post(
  name: PageRoute,
  payload: unknown,
  signal: AbortSignal | undefined,
  offline: string,
  approval?: ModelInfo,
) {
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
  return fetch(paths[name], {
    method: 'POST',
    mode: 'same-origin',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Consors': credential },
    signal,
    keepalive: close,
    body: JSON.stringify(payload),
  })
}
