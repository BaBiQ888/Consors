import type { Dirent, Stats } from 'node:fs'
import type { DesktopFormat, prepareDesktopFile } from '../../generated/documents.js'
import { errorCode, exact as keys, record } from './input.ts'
// Local service only. Preview tickets are short lived, single use and scoped to
// the browser and company. Only freshly generated output can be opened in an app.
import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  opendirSync,
  openSync,
  readSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'

const applications = {
  docx: 'com.microsoft.Word',
  xlsx: 'com.microsoft.Excel',
  txt: 'com.apple.TextEdit',
}
type Launch = { mode: 'reveal' | 'open'; path: string; bundle: string }
type Preview =
  & { name: string; format: DesktopFormat; digest: string }
  & (
    | { action: 'commit'; bytes: Buffer }
    | { action: 'launch'; saved: Stats }
  )
type Pending = Preview & { scope: string; expires: number; timer: NodeJS.Timeout }
type DesktopOptions = {
  directory?: string
  clock?: () => number
  openApp?: (request: Launch) => Promise<void>
  prepare?: typeof prepareDesktopFile
}
function isFormat(value: unknown): value is DesktopFormat {
  return typeof value === 'string' && Object.hasOwn(applications, value)
}
const lifetime = 120_000
const maxFile = 1_000_000
const maxFiles = 100
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
const key = () => randomBytes(24).toString('hex')
const ticket = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{48}$/.test(v)
class DesktopError extends Error {}
function check(value: unknown, msg = '请检查桌面操作、文件和本次授权。'): asserts value {
  if (!value) throw new DesktopError(msg)
}
function validName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length <= 96 &&
    !name.startsWith('.') &&
    !name.includes('..') &&
    !/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name.normalize('NFKC')) &&
    /\.(?:txt|docx|xlsx)$/.test(name)
  )
}
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false })
const regular = (s: Stats | undefined): s is Stats =>
  !!s && s.isFile() && s.nlink === 1 && s.size > 0 && s.size <= maxFile
const same = (a: Stats | undefined, b: Stats | undefined) =>
  a?.dev === b?.dev && a?.ino === b?.ino && a?.mtimeMs === b?.mtimeMs && a?.size === b?.size
function readChecked(path: string) {
  const before = stat(path)
  check(regular(before), '文件不可读取，请刷新目录。')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const opened = fstatSync(fd)
    check(regular(opened) && same(before, opened), '文件已变化，请刷新目录。')
    const bytes = Buffer.alloc(opened.size)
    let offset = 0
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset, null)
      check(n > 0, '文件读取不完整，请刷新目录。')
      offset += n
    }
    const after = stat(path)
    check(regular(after) && same(opened, after), '文件已变化，请刷新目录。')
    return { bytes, stat: after }
  } finally {
    closeSync(fd)
  }
}
function list(path: string) {
  if (!stat(path)) return []
  const dir = opendirSync(path)
  const files = []
  try {
    let seen = 0
    for (let entry: Dirent | null; (entry = dir.readSync());) {
      check(++seen <= 500, '交付目录中的项目太多，请在本机整理。')
      if (!entry.isFile() || !validName(entry.name)) continue
      const info = stat(join(path, entry.name))
      if (regular(info)) files.push({ name: entry.name, size: info.size, modified: info.mtimeMs })
    }
  } finally {
    dir.closeSync()
  }
  return files.sort((a, b) => b.modified - a.modified)
}
async function launch({ mode, path, bundle }: Launch) {
  check(process.platform === 'darwin', '仅 macOS 可打开本机应用。')
  const args = mode === 'reveal' ? ['-R', path] : ['-b', bundle, path]
  try {
    await promisify(execFile)('/usr/bin/open', args, {
      timeout: 10000,
      maxBuffer: 16384,
      env: { PATH: '/usr/bin:/bin' },
    })
  } catch {
    throw new DesktopError('无法打开，请确认 macOS 已安装对应应用。文件仍在交付目录。')
  }
}

class DesktopPreviews {
  readonly #pending = new Map<string, Pending>()
  readonly #clock: () => number

  constructor(clock: () => number) {
    this.#clock = clock
  }

