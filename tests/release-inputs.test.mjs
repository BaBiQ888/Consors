import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { releaseFile, releasePath } from '../scripts/release-inputs.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'consors-archive-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}
test('本地打包 · 拒绝本机配置、运行数据和路径跳转，保留仓库协作文件', async (t) => {
  const root = await fixture(t)
  for (const path of [
    '.env',
    '.env.local',
    '.consors-models.local.json',
    '.consors-models.local.json.temporary.tmp',
    'nested/.consors/db.mjs',
    '../source.md',
    'a\\b.md',
    '/absolute.md',
    'source/.git/config',
    'test.sqlite-wal',
    'keys.pem',
    'work.local.mjs',
    'trace.log',
    'test.heapsnapshot',
    'node_modules/mod/index.mjs',
  ]) {
    await assert.rejects(releasePath(root, path), /发布包路径/, path)
  }
  await mkdir(join(root, '.github'))
  await writeFile(join(root, '.github', 'pull_request_template.md'), 'template')
  assert.equal(String(await releaseFile(root, '.github/pull_request_template.md')), 'template')
})

test('本地打包 · 普通文件和父目录不能通过软链接替换', async (t) => {
  const root = await fixture(t)
  await mkdir(join(root, 'source'))
  await writeFile(join(root, 'source', 'note.md'), 'fixture')
  await symlink(
    join(root, 'source'),
    join(root, 'docs'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  await assert.rejects(releaseFile(root, 'docs/note.md'), /拒绝链接/)
  await assert.rejects(releasePath(root, 'docs', true), /拒绝链接/)
  if (process.platform !== 'win32') {
    await symlink('source/note.md', join(root, 'readme.md'))
    await assert.rejects(releaseFile(root, 'readme.md'), /拒绝链接/)
  }
})

test('本地打包 · 示例中的敏感字段须为空，异常不回显内容', async (t) => {
  const root = await fixture(t)
  const path = join(root, '.env.example')
  await writeFile(path, 'CONSORS_API_KEY=\nCONSORS_PORT=4399\n')
  assert.ok((await releaseFile(root, '.env.example')).length)
  for (const field of [
    'KEY',
    'CONSORS_API_KEY',
    'CONSORS_CLOUD_INVITE',
    'CONSORS_GITHUB_TOKEN',
    'CONSORS_FEISHU_WEBHOOK',
    'CONSORS_STRIPE_WEBHOOK_SECRET',
    'PASSWORD',
  ]) {
    await writeFile(path, 'export ' + field + ' = fixture-value\n')
    await assert.rejects(releaseFile(root, '.env.example'), {
      message: '示例配置中的敏感字段必须留空',
    })
  }
})
