import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
const result = await build({
  entryPoints: ['src/app.tsx'],
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const css =
  (await readFile('src/style.css', 'utf8')) +
  '\n' +
  (await readFile('src/meeting.css', 'utf8')) +
  '\n' +
  (await readFile('src/review.css', 'utf8')) +
  '\n' +
  (await readFile('src/duty.css', 'utf8')) +
  '\n' +
  (await readFile('src/studio.css', 'utf8')) +
  '\n' +
  (await readFile('src/mission.css', 'utf8')) +
  '\n' +
  (await readFile('src/agent.css', 'utf8')) +
  '\n' +
  (await readFile('src/rooms.css', 'utf8')) +
  '\n' +
  (await readFile('src/build.css', 'utf8')) +
  '\n' +
  (await readFile('src/supervision.css', 'utf8'))
const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const licenses = await Promise.all(
  ['react', 'react-dom', 'scheduler', 'lucide-react', 'three'].map(
    async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8')),
  ),
)
licenses.push(
  await readFile('vendor/pi/LICENSE', 'utf8'),
  await readFile('node_modules/typebox/license', 'utf8'),
)
await writeFile(
  'Consors.html',
  `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Consors · 我的办公室</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#eef1e9">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; worker-src blob:">
<style>${css}</style></head><body><div id="root"></div><script>${code}</script>
<!-- ${licenses.join('\n').replaceAll('--', '—')} --></body></html>`,
)
console.log('Built Consors.html')

// Ship a dependency-free Node entry point alongside the standalone page.
await build({
  entryPoints: ['src/execution.ts'],
  outfile: 'server/worker.mjs',
  platform: 'node',
  format: 'esm',
  bundle: true,
  minify: true,
  target: 'node22',
  legalComments: 'inline',
  banner: { js: '/*\n' + licenses.slice(-2).join('\n') + '\n*/' },
})
