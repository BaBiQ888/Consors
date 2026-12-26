import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { verifyWorkflow } from '../backend/dist/generated/workflow-verification.js'
import { createWorkspace, selfTest as checkStorage } from '../backend/dist/modules/tools/workspace.js'
import { selfTest as browserTest } from '../backend/dist/modules/tools/browser.js'

async function persist(file) {
  const directory = await mkdtemp(join(tmpdir(), 'consors-day-'))
  try {
    const client = randomBytes(24).toString('hex')
    const request = (command) => createWorkspace({ directory })({ client, company: 'day', command })
    await request({ id: 'main', action: 'summarize', file, index: 2, version: 0, run: 'day1' })
    const reopened = await request({ id: 'main', action: 'open' })
    return reopened.page.files.find((f) => f.name === 'report.md').text
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
try {
  const live = process.argv.includes('--browser')
  if (!live)
    console.log('使用本地演练数据。要实测独立 Chromium 的登录、上传与下载，请追加 --browser。')
  const csv = live ? await browserTest() : undefined
  if (live && typeof csv !== 'string') throw Error('浏览器没有交回场次表。')
  await checkStorage()
  console.log('✓ 已在临时工作区验证恢复旧版本、拒绝过期写入与公司隔离')
  const result = await verifyWorkflow({ csv, persist, log: (msg) => console.log('✓ ' + msg) })
  console.log('\n' + result.text + '\n\n开放日验收通过。使用本地协商与评审，演练数据已清理。')
} catch (e) {
  console.error('开放日验收未通过。', e.message)
  process.exitCode = 1
}
