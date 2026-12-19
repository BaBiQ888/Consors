// Local service only. Preview tickets are short lived, single use and scoped to
// the browser and company. Only freshly generated output can be opened in an app.
import { randomBytes, createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  linkSync,
  unlinkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  opendirSync,
  readSync,
  rmSync,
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
const lifetime = 120_000
const maxFile = 1_000_000
const maxFiles = 100
const hash = (value) => createHash('sha256').update(value).digest('hex')
const key = () => randomBytes(24).toString('hex')
const ticket = (v) => typeof v === 'string' && /^[a-f0-9]{48}$/.test(v)
function keys(value, fields) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((k) => Object.hasOwn(value, k))
  )
}
class DesktopError extends Error {}
function check(value, msg = '请检查桌面操作、文件和本次授权。') {
  if (!value) throw new DesktopError(msg)
}
function validName(name) {
  return (
    typeof name === 'string' &&
    name.length <= 96 &&
    !name.startsWith('.') &&
    !name.includes('..') &&
    !/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(name.normalize('NFKC')) &&
    /\.(?:txt|docx|xlsx)$/.test(name)
  )
}
const stat = (path) => lstatSync(path, { throwIfNoEntry: false })
const regular = (s) => s?.isFile() && s.nlink === 1 && s.size > 0 && s.size <= maxFile
const same = (a, b) =>
  a?.dev === b?.dev && a?.ino === b?.ino && a?.mtimeMs === b?.mtimeMs && a?.size === b?.size
function readChecked(path) {
  const before = stat(path)
  check(regular(before), '文件不可读取，请刷新目录。')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const opened = fstatSync(fd)
    check(regular(opened) && same(before, opened), '文件已变化，请刷新目录。')
    const bytes = Buffer.alloc(opened.size)
    let offset = 0
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset)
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
function list(path) {
  if (!stat(path)) return []
  const dir = opendirSync(path)
  const files = []
  try {
    let seen = 0
    for (let entry; (entry = dir.readSync()); ) {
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
async function launch({ mode, path, bundle }) {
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

export function createDesktop({
  directory = '.consors',
  clock = Date.now,
  openApp = launch,
  prepare,
} = {}) {
  const root = resolve(directory)
  const pending = new Map()
  function folder(scope, create = false) {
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
  function drop(id) {
    clearTimeout(pending.get(id)?.timer)
    pending.delete(id)
  }
  function previewBytes(scope, digest, bytes) {
    // Share identical pending previews only within this scope. Copy a fresh
    // payload so a small typed-array view cannot pin a large encoder buffer.
    for (const item of pending.values()) {
      if (item.scope === scope && item.digest === digest && item.bytes) return item.bytes
    }
    return Buffer.from(bytes)
  }
  function issue(scope, action, data) {
    if (pending.size >= 64) drop(pending.keys().next().value)
    const nonce = key(),
      expires = clock() + lifetime
    const timer = setTimeout(() => pending.delete(nonce), lifetime).unref()
    pending.set(nonce, { scope, action, expires, timer, ...data })
    return { nonce, expires }
  }
  function take(scope, command) {
    const item = ticket(command.nonce) && pending.get(command.nonce)
    check(
      item &&
        item.scope === scope &&
        item.expires > clock() &&
        (command.action === 'revoke' || item.action === command.action),
      '授权已撤销、用过或过期，请重新预览。',
    )
    drop(command.nonce)
    return item
  }
  return async function desktop(data, signal) {
    try {
      signal?.throwIfAborted()
      const { client, company, command: c } = data ?? {}
      check(
        keys(data, ['client', 'company', 'command']) &&
          ticket(client) &&
          typeof company === 'string' &&
          /^[a-zA-Z0-9_-]{1,64}$/.test(company) &&
          typeof c?.action === 'string',
      )
      const scope = hash(client + '\n' + company).slice(0, 32)
      for (const [id, item] of pending) if (item.expires <= clock()) drop(id)
      const relative = '.consors/desktop/' + scope + '/'
      if (c.action === 'revoke') {
        check(keys(c, ['action', 'nonce']))
        take(scope, c)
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
            typeof c.format === 'string' &&
            Object.hasOwn(applications, c.format),
        )
        const encode = prepare ?? (await import('../../generated/documents.mjs')).prepare58
        signal?.throwIfAborted()
        let result
        try {
          result = encode({ name: c.name, text: c.text }, c.format)
        } catch (err) {
          throw new DesktopError(err.message)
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
          ...issue(scope, 'commit', {
            name,
            bytes: previewBytes(scope, digest, bytes),
            digest,
            format,
          }),
        }
      }
      if (c.action === 'commit') {
        check(keys(c, ['action', 'nonce', 'approved']) && c.approved === true)
        const { name, bytes, digest, format } = take(scope, c)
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
        let saved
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
          ...issue(scope, 'launch', { name, format, digest, saved }),
        }
      }
      if (c.action === 'launch') {
        check(
          keys(c, ['action', 'nonce', 'approved', 'mode']) &&
            c.approved === true &&
            ['reveal', 'open'].includes(c.mode),
        )
        const { name, format, digest, saved } = take(scope, c)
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
      if (error?.code === 'EEXIST') throw new DesktopError('已有同名文件，请修改文件名。')
      throw new DesktopError('本机交付未完成，请检查目录、权限和磁盘空间。')
    }
  }
}
export const handleDesktop = createDesktop()

export async function selfTest(
  input = { name: '交付测试.txt', text: '交接材料。', goal: '检查原句。' },
  prepare,
) {
  const directory = mkdtempSync(join(tmpdir(), 'consors-m58-'))
  try {
    const client = key()
    const calls = []
    const service = createDesktop({ directory, prepare, openApp: async (x) => calls.push(x) })
    const req = (command, company = 'trial') => service({ client, company, command })
    const { name, text, goal } = input
    for (const format of ['docx', 'xlsx', 'txt']) {
      const preview = { action: 'preview', name, text, format }
      const plan = await req(preview)
      const commit = { action: 'commit', nonce: plan.nonce, approved: true }
      await assert.rejects(req(commit, 'other'))
      const receipt = await req(commit)
      await assert.rejects(req(commit))
      await assert.rejects(req(preview))
      const item = (await req({ action: 'list', approved: true })).files.find(
        (f) => f.name === receipt.name,
      )
      const file = await req({ action: 'read', ...item, approved: true })
      const bytes = Buffer.from(file.base64, 'base64')
      assert.equal(hash(bytes), plan.digest)
      if (format === 'txt') assert.equal(bytes.toString(), text)
      else assert.equal(bytes.subarray(0, 2).toString(), 'PK')
      await req({ action: 'launch', mode: 'open', nonce: receipt.nonce, approved: true })
      assert.equal(calls.at(-1).bundle, applications[format])
    }
    assert.equal((await req({ action: 'list', approved: true }, 'other')).files.length, 0)
    return { name, text, goal }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
