import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
const root = process.argv[2] ?? 'node_modules/@earendil-works'
const dest = 'vendor/pi'
await mkdir(dest, { recursive: true })
for (const [pkg, files] of Object.entries({
  'pi-agent-core': ['agent', 'agent-loop'],
  'pi-ai': ['utils/event-stream', 'utils/validation'],
})) {
  const info = JSON.parse(await readFile(join(root, pkg, 'package.json'), 'utf8'))
  if (info.name !== '@earendil-works/' + pkg || info.version !== '0.80.3')
    throw Error('Pi 0.80.3 required')
  for (const file of files) {
    const name = file.split('/').at(-1) + '.js'
    const source = await readFile(join(root, pkg, 'dist', file + '.js'), 'utf8')
    await writeFile(
      join(dest, name),
      source
        .replace('@earendil-works/pi-ai/compat', './compat.js')
        .replace(/^\/\/# sourceMappingURL=.*$/gm, '')
        .trimEnd() + '\n',
    )
  }
}
