import { mkdir, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
const res = await build({
  stdin: {
    contents: "export * from './shared/domain/platform/work'; export {runPi} from './frontend/modules/employees/application/pi'",
    resolveDir: process.cwd(),
  },
  write: false,
  bundle: true,
  platform: 'node',
  format: 'esm',
})
const { runPi, grant, samplePrompt, sampleText } = await import(
  'data:text/javascript;base64,' + Buffer.from(res.outputFiles[0].contents).toString('base64')
)
const scope = { company: 'studio', owner: 'editor', task: 'brief', source: 'minutes' }
const source = { id: scope.source, name: '选题会记录.md', text: sampleText }
const output = await runPi({
  scope,
  grant: grant(scope, source),
  engine: 'extract',
  name: '本地摘录',
  role: '内容编辑',
  prompt: samplePrompt,
  signal: new AbortController().signal,
  step: console.log,
})
await mkdir('docs/examples', { recursive: true })
await writeFile('docs/examples/选题会记录.md', sampleText)
await writeFile('docs/examples/选题会简报.md', output.body)
