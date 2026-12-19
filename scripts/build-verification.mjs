import { mkdir } from 'node:fs/promises'
await mkdir('backend/generated', { recursive: true })
import { bundleNode } from './build-meta.mjs'
for (const name of ['agent', 'delivery', 'aftercare', 'workflow']) {
  await bundleNode(
    'scripts/' + name + '-verification.mjs',
    'backend/generated/' + name + '-verification.mjs',
    { verification: true },
  )
}
console.log('Built portable acceptance checks')
