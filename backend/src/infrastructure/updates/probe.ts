import { createHash } from 'node:crypto'
import { assets, publication } from '../../modules/distribution/protocol.ts'
import { manifestLimit, type Trust } from './manifest.ts'

async function get(url: string, size: number, read: (chunk: Buffer) => void, request: typeof fetch) {
  const response = await request(url, { signal: AbortSignal.timeout(120000), redirect: 'error',
    credentials: 'omit', cache: 'no-store', headers: { 'accept-encoding': 'identity' } })
  if (!response.body || response.redirected || response.status !== 200 ||
      (response.url && response.url !== url) || Number(response.headers.get('content-length')) > size) {
    await response.body?.cancel()
    throw Error()
  }
  const reader = response.body.getReader()
  let count = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return count
      if ((count += value.byteLength) > size) throw Error()
      read(Buffer.from(value))
    }
  } finally { await reader.cancel().catch(() => {}) }
}

// Run from outside the edge to catch redirects, stale cache and truncated files.
export async function probe(pin: Trust, request: typeof fetch = fetch) {
  const json = async (suffix: string) => {
    const chunks: Buffer[] = []
    await get(pin.base + pin.target + suffix, manifestLimit, chunk => chunks.push(chunk), request)
    return Buffer.concat(chunks)
  }
  const item = publication(await json('.distribution.json'), pin, Date.now())
  if (!item.manifest.equals(await json('.json'))) throw Error()
  for (const asset of assets(item)) {
    const hash = createHash('sha256')
    const size = await get(pin.base + asset.name, asset.size, chunk => hash.update(chunk), request)
    if (size !== asset.size || hash.digest('hex') !== asset.sha256) throw Error()
  }
  if (item.expires <= Date.now()) throw Error()
  return item
}
