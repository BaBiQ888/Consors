import { spawnSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isEntry } from './is-entry.mjs'

const root = new URL('../', import.meta.url)
const help =
  "请指定单个模块。例如 make test FILE=tests/mission-turns.test.mjs PATTERN='^M7 ' 或 npm run test:module -- tests/mission-turns.test.mjs '^M7 '"

export function testArguments(args) {
  const [file, pattern] = args
  if (
    !file ||
    args.length > 2 ||
    !/^tests\/[\w-]+(?:\.[\w-]+)*\.test\.mjs$/.test(file) ||
    !lstatSync(new URL('tests', root), { throwIfNoEntry: false })?.isDirectory() ||
    !lstatSync(new URL(file, root), { throwIfNoEntry: false })?.isFile()
  )
    throw Error(help)
  const flags = ['--test', '--test-concurrency=1']
  if (pattern !== undefined) {
    if (
      !pattern.trim() ||
      pattern.startsWith('--') ||
      pattern.endsWith('.test.mjs') ||
      pattern.startsWith('tests/')
    )
      throw Error(help)
    new RegExp(pattern)
    flags.push('--test-name-pattern=' + pattern)
  }
  return [...flags, file]
}

if (isEntry(import.meta.url)) {
  try {
    const args = testArguments(process.argv.slice(2))
    const result = spawnSync(process.execPath, args, { cwd: fileURLToPath(root), stdio: 'inherit' })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
