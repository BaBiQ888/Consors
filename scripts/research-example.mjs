// Run from a development checkout with a freshly built HTML bundle. Capture
// only downloads made by the isolated company fixture, never a live workspace.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { run, wait } from '../tests/browser-fixture.mjs'
import { load } from '../tests/load.mjs'
const after = []
const out = new URL('../docs/examples/', import.meta.url)
const ui = await run({ after: (cleanup) => after.push(cleanup) })
try {
  await ui.click('经营工作台', 'nav button')
  await ui.click('网页调研', '[data-module]')
  await ui.click('提取两页示例')
  await ui.click('生成调研简报与 PPT')
  await ui.click('授权本地团队并生成')
  for (let n = 0; n < 180 && !ui.d.querySelector('.research-page'); n++) await wait()
  const c = ui.company()
  assert.equal(c.tasks.length, 1)
  assert.equal(c.tasks[0].state, 'review')
  assert.equal(c.m13.runs[0].calls, 0)
  assert.equal(c.m18.files.length, 2)
  assert.match(ui.d.querySelector('.research-page').textContent, /1200 元/)
  await ui.click('下载 DOCX')
  await ui.click('下载 PPTX')
  const { readFile } = await load('frontend/modules/projects/application/documentsRead.ts')
  globalThis.DOMParser = ui.w.DOMParser
  assert.equal(ui.downloads.length, 2)
  for (const { name, blob } of ui.downloads) {
    const data = new Uint8Array(await blob.arrayBuffer())
    const draft = readFile(name, data)
    const ext = draft.content.kind
    assert.ok(['pptx', 'docx'].includes(ext))
    const saved = c.m18.files.find((file) => file.versions[0].content.kind === ext).versions[0]
    assert.deepEqual(draft.content, saved.content)
    assert.match(draft.title, /虚构示例/)
    const filename = '协作软件对比-虚构示例.' + ext
    await writeFile(new URL(filename, out), data, { flag: 'wx' })
    console.log(filename, data.length, 'bytes · round trip passed')
  }
} finally {
  for (const cleanup of after) cleanup()
}
