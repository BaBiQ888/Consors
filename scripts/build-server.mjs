import { backendTypes } from './backend-types.mjs'
import { mkdir } from 'node:fs/promises'
await backendTypes(false)
await mkdir('backend/generated', { recursive: true })
import { bundleNode } from './build-meta.mjs'
await bundleNode('shared/application/execution.ts', 'backend/generated/worker.mjs', {
  piOnly: true,
})
await bundleNode('shared/domain/projects/desktop.ts', 'backend/generated/documents.mjs')
await bundleNode(
  'shared/domain/platform/persistentWorkspace-store.ts',
  'backend/generated/workspace.mjs',
)
console.log('Built portable service modules')
