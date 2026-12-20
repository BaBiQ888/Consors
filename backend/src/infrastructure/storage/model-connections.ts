import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import type { ConnectionStore } from '../../application/model-connections.ts'

const limit = 192 * 1024
const invalid = () => Error('无法读写本机模型连接，请检查文件、权限和内容。')

// Local configuration lives outside the SQLite data and backup directories.
// The bounded, synchronous replacement only runs on explicit administrator edits.
export function modelFile(path: string): ConnectionStore {
  const stat = () => {
    const info = lstatSync(path, { throwIfNoEntry: false })
    if (!info) return
    if (!info.isFile() || info.nlink !== 1 || info.size > limit ||
        (process.getuid && (info.uid !== process.getuid() || (info.mode & 0o077)))) throw invalid()
    return info
  }
  return {
    read() {
      try {
        const file = stat()
        if (!file) return []
        const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
        try {
          const after = fstatSync(fd)
          if (!after.isFile() || after.ino !== file.ino || after.dev !== file.dev) throw invalid()
          const data = Buffer.alloc(file.size + 1)
          if (readSync(fd, data) !== file.size) throw invalid()
          return JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(data.subarray(0, file.size)))
        } finally { closeSync(fd) }
      } catch { throw invalid() }
    },
    save(entries) {
      const temp = path + '.' + randomUUID() + '.tmp'
      let created = false
      try {
        stat()
        const body = JSON.stringify(entries)
        if (Buffer.byteLength(body) > limit) throw invalid()
        const fd = openSync(temp, 'wx', 0o600)
        created = true
        try {
          writeFileSync(fd, body)
          fsyncSync(fd)
        } finally { closeSync(fd) }
        renameSync(temp, path)
      } catch {
        if (created) try { unlinkSync(temp) } catch { /* never disclose a private path */ }
        throw invalid()
      }
    },
  }
}
