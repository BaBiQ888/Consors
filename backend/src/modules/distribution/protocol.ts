import { compare, decode, filename, manifestLimit, release, signedPayload, trust,
  type Release, type Target, type Trust } from '../../infrastructure/updates/manifest.ts'

export const targets: Target[] = ['darwin-arm64', 'win32-x64']
export const purpose = 'com.consors.office.desktop.distribution.v1'
export interface Asset {
  name: string
  size: number
  sha256: string
}
export interface Publication extends Release {
  target: Target
  issued: number
  manifest: Buffer
  receipt: Buffer
  installer: Asset
  update: Asset
}

export function settings(env: NodeJS.ProcessEnv): Trust[] {
  return targets.map(target => trust({ target, base: env.CONSORS_UPDATE_BASE, publicKey: env.CONSORS_UPDATE_PUBLIC_KEY,
    publisher: target === 'darwin-arm64' ? env.CONSORS_APPLE_TEAM : env.CONSORS_WINDOWS_CERT }, target))
}

export function installerName(target: Target, item: Pick<Release, 'version' | 'build'>) {
  return filename(target, item).replace(/\.zip$/, '.dmg')
}

// A separately signed receipt binds the first-install medium to the exact
// M115 envelope. The immutable Windows installer serves both purposes.
export function publication(receipt: Buffer, pin: Trust, now: number): Publication {
  const data = signedPayload(receipt, pin)
  if (Object.keys(data).length !== 5 || data.purpose !== purpose || data.publisher !== pin.publisher ||
      typeof data.size !== 'number' || !Number.isSafeInteger(data.size) || data.size < 1 || data.size > 256 * 1024 ** 2 ||
      typeof data.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(data.sha256)) throw Error()
  const manifest = decode(data.manifest, manifestLimit)
  const item = release(manifest, pin, now)
  const { issued } = signedPayload(manifest, pin)
  if (typeof issued !== 'number') throw Error()
  const { target } = pin
  if (target === 'win32-x64' && (data.size !== item.size || data.sha256 !== item.sha256)) throw Error()
  return { ...item, target, manifest, receipt, issued,
    installer: { name: installerName(target, item), size: data.size, sha256: data.sha256 },
    update: { name: filename(target, item), size: item.size, sha256: item.sha256 } }
}

// Even expired receipts retain their version floor. Only the publication
// writer uses the previous signed issue time, never the download controller.
export function checkProgress(previous: Buffer, next: Publication, pin: Trust) {
  const { issued } = signedPayload(decode(signedPayload(previous, pin).manifest, manifestLimit), pin)
  if (typeof issued !== 'number') throw Error()
  const current = publication(previous, pin, issued)
  const order = compare(next, current)
  if (order < 0 || (!order && (current.sha256 !== next.sha256 ||
      current.installer.sha256 !== next.installer.sha256 || next.issued < current.issued ||
      next.expires < current.expires))) throw Error('不允许降级、缩短有效期或同版本换包。')
}

export function assets(item: Publication): Asset[] {
  return item.target === 'win32-x64' ? [item.update] : [item.update, item.installer]
}
