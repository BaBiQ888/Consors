import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createHash } from 'node:crypto'
import { closeSync, mkdirSync, openSync, lstatSync, chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { accessWorkspace, WorkspaceError } from './workspace-store.mjs'

const denied = '工作区存储不可用，请检查本机目录、文件权限和剩余空间。'
function database(directory) {
  // Only one fixed filename is ever opened. Never resolve user/file names
  // against this directory. Refuse symlinks and hardlinks for the database.
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (!lstatSync(directory).isDirectory()) throw Error(denied)
  const path = join(directory, 'workspace.sqlite')
  try {
    closeSync(openSync(path, 'wx', 0o600))
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const s = lstatSync(path + suffix, { throwIfNoEntry: false })
    if (s && (!s.isFile() || s.nlink !== 1)) throw Error(denied)
  }
  chmodSync(path, 0o600)
  return new DatabaseSync(path)
}

export function createWorkspace({ directory = '.consors' } = {}) {
  return async function workspace(data, signal) {
    const { client, company, command } = data ?? {}
    if (
      !data ||
      Object.keys(data).length !== 3 ||
      typeof client !== 'string' ||
      !/^[a-f0-9]{48}$/.test(client) ||
      typeof company !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(company) ||
      !command ||
      typeof command !== 'object' ||
      Array.isArray(command)
    )
      throw Error('请核对客户端身份、公司和工作区请求。')
    signal?.throwIfAborted()
    const key = createHash('sha256')
      .update(client + '\n' + company)
      .digest('hex')
    let db
    try {
      db = database(directory)
      return accessWorkspace(db, key, command, signal)
    } catch (error) {
      signal?.throwIfAborted()
      throw error instanceof WorkspaceError ? error : Error(denied)
    } finally {
      // Closing rolls back an unfinished transaction, including aborted writes.
      db?.close()
    }
  }
}

export const handleWorkspace = createWorkspace()

export async function selfTest() {
  const directory = mkdtempSync(join(tmpdir(), 'consors-m50-'))
  try {
    const client = randomBytes(24).toString('hex')
    const req = (command, company = 'check') =>
      createWorkspace({ directory })({ client, company, command })
    const file = { name: 'seats.csv', text: '场次,展区,余位\n10:00,主展厅,24\n14:30,创意工坊,8' }
    const summarize = { id: 'main', action: 'summarize', file, index: 2, version: 0, run: 'check1' }
    await req(summarize)
    const open = { id: 'main', action: 'open' }
    const loaded = await req(open)
    assert.match(loaded.page.files[0].text, /余位合计 32。/)
    await req({ ...summarize, version: 1, run: 'check2', file: { ...file, text: file.text + '0' } })
    const restored = await req({ id: 'main', action: 'restore', at: 1, version: 2, run: 'check3' })
    assert.equal(restored.head, 3)
    assert.deepEqual(restored.page.files, loaded.page.files)
    await assert.rejects(req(summarize), /版本/)
    assert.equal((await req(open, 'other')).page.files.length, 0)
    return true
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