  expire() {
    for (const [id, item] of this.#pending) {
      if (item.expires <= this.#clock()) this.#drop(id)
    }
  }

  #drop(id: string) {
    clearTimeout(this.#pending.get(id)?.timer)
    this.#pending.delete(id)
  }
  previewBytes(scope: string, digest: string, bytes: Uint8Array) {
    // Share identical pending previews only within this scope. Copy a fresh
    // payload so a small typed-array view cannot pin a large encoder buffer.
    for (const item of this.#pending.values()) {
      if (item.scope === scope && item.digest === digest && item.action === 'commit') {
        return item.bytes
      }
    }
    return Buffer.from(bytes)
  }
  issue(scope: string, data: Preview) {
    if (this.#pending.size >= 64) {
      const oldest = this.#pending.keys().next()
      if (!oldest.done) this.#drop(oldest.value)
    }
    const nonce = key(),
      expires = this.#clock() + lifetime
    const timer = setTimeout(() => this.#pending.delete(nonce), lifetime).unref()
    this.#pending.set(nonce, { scope, expires, timer, ...data })
    return { nonce, expires }
  }
  take(scope: string, command: Record<string, unknown>) {
    check(ticket(command.nonce), '授权已撤销、用过或过期，请重新预览。')
    const item = this.#pending.get(command.nonce)
    check(
      item &&
        item.scope === scope &&
        item.expires > this.#clock() &&
        (command.action === 'revoke' || item.action === command.action),
      '授权已撤销、用过或过期，请重新预览。',
    )
    this.#drop(command.nonce)
    return item
  }
}

export function createDesktop({
  directory = '.consors',
  clock = Date.now,
  openApp = launch,
  prepare,
}: DesktopOptions = {}) {
  const previews = new DesktopPreviews(clock)
  function folder(scope: string, create = false) {
    const root = resolve(directory)
    const path = join(root, 'desktop', scope)
    for (const node of [root, join(root, 'desktop'), path]) {
      if (!stat(node)) {
        if (!create) break
        mkdirSync(node, { mode: 0o700 })
      }
      check(stat(node)?.isDirectory(), '交付目录不可用，不能使用链接或普通文件。')
    }
    return path
  }
  return async function desktop(data: unknown, signal?: AbortSignal) {
    try {
      signal?.throwIfAborted()
      check(record(data))
      const { client, company, command: c } = data
      check(
        keys(data, ['client', 'company', 'command']) &&
          ticket(client) &&
          typeof company === 'string' &&
          /^[a-zA-Z0-9_-]{1,64}$/.test(company) &&
          record(c) && typeof c.action === 'string',
      )
      const scope = hash(client + '\n' + company).slice(0, 32)
      previews.expire()
      const relative = '.consors/desktop/' + scope + '/'
      if (c.action === 'revoke') {
        check(keys(c, ['action', 'nonce']))
        previews.take(scope, c)
        return { revoked: true }
      }
      if (c.action === 'list') {
        check(keys(c, ['action', 'approved']) && c.approved === true)
        return { folder: relative, files: list(folder(scope)) }
      }
      if (c.action === 'read') {
        check(
          keys(c, ['action', 'name', 'approved', 'modified', 'size']) &&
            validName(c.name) &&
            c.approved === true,
        )
        const { stat: s, bytes } = readChecked(join(folder(scope), c.name))
        check(c.modified === s.mtimeMs && c.size === s.size, '文件已变化，请刷新目录。')
        return { name: c.name, base64: bytes.toString('base64') }
      }
      if (c.action === 'preview') {
        check(
          keys(c, ['action', 'name', 'text', 'format']) &&
            isFormat(c.format),
        )
        const encode = prepare ?? (await import('../../generated/documents.js')).prepareDesktopFile
        signal?.throwIfAborted()
        let result: ReturnType<typeof prepareDesktopFile>
        try {
          if (typeof c.name !== 'string') {
            throw Error('请使用不含路径和特殊符号的单行文件名，主名最多 80 字。')
          }
          if (typeof c.text !== 'string') {
            throw Error('请输入 1 至 30,000 字的有效正文，移除控制字符。')
          }
          result = encode({ name: c.name, text: c.text }, c.format)
        } catch (err) {
          throw new DesktopError(err instanceof Error ? err.message : '文件生成失败。')
        }
        const { name, bytes, format } = result
        check(validName(name) && bytes.length > 0 && bytes.length <= maxFile)
        check(!stat(join(folder(scope), name)), '已有同名文件，请修改文件名。')
        const digest = hash(bytes)
        return {
          folder: relative,
          name,
          format,
          digest,
          size: bytes.length,
          ...previews.issue(scope, {
            action: 'commit',
            name,
            bytes: previews.previewBytes(scope, digest, bytes),
            digest,
            format,
          }),
        }
      }
      if (c.action === 'commit') {
        check(keys(c, ['action', 'nonce', 'approved']) && c.approved === true)
        const item = previews.take(scope, c)
        check(item.action === 'commit')
        const { name, bytes, digest, format } = item
        const dir = folder(scope, true)
        check(list(dir).length < maxFiles, '本公司已有 100 份交付文件，请先在本机整理。')
        const path = join(dir, name)
        // Publish only after a complete flush. linkSync atomically rejects
        // an existing destination, including a symlink created after preview.
        const temporary = join(dir, '.writing-' + key())
        const fd = openSync(
          temporary,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
          0o600,
        )
        let saved: Stats
        try {
          try {
            writeFileSync(fd, bytes)
            fsyncSync(fd)
            saved = fstatSync(fd)
            check(
              regular(saved) && saved.size === bytes.length && same(saved, stat(temporary)),
              '文件已变化，请核对交付目录。',
            )
          } finally {
            closeSync(fd)
          }
          linkSync(temporary, path)
        } finally {
          unlinkSync(temporary)
        }
        check(same(saved, stat(path)) && regular(stat(path)), '文件已变化，请核对交付目录。')
        return {
          name,
          digest,
          folder: relative,
          format,
          size: bytes.length,
          mac: process.platform === 'darwin',
          ...previews.issue(scope, { action: 'launch', name, format, digest, saved }),
        }
      }
      if (c.action === 'launch') {
        check(
          keys(c, ['action', 'nonce', 'approved', 'mode']) &&
            c.approved === true &&
            (c.mode === 'reveal' || c.mode === 'open'),
        )
        const item = previews.take(scope, c)
        check(item.action === 'launch')
        const { name, format, digest, saved } = item
        const path = join(folder(scope), name)
        const { bytes, stat: s } = readChecked(path)
        check(same(saved, s) && hash(bytes) === digest, '文件已变化，已阻止打开。')
        signal?.throwIfAborted()
        await openApp({ mode: c.mode, bundle: applications[format], path })
        return { opened: true }
      }
      check(false)
    } catch (error) {
      if (error instanceof DesktopError) throw error
      signal?.throwIfAborted()
      if (errorCode(error) === 'EEXIST') throw new DesktopError('已有同名文件，请修改文件名。')
      throw new DesktopError('本机交付未完成，请检查目录、权限和磁盘空间。')
    }
  }
}
export const handleDesktop = createDesktop()

export async function selfTest(
  input = { name: '交付测试.txt', text: '交接材料。', goal: '检查原句。' },
  prepare?: typeof prepareDesktopFile,
) {
  const directory = mkdtempSync(join(tmpdir(), 'consors-m58-'))
  try {
    const client = key()
    const calls: Launch[] = []
    const service = createDesktop({
      directory,
      prepare,
      openApp: async (x) => {
        calls.push(x)
      },
    })
    const req = (command: unknown, company = 'trial') => service({ client, company, command })
    const { name, text, goal } = input
    for (const format of ['docx', 'xlsx', 'txt'] as const) {
      const preview = { action: 'preview', name, text, format }
      const plan = await req(preview)
      assert.ok('nonce' in plan && plan.nonce)
      const commit = { action: 'commit', nonce: plan.nonce, approved: true }
      await assert.rejects(req(commit, 'other'))
      const receipt = await req(commit)
      assert.ok('nonce' in receipt && receipt.nonce)
      await assert.rejects(req(commit))
      await assert.rejects(req(preview))
      const item = (await req({ action: 'list', approved: true })).files?.find(
        (f) => f.name === receipt.name,
      )
      assert.ok(item)
      const file = await req({ action: 'read', ...item, approved: true })
      assert.ok(file.base64)
      const bytes = Buffer.from(file.base64, 'base64')
      assert.equal(hash(bytes), plan.digest)
      if (format === 'txt') assert.equal(bytes.toString(), text)
      else assert.equal(bytes.subarray(0, 2).toString(), 'PK')
      await req({ action: 'launch', mode: 'open', nonce: receipt.nonce, approved: true })
      assert.equal(calls.at(-1)?.bundle, applications[format])
    }
    assert.equal((await req({ action: 'list', approved: true }, 'other')).files?.length, 0)
    return { name, text, goal }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
