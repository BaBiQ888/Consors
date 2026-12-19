import { exact, record } from './input.ts'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { WorkspaceService } from './application/workspace.ts'
import { SqliteWorkspaces } from './workspace-store.ts'

export function createWorkspace({ directory = '.consors' }: { directory?: string } = {}) {
  const service = new WorkspaceService(new SqliteWorkspaces(directory))
  return async function workspace(data: unknown, signal?: AbortSignal) {
    const invalid = '请核对客户端身份、公司和工作区请求。'
    if (!exact(data, ['client', 'company', 'command'])) throw Error(invalid)
    const { client, company, command } = data
    if (
      typeof client !== 'string' ||
      !/^[a-f0-9]{48}$/.test(client) ||
      typeof company !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(company) ||
      !record(command)
    ) {
      throw Error(invalid)
    }
    return service.access(client, company, command, signal)
  }
}

export const handleWorkspace = createWorkspace()

export async function selfTest() {
  const directory = mkdtempSync(join(tmpdir(), 'consors-m50-'))
  try {
    const client = randomBytes(24).toString('hex')
    const req = (command: unknown, company = 'check') =>
      createWorkspace({ directory })({ client, company, command })
    const file = { name: 'seats.csv', text: '场次,展区,余位\n10:00,主展厅,24\n14:30,创意工坊,8' }
    const summarize = { id: 'main', action: 'summarize', file, index: 2, version: 0, run: 'check1' }
    await req(summarize)
    const open = { id: 'main', action: 'open' }
    const loaded = await req(open)
    assert.ok(loaded.page.files[0])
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
