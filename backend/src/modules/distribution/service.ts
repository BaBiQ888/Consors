import type { FileHandle } from 'node:fs/promises'
import { checkProgress, publication, type Asset, type Publication } from './protocol.ts'
import type { Target, Trust } from '../../infrastructure/updates/manifest.ts'

export interface Repository {
  read(target: Target): Promise<Buffer | undefined>
  paused(target: Target): Promise<boolean>
  openAsset(asset: Asset): Promise<FileHandle>
  verify(item: Publication): Promise<void>
  promote(item: Publication, check: (old: Buffer | undefined) => void): Promise<void>
  pause(target: Target, value: boolean): Promise<void>
}

export type State = { target: Target; status: 'paused' | 'unavailable' } |
  { target: Target; status: 'ready'; item: Publication }

export class Distribution {
  constructor(readonly pins: Trust[], private readonly store: Repository,
    private readonly clock: () => number = Date.now) {}

  private pin(target: Target) {
    const pin = this.pins.find(p => p.target === target)
    if (!pin) throw Error()
    return pin
  }

  private async current(target: Target) {
    const receipt = await this.store.read(target)
    if (!receipt) throw Error()
    const item = publication(receipt, this.pin(target), this.clock())
    await this.store.verify(item)
    if (this.clock() >= item.expires) throw Error()
    return item
  }

  async state(target: Target): Promise<State> {
    try {
      if (await this.store.paused(target)) return { target, status: 'paused' }
      return { target, status: 'ready', item: await this.current(target) }
    } catch { return { target, status: 'unavailable' } }
  }

  async download(item: Publication, asset: Asset) {
    if (this.clock() >= item.expires || await this.store.paused(item.target)) throw Error()
    return this.store.openAsset(asset)
  }

  async pause(target: Target, value: boolean) {
    this.pin(target)
    if (!value) await this.current(target)
    await this.store.pause(target, value)
  }

  async publish(target: Target, receipt: Buffer) {
    const pin = this.pin(target)
    const item = publication(receipt, pin, this.clock())
    await this.store.promote(item, old => {
      if (old) checkProgress(old, item, pin)
      if (this.clock() >= item.expires) throw Error()
    })
    return item
  }
}
