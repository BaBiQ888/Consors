import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'

// Keep the split-package smoke test on the same file list as the release.
const transportContracts = [
  'shared/package.json',
  'shared/dist/contracts/api.js',
  'shared/dist/contracts/bytes.js',
  'shared/dist/contracts/session.js',
]
export const frontendFiles = [
  'Makefile',
  'Consors.html',
  'frontend/start.mjs',
  'frontend/host/bridge.mjs',
  'frontend/host/page.mjs',
  ...transportContracts,
]
export const backendContracts = [
  ...transportContracts,
  'shared/dist/contracts/agent-runtime.js',
  'shared/dist/contracts/company-assistant.js',
  'shared/dist/contracts/experience.js',
  'shared/dist/contracts/memory.js',
  'shared/dist/contracts/knowledge.js',
  'shared/dist/contracts/model-protocols.js',
  'shared/dist/contracts/sandbox.js',
  'shared/dist/contracts/work-status.js',
  'shared/dist/contracts/work-order.js',
]

// Explicit entries may have a symlinked parent even if the final file is regular.
export async function releasePath(root, file, directory = false) {
  const parts = file.split('/')
  if (
    parts.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        /[\\:\x00-\x1f]/.test(part) ||
        (/^(\.consors|\.git|node_modules|\.npmrc|\.env(?:\.|$))/i.test(part) &&
          !['.gitattributes', '.gitignore', '.github', '.env.example'].includes(part)) ||
        /(?:^|\.)local(?:\.|$)|\.(?:log|db|sqlite3?|pem|p12|key|pfx|heapsnapshot)(?:[-.]|$)/i.test(
          part,
        ),
    )
  )
    throw Error('发布包路径不允许包含运行数据或本机配置')
  let path = root
  for (const [i, part] of parts.entries()) {
    path = join(path, part)
    const info = await lstat(path)
    const folder = directory || i < parts.length - 1
    if (folder ? !info.isDirectory() : !info.isFile()) throw Error('发布包拒绝链接或类型异常的路径')
  }
  return path
}

export async function releaseFile(root, file) {
  const content = await readFile(await releasePath(root, file))
  if (file.split('/').at(-1) === '.env.example') {
    for (const line of content.toString('utf8').split(/\r?\n/)) {
      const pair = line.match(/^\s*(?:export\s+)?([\w]+)\s*=(.*)$/)
      if (
        pair &&
        /(?:^|_)(?:KEY|TOKEN|SECRET|INVITE|WEBHOOK|PASSWORD)$/i.test(pair[1]) &&
        pair[2].trim()
      )
        throw Error('示例配置中的敏感字段必须留空')
    }
  }
  return content
}
