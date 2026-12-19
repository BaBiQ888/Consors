import { lstatSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

// Ignored output directories can outlive a checkout. Never follow a link when
// emitting declarations, ESM modules or portable bundles.
export function distFiles(folder) {
  const path = resolve(root, folder)
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info) return []
  if (!info.isDirectory()) throw Error('编译目录不能是链接或文件 ' + folder)
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '.DS_Store' && entry.isFile()) return []
    const name = folder + '/' + entry.name
    if (entry.isDirectory()) return distFiles(name)
    if (!entry.isFile()) throw Error('编译目录只允许普通文件 ' + name)
    return [name]
  })
}

export const serviceBundles = {
  worker: 'shared/application/execution.ts',
  documents: 'shared/domain/projects/desktop.ts',
  workspace: 'shared/domain/platform/persistentWorkspace-store.ts',
}
export const verificationBundles = Object.fromEntries(
  ['agent', 'delivery', 'aftercare', 'workflow'].map((name) => [
    name + '-verification', 'scripts/' + name + '-verification.mjs',
  ]),
)
export const bundlePath = (name) => 'backend/dist/generated/' + name + '.js'
export const bundles = [...Object.keys(serviceBundles), ...Object.keys(verificationBundles)].map(bundlePath)
