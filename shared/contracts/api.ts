// Same-origin browser clients and Node use one route registry. The server
// still checks identity, origin, mode, body limits and per-operation grants.
export const api = Object.freeze({
  generate: '/api/generate',
  modelConnections: '/api/model-connections',
  duty: '/api/duty',
  agentRuntime: '/api/agent-runtime',
  openWork: '/api/v1/work',
  openApps: '/api/v2/work',
  harness: '/api/harness',
  tools: '/api/tools',
  browser: '/api/browser',
  apps: '/api/apps',
  speech: '/api/speech',
  embeddings: '/api/embeddings',
  runtime: '/api/runtime',
  recipe: '/api/recipe',
  desktop: '/api/desktop',
  market: '/api/market',
  dynamic: '/api/dynamic',
  workspace: '/api/workspace',
  cloud: '/api/cloud',
  worker: '/api/worker60',
  webhook: '/api/billing/webhook',
})
export const stationPaths: readonly string[] = Object.freeze(['/', api.cloud, api.worker, api.webhook])
export const localPaths: readonly string[] = Object.freeze(['/', ...Object.values(api)])
