import { mkdir, writeFile } from 'node:fs/promises'
import { load } from '../tests/load.mjs'
const { makeDemo } = await load('frontend/demos/demo.ts')
const { backup, restore } = await load('shared/domain/office/model.ts')
const { currentVersion } = await load('shared/domain/projects/review.ts')
const company = await makeDemo()
const data = backup(company)
const copy = restore(data, [])
const [second, first] = copy.projects
await mkdir('docs/examples', { recursive: true })
await writeFile('docs/examples/M4-审阅示例.json', data + '\n')
await writeFile('docs/examples/M4-批准稿.md', currentVersion(first).body)
await writeFile('docs/examples/M4-返工稿.md', currentVersion(second).body)
