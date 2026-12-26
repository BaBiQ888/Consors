import { photoModels } from './photo-models.mjs'
import { uiLicenses } from './build-meta.mjs'
import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
const desktop = process.argv.includes('--desktop')
const licenses = [
  ...(await uiLicenses()),
  await readFile('vendor/mediapipe/NOTICE', 'utf8'),
  await readFile('vendor/mediapipe/LICENSE', 'utf8'),
]
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid package version')
// Embed the local extractors so a file URL also runs without a server or CDN.
const worker64 = (
  await build({
    stdin: {
      contents:
        "import { extract64 } from './frontend/modules/projects/application/worker64';self.onmessage=e=>self.postMessage(extract64(e.data))",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    target: 'es2020',
    treeShaking: true,
  })
).outputFiles[0].text
const photoWorker = (
  await build({
    entryPoints: ['frontend/modules/office/application/photo/worker.ts'],
    bundle: true,
    write: false,
    minify: true,
    format: 'iife',
    target: 'es2020',
    define: { __FACE_MODELS__: JSON.stringify(await photoModels()) },
  })
).outputFiles[0].text
const result = await build({
  entryPoints: [desktop ? 'desktop/web/start.ts' : 'frontend/app/main.tsx'],
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'inline',
  define: {
    'process.env.NODE_ENV': '"production"',
    __CONSORS_64__: JSON.stringify(worker64),
    __CONSORS_PHOTO__: JSON.stringify(photoWorker),
  },
})
const styles = [
  'frontend/styles/style.css',
  'frontend/styles/meeting.css',
  'frontend/styles/review.css',
  'frontend/styles/duty.css',
  'frontend/styles/studio.css',
  'frontend/styles/mission.css',
  'frontend/styles/agent.css',
  'frontend/styles/rooms.css',
  'frontend/modules/office/styles/meeting-level.css',
  'frontend/styles/build.css',
  'frontend/styles/supervision.css',
  'frontend/styles/workspace.css',
  'frontend/styles/head-actions.css',
  'frontend/styles/staff-chat.css',
  'frontend/styles/company-assistant.css',
  'frontend/modules/employees/styles/operations.css',
  'frontend/modules/collaboration/styles/teamwork.css',
  'frontend/modules/tools/styles/skills.css',
  'frontend/modules/knowledge/styles/library.css',
  'frontend/modules/collaboration/styles/meetings.css',
  'frontend/modules/office/styles/talent.css',
  'frontend/modules/projects/styles/documents.css',
  'frontend/modules/organization/styles/finance.css',
  'frontend/modules/office/styles/social.css',
  'frontend/modules/office/styles/expansion.css',
  'frontend/modules/platform/styles/cloud.css',
  'frontend/modules/collaboration/styles/partnerships.css',
  'frontend/modules/organization/styles/marketplace.css',
  'frontend/modules/office/styles/industries.css',
  'frontend/modules/projects/styles/retrospective.css',
  'frontend/modules/projects/styles/procedures.css',
  'frontend/modules/platform/styles/recovery.css',
  'frontend/modules/quality/styles/modelCheck.css',
  'frontend/modules/employees/styles/models.css',
  'frontend/modules/knowledge/styles/memory.css',
  'frontend/modules/employees/styles/scheduling.css',
  'frontend/modules/knowledge/styles/webResearch.css',
  'frontend/modules/tools/styles/integrations.css',
  'frontend/modules/knowledge/styles/retrieval.css',
  'frontend/modules/tools/styles/sandbox.css',
  'frontend/modules/platform/styles/cloudTasks.css',
  'frontend/modules/collaboration/styles/collaboration.css',
  'frontend/modules/collaboration/styles/inbox.css',
  'frontend/modules/employees/styles/planning.css',
  'frontend/modules/tools/styles/runtime.css',
  'frontend/modules/tools/styles/browser.css',
  'frontend/modules/knowledge/styles/learning.css',
  'frontend/modules/quality/styles/traces.css',
  'frontend/modules/employees/styles/decisions.css',
  'frontend/modules/tools/styles/dynamicBrowser.css',
  'frontend/modules/platform/styles/persistentWorkspace.css',
  'frontend/modules/collaboration/styles/negotiation.css',
  'frontend/modules/quality/styles/review.css',
  'frontend/modules/knowledge/styles/context.css',
  'frontend/modules/knowledge/styles/memoryStore.css',
  'frontend/modules/tools/styles/plugins.css',
  'frontend/modules/projects/styles/workflow.css',
  'frontend/modules/quality/styles/evaluation.css',
  'frontend/modules/projects/styles/desktopActions.css',
  'frontend/modules/organization/styles/tenants.css',
  'frontend/modules/platform/styles/workers.css',
  'frontend/modules/organization/styles/billing.css',
  'frontend/modules/office/styles/macHost.css',
  'frontend/modules/projects/styles/scheduling.css',
  'frontend/modules/projects/styles/execution.css',
  'frontend/modules/projects/styles/approval.css',
  'frontend/modules/projects/styles/packaging.css',
  'frontend/modules/quality/styles/playback.css',
  'frontend/styles/deliveryProject.css',
  'frontend/styles/harness.css',
  'frontend/styles/market.css',
  'frontend/styles/aftercare.css',
  'frontend/styles/workflow.css',
  'frontend/styles/automation.css',
  'frontend/styles/relay.css',
  'frontend/styles/research.css',
  'frontend/styles/company-surface.css',
  'frontend/modules/office/styles/appearance.css',
  'frontend/modules/office/styles/photo.css',
]
const css = (await Promise.all(styles.map((file) => readFile(file, 'utf8')))).join('\n')
const code = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
if (desktop) {
  const page = await readFile('desktop/web/index.html', 'utf8')
  await writeFile('desktop/ui/index.html', page.replace('__VERSION__', version))
  await writeFile('desktop/ui/office.js', result.outputFiles[0].text)
  await writeFile('desktop/ui/office.css', css)
  await writeFile('desktop/ui/NOTICE.txt', licenses.join('\n'))
} else await writeFile(
  'Consors.html',
  `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Consors · 我的办公室</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#eef1e9">
<meta name="consors-version" content="${version}">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; media-src blob:; worker-src blob:">
<style>${css}</style></head><body><div id="root"></div><script>${code}</script>
<!-- ${licenses.join('\n').replaceAll('--', '—')} --></body></html>`,
)
console.log(desktop ? 'Built desktop UI' : 'Built Consors.html')
