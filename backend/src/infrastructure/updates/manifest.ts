import { createPublicKey, verify } from 'node:crypto'
import { record } from '../../../../shared/contracts/agent-runtime.ts'

export type Target = 'darwin-arm64' | 'win32-x64'
export interface Trust {
  target: Target
  base: string
  publicKey: string
  publisher: string
}
export interface Channel extends Trust {
  version: string
  build: number
}
export interface Release {
  version: string
  build: number
  size: number
  sha256: string
  expires: number
}

export const manifestLimit = 8192
const day = 86400000
function version(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(value)
    && value.split('.').every(n => Number(n) <= 65535)
}
function build(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 65535
}
export function decode(value: unknown, max: number) {
  if (typeof value !== 'string' || !value || value.length > max * 2) throw Error()
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length > max || bytes.toString('base64') !== value) throw Error()
  return bytes
}

function key(value: unknown) {
  const der = decode(value, 44)
  const result = createPublicKey({ key: der, format: 'der', type: 'spki' })
  if (der.length !== 44 || result.asymmetricKeyType !== 'ed25519') throw Error()
  return result
}

export function trust(input: unknown, expected: string): Trust {
  if (!record(input)) throw Error()
  const { base, publicKey, publisher, target } = input
  if (typeof base !== 'string' || base.length > 1024 ||
    !/^https:\/\/[a-z0-9.-]+\/(?:[A-Za-z0-9_-]+\/)*$/.test(base) || new URL(base).href !== base ||
    typeof publicKey !== 'string' || typeof publisher !== 'string' || expected !== target ||
    (target !== 'darwin-arm64' && target !== 'win32-x64') ||
    !(target === 'darwin-arm64' ? /^[A-Z0-9]{10}$/ : /^[A-F0-9]{40}$/).test(publisher)) throw Error()
  key(publicKey)
  return { base, publicKey, publisher, target }
}

export function channel(input: unknown, expected: string): Channel {
  if (!record(input) || !version(input.version) || !build(input.build)) throw Error()
  return { ...trust(input, expected), version: input.version, build: input.build }
}

// Verify the exact bytes first. Neither URLs nor installer arguments are
// supplied by the server. A signed manifest is bound to this product and feed.
export function signedPayload(raw: Buffer, config: Trust): Record<string, unknown> {
  if (!raw.length || raw.length > manifestLimit) throw Error()
  const envelope: unknown = JSON.parse(raw.toString('utf8'))
  if (!record(envelope) || Object.keys(envelope).length !== 2) throw Error()
  const payload = decode(envelope.payload, 4096)
  const signature = decode(envelope.signature, 64)
  if (signature.length !== 64 || !verify(null, payload, key(config.publicKey), signature)) throw Error()
  const data: unknown = JSON.parse(payload.toString('utf8'))
  if (!record(data)) throw Error()
  return data
}

export function release(raw: Buffer, config: Trust, now: number): Release {
  const data = signedPayload(raw, config)
  if (!Number.isSafeInteger(now) || Object.keys(data).length !== 9 || data.app !== 'com.consors.office.desktop' ||
      data.target !== config.target || data.base !== config.base || !version(data.version) ||
      !build(data.build) || typeof data.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(data.sha256) ||
      typeof data.size !== 'number' || !Number.isSafeInteger(data.size) || data.size < 1 ||
      data.size > 256 * 1024 * 1024 || typeof data.issued !== 'number' || !Number.isSafeInteger(data.issued) ||
      typeof data.expires !== 'number' || !Number.isSafeInteger(data.expires) ||
      data.issued > now + 300000 || data.expires <= now || data.expires <= data.issued ||
      data.expires - data.issued > 31 * day) throw Error()
  return { version: data.version, build: data.build, size: data.size, sha256: data.sha256, expires: data.expires }
}

export function compare(a: Pick<Release, 'version' | 'build'>, b: Pick<Release, 'version' | 'build'>) {
  const left = a.version.split('.').map(Number), right = b.version.split('.').map(Number)
  return left.reduce((order, part, i) => order || part - (right[i] ?? 0), 0) || a.build - b.build
}

export function filename(target: Target, item: Pick<Release, 'version' | 'build'>) {
  return 'Consors-' + target + '-' + item.version + '-' + item.build + (target === 'win32-x64' ? '.exe' : '.zip')
}
