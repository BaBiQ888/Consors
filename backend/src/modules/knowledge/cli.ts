import { pathToFileURL } from 'node:url'
import { realpathSync } from 'node:fs'
import { manage } from './application/catalog.ts'
import { knowledgeAdmin, knowledgeReader } from './adapters/sqlite.ts'

async function request() {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of process.stdin) {
    const part = Buffer.from(chunk)
    size += part.byteLength
    if (size > 32768) throw Error()
    chunks.push(part)
  }
  const data: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  return data
}

const entry = process.argv[1]
if (entry && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  try {
    const path = process.env.CONSORS_KNOWLEDGE_DB
    if (!path || process.argv.length !== 2) throw Error()
    console.log(JSON.stringify(manage(knowledgeAdmin(path), await request(), knowledgeReader(path))))
  } catch {
    console.error('知识库操作失败，请核对独立库路径、文件权限、命令、授权、版本和配额。')
    process.exitCode = 1
  }
}
