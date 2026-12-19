// Only the public session DTO may cross into this renderer. No Node dependencies.
const attr = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')

export function renderPage(html, session) {
  const { model, models, routes, destination, cloud, duty, localAdapters } = session
  const token = attr(session.token)
  const tags = []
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
  if (duty) tags.push('<meta name="consors-duty" data-token="' + token + '">')
  return html
    .replace("connect-src 'none'", "connect-src 'self'")
    .replace('</head>', () => tags.join('') + '</head>')
}
