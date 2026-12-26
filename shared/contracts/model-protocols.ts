// Public protocol descriptions are shared with the URL preview. Wire codecs,
// authentication and actual calls belong exclusively to backend adapters.
export const protocols = {
  'openai-chat': { name: 'OpenAI Chat Completions（兼容接口）', base: 'https://api.openai.com/v1' },
  'openai-responses': { name: 'OpenAI Responses', base: 'https://api.openai.com/v1' },
  anthropic: { name: 'Anthropic Messages', base: 'https://api.anthropic.com/v1' },
  gemini: { name: 'Google Gemini generateContent', base: 'https://generativelanguage.googleapis.com/v1beta' },
  ollama: { name: 'Ollama 原生', base: 'http://127.0.0.1:11434' },
} as const

export type Protocol = keyof typeof protocols
export function isProtocol(value: unknown): value is Protocol {
  return typeof value === 'string' && Object.hasOwn(protocols, value)
}

function resource(protocol: Protocol, path: string, model: string) {
  switch (protocol) {
    case 'openai-chat': return '/chat/completions'
    case 'openai-responses': return '/responses'
    case 'anthropic': return '/messages'
    case 'gemini':
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(model)) throw Error()
      return '/models/' + model + ':generateContent'
    case 'ollama': return path.endsWith('/api') ? '/chat' : '/api/chat'
  }
}

export function modelEndpoint(base: unknown, protocol: Protocol = 'openai-chat', model = '') {
  if (!isProtocol(protocol)) throw Error('请选择支持的模型协议。')
  if (typeof base !== 'string' || base.length > 2048 || !/^https?:\/\//i.test(base) ||
      /[\\?#\x00-\x20\x7f]/.test(base) || /\/\/[^/]*@/.test(base))
    throw Error('请填写不含密钥、查询参数或片段的 Base URL。')
  let url: URL
  try { url = new URL(base) } catch { throw Error('请核对 Base URL。') }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.username || url.password || !(url.protocol === 'https:' || (local && url.protocol === 'http:')))
    throw Error('请使用 HTTPS 接口地址或本机回环地址，不要在地址中填写密钥。')
  let path = url.pathname.replace(/\/+$/, '')
  // Only supply implicit version prefixes for the official origins. A
  // reverse proxy may use its own tenant path or omit the version entirely.
  if (!path && url.origin === new URL(protocols[protocol].base).origin)
    path = new URL(protocols[protocol].base).pathname.replace(/\/+$/, '')
  let suffix: string
  try { suffix = resource(protocol, path, model) } catch {
    throw Error('请填写 Gemini 模型 ID，不含 models/ 前缀。')
  }
  if (/\/(?:chat\/completions|responses|messages|api\/chat|models\/[^/]+:generateContent)$/.test(path)) {
    if (!path.endsWith(suffix)) throw Error('地址末尾与所选协议或模型不符，请填写 Base URL。')
  } else path += suffix
  return { endpoint: url.origin + path, local }
}

export const validPrices = (p: unknown): p is [number, number] =>
  Array.isArray(p) && p.length === 2 && p.every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100000)

// A model result that repeats the service credential is discarded. Keys shorter
// than six characters only match exactly, so ordinary text cannot trip the check.
export const revealsCredential = (text: string, key?: string) =>
  !!key && (text === key || (key.length >= 6 && text.includes(key)))
