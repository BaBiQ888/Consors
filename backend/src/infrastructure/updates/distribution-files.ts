import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, rename, rm, rmdir, type FileHandle } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { assets, type Asset, type Publication } from '../../modules/distribution/protocol.ts'
import type { Repository } from '../../modules/distribution/service.ts'
import { manifestLimit, type Target } from './manifest.ts'

const receiptName = (target: Target) => target + '.distribution.json'
const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0)

async function exists(path: string) {
  try { await lstat(path); return true }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false
    throw error
  }
}

async function directory(path: string) {
  if (!isAbsolute(path) || !(await lstat(path)).isDirectory()) throw Error()
  return resolve(path)
}

async function regular(path: string, limit: number) {
  if (!(await lstat(path)).isFile()) throw Error()
  const file = await open(path, flags)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size < 1 || stat.size > limit || stat.nlink !== 1) throw Error()
    return file
  } catch (error) {
    await file.close()
    throw error
  }
}

async function readReceipt(path: string) {
  const handle = await regular(path, manifestLimit)
  try {
    const bytes = Buffer.alloc(manifestLimit + 1)
    const { bytesRead } = await handle.read(bytes)
    if (bytesRead !== (await handle.stat()).size || bytesRead > manifestLimit) throw Error()
    return bytes.subarray(0, bytesRead)
  } finally { await handle.close() }
}

export async function candidateReceipt(folder: string, target: Target) {
  return readReceipt(join(await directory(folder), receiptName(target)))
}

async function identity(file: FileHandle, asset: Asset) {
  const stat = await file.stat({ bigint: true })
  if (!stat.isFile() || stat.nlink !== 1n || stat.size !== BigInt(asset.size)) throw Error()
  return [asset.sha256, stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join('-')
}

async function check(file: FileHandle, asset: Asset, expected: string) {
  const hash = createHash('sha256')
  const stream = file.createReadStream({ start: 0, end: asset.size - 1, autoClose: false })
  for await (const chunk of stream) hash.update(chunk)
  if (hash.digest('hex') !== asset.sha256 || await identity(file, asset) !== expected) throw Error()
}

// Reuse a digest only for the same immutable file identity. Hashing and
// streaming use the same descriptor, including on the first request.
export class DistributionFiles implements Repository {
  private readonly verified = new Map<string, string>()
  private readonly checking = new Map<string, Promise<void>>()
  private constructor(private readonly root: string, private readonly source?: string) {}

  static async at(root: string, source?: string) {
    return new DistributionFiles(await directory(root), source ? await directory(source) : undefined)
  }

  async read(target: Target) {
    const path = join(this.root, receiptName(target))
    if (!await exists(path)) return
    return readReceipt(path)
  }

  async paused(target: Target) {
    return exists(join(this.root, target + '.paused'))
  }

  async pause(target: Target, value: boolean) {
    const path = join(this.root, target + '.paused')
    if (value) {
      if (!await this.paused(target)) await (await open(path, 'wx', 0o640)).close()
    } else await rm(path, { force: true })
    await this.sync()
  }

  async openAsset(asset: Asset) {
    const file = await regular(join(this.root, asset.name), asset.size)
    try {
      const id = await identity(file, asset)
      if (this.verified.get(asset.name) !== id) {
        let task = this.checking.get(id)
        if (!task) {
          task = check(file, asset, id).finally(() => this.checking.delete(id))
          this.checking.set(id, task)
        }
        await task
        if (await identity(file, asset) !== id) throw Error()
        if (this.verified.size >= 12) this.verified.clear()
        this.verified.set(asset.name, id)
      }
      return file
    } catch (error) {
      await file.close()
      throw error
    }
  }

  async verify(item: Publication) {
    for (const asset of assets(item)) await (await this.openAsset(asset)).close()
  }

  private async sync() {
    if (process.platform === 'win32') return
    const folder = await open(this.root, 'r')
    try { await folder.sync() } finally { await folder.close() }
  }

  private async stage(asset: Asset, tmp: string) {
    if (!this.source) throw Error()
    const src = await regular(join(this.source, asset.name), asset.size)
    try {
      const id = await identity(src, asset)
      const dest = await open(tmp, 'wx+', 0o640)
      try {
        for await (const chunk of src.createReadStream({ start: 0, end: asset.size - 1, autoClose: false }))
          await dest.writeFile(chunk)
        await dest.sync()
        await check(dest, asset, await identity(dest, asset))
        if (await identity(src, asset) !== id) throw Error()
      } finally { await dest.close() }
    } finally { await src.close() }
  }

  async promote(item: Publication, validate: (old: Buffer | undefined) => void) {
    if (!this.source) throw Error()
    const lock = join(this.root, '.publishing')
    await mkdir(lock, { mode: 0o700 })
    const temp = join(lock, randomUUID())
    try {
      const previous = await this.read(item.target)
      validate(previous)
      // Never overwrite a versioned artifact. An interrupted publication may
      // leave an unreferenced file, which a retry must verify before reuse.
      for (const asset of assets(item)) {
        await this.stage(asset, temp)
        const path = join(this.root, asset.name)
        if (!await exists(path)) await link(temp, path)
        await rm(temp)
        await (await this.openAsset(asset)).close()
      }
      await this.sync()
      const file = await open(temp, 'wx', 0o640)
      try {
        await file.writeFile(item.receipt)
        await file.sync()
      } finally { await file.close() }
      validate(previous)
      await rename(temp, join(this.root, receiptName(item.target)))
      await this.sync()
    } finally {
      await rm(temp, { force: true })
      await rmdir(lock)
    }
  }
}
