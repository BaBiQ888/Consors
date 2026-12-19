export interface PublicSession {
  token: string
  model: string
  models: readonly string[]
  routes: readonly {alias: string; model: string; destination: string; prices: readonly number[] | null}[]
  destination: string
  localAdapters: boolean
  cloud: boolean
  duty: boolean
  agentRuntime?: readonly string[]
  entryWork?: number
  entryFeedback?: number
}

// Only the public session DTO may cross into this renderer. No Node dependencies.
const attr = (s: unknown) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

export function renderPage(html: string, session: PublicSession) {
  const { model, models, routes, destination, cloud, duty, localAdapters } = session
  const token = attr(session.token)
  const tags: string[] = []
  if (model) {
    tags.push(
      '<meta name="consors-gateway" data-token="' +
        token +
        '" data-model="' +
        attr(model) +
        '" data-models="' +
        attr(JSON.stringify(models)) +
        '" data-routes="' +
        attr(JSON.stringify(routes)) +
        '" data-destination="' +
        attr(destination) +
        '">',
    )
  }
  if (duty && localAdapters) tags.push('<meta name="consors-local-tools" content="enabled">')
  if (cloud) tags.push('<meta name="consors-cloud" data-token="' + token + '">')
  if (duty) {
    // Publish only known, explicitly advertised sources on the local credential.
    const sources = Array.isArray(session.agentRuntime)
      ? ['duty', 'harness'].filter((name) => session.agentRuntime?.includes(name))
      : []
    const runtime = sources.length ? ' data-agent-runtime="' + sources.join(' ') + '"' : ''
    const entries = session.entryWork === 1 ? ' data-entry-work="1"' : ''
    const feedback = entries && session.entryFeedback === 1 ? ' data-entry-feedback="1"' : ''
    tags.push('<meta name="consors-duty" data-token="' + token + '"' + runtime + entries + feedback + '>')
  }
  return html
    .replace("connect-src 'none'", "connect-src 'self'")
    .replace('</head>', () => tags.join('') + '</head>')
}
