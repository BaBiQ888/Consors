import assert from 'node:assert/strict'
import { createHash, webcrypto } from 'node:crypto'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { unzipSync, zipSync } from 'fflate'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [core, review, { packProject, verifyPackage, maxPackageSize }] = await Promise.all(
  ['shared/domain/projects/deliveryProject.ts', 'frontend/modules/projects/application/approval.ts', 'frontend/modules/projects/application/packaging.ts'].map((name) => load(name)),
)
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const text = (b) => new TextDecoder().decode(b)
const enc = (s) => new TextEncoder().encode(s)
const facts = '# 读书会\n本周六可预约 26 席。\n中文与 emoji 🏡，保留 < & >。'
function fixture() {
  const c = { id: 'company', staff: [{ id: 'owner', name: '内部员工名' }] }
  const p = core.savePlan(c, {
    title: '山野书店 / 读书会',
    goal: '内部交付要求',
    source: '活动周六开始。\n仅内部使用的联系电话。',
    due: Date.now() + 3600000,
    steps: ['facts', 'summary'].map((id, i) => ({
      id,
      title: i ? '名单汇总' : '报名资料',
      owner: 'owner',
      kind: id,
      prompt: '内部指令',
      minutes: 20,
      deps: i ? ['facts'] : [],
    })),
  })
  core.record(p, { type: 'start', step: 'facts', engine: 'local', at: Date.now() })
  core.submitVersion(p, 'facts', '旧稿已撤销', 'local')
  review.returnStep(p, 'facts', 1, '仅内部可见的意见', true)
  review.reviseStep(p, 'facts', 1, facts, true)
  review.approveStep(p, 'facts', 2, true)
  core.record(p, { type: 'start', step: 'summary', engine: 'local', at: Date.now() })
  core.submitVersion(p, 'summary', '另一项交付内容', 'local')
  review.approveStep(p, 'summary', 1, true)
  assert.ok(core.validPortfolio(c.portfolio))
  return { p, c }
}

test('M66 · only current approved versions, deterministic original Markdown and editable Word with valid SHA-256', async () => {
  const { p } = fixture()
  const prior = structuredClone(p)
  const pack = await packProject(p)
  const { bytes, manifest, sha256 } = pack
  assert.equal(sha256, sha(bytes))
  assert.equal(pack.name, 'Consors-' + sha256.slice(0, 12) + '.zip')
  assert.deepEqual((await packProject(p, { ids: ['summary', 'facts'] })).bytes, bytes)
  assert.equal(manifest.tasks[0].version, 2)
  assert.equal(manifest.tasks[1].version, 1)
  assert.equal(manifest.source, false)
  const files = unzipSync(bytes)
  assert.equal(Object.keys(files).length, 6)
  assert.ok(!Object.hasOwn(files, 'source.txt'))
  assert.equal(text(files['01-v2.md']), facts)
  const doc = unzipSync(files['01-v2.docx'])
  assert.deepEqual(Object.keys(doc).sort(), [
    '[Content_Types].xml',
    '_rels/.rels',
    'word/document.xml',
  ])
  assert.match(text(doc['word/document.xml']), /本周六可预约 26 席。/)
  assert.match(text(doc['word/document.xml']), /🏡，保留 &lt; &amp; &gt;。/)
  assert.match(text(doc['word/document.xml']), /outlineLvl/)
  assert.deepEqual(JSON.parse(text(files['manifest.json'])), manifest)
  for (const f of manifest.files) {
    assert.equal(f.sha256, sha(files[f.name]))
    assert.equal(f.size, files[f.name].length)
  }
  const checks = text(files.SHA256SUMS).trim().split('\n')
  assert.equal(checks.length, Object.keys(files).length - 1)
  for (const line of checks) {
    const [hash, name] = line.split('  ')
    assert.equal(hash, sha(files[name]))
  }
  assert.deepEqual(await verifyPackage(bytes), { manifest, sha256 })
  assert.deepEqual(await verifyPackage(Buffer.from(bytes), p), { manifest, sha256 })
  assert.deepEqual(p, prior)
})

test('M66 · subset stays private and uses fixed safe paths. Full source requires explicit opt-in', async () => {
  const { p } = fixture()
  p.steps[0].title = '../模板/../../账单?.html'
  const pack = await packProject(p, { ids: ['facts'] })
  const files = unzipSync(pack.bytes)
  assert.deepEqual(Object.keys(files), ['01-v2.md', '01-v2.docx', 'manifest.json', 'SHA256SUMS'])
  assert.doesNotMatch(text(pack.bytes), /内部|联系电话|旧稿|名单汇总|另一项交付|summary|owner/)
  assert.equal((await verifyPackage(pack.bytes, p)).manifest.tasks.length, 1)
  const full = await packProject(p, { ids: ['facts'], source: true })
  assert.notEqual(full.sha256, pack.sha256)
  assert.equal(text(unzipSync(full.bytes)['source.txt']), p.source)
  assert.ok((await verifyPackage(full.bytes, p)).manifest.source)
  p.source = '后来更换了资料'
  await assert.rejects(verifyPackage(full.bytes, p), /审批版本不符/)
  for (const option of [
    { ids: [] },
    { ids: ['facts', 'facts'] },
    { ids: ['ghost'] },
    { source: 'true' },
  ]) {
    await assert.rejects(packProject(p, option))
  }
})

test('M66 · partial approval, equivalent-looking stale versions and modified approval history cannot pass', async () => {
  const { p } = fixture()
  const old = await packProject(p)
  await assert.rejects(verifyPackage(old.bytes, { ...p, id: 'other' }), /其他项目/)
  await assert.rejects(packProject({ ...p, events: p.events.slice(0, -1) }), /审批/)
  const altered = structuredClone(p)
  altered.states.facts.versions.at(-1).body = '同编号但正文变了'
  await assert.rejects(verifyPackage(old.bytes, altered), /不符/)
  review.returnStep(p, 'summary', 1, '重新核实人数', true)
  await assert.rejects(packProject(p, { ids: ['facts'] }), /审批/)
  await assert.rejects(verifyPackage(old.bytes, p), /审批/)
  core.submitVersion(p, 'summary', '另一项交付内容', 'manual')
  review.approveStep(p, 'summary', 2, true)
  assert.ok(core.approved(p))
  await assert.rejects(verifyPackage(old.bytes, p), /不符/)
  assert.equal((await verifyPackage(old.bytes)).sha256, old.sha256)
  const next = await packProject(p)
  assert.notEqual(next.sha256, old.sha256)
  review.reviseStep(p, 'facts', 2, '更新上游', true)
  assert.equal(p.states.summary.phase, 'stale')
  await assert.rejects(packProject(p), /审批/)
})

test('M66 · corrupt data, dangerous filenames, duplicate entries, compressed replacements and altered ZIP metadata rejected', async () => {
  const { p } = fixture()
  const { bytes } = await packProject(p)
  const pack = (files) => zipSync(files, { mtime: new Date(2000, 0, 1, 12), level: 0 })
  const entries = unzipSync(bytes)
  assert.deepEqual(pack(entries), bytes)
  const metadata = bytes.slice()
  metadata[metadata.length - 9] ^= 1
  const repeated = bytes.slice()
  const found = Buffer.from(repeated).indexOf('02-v1.md')
  repeated.set(enc('01-v2.md'), found)
  const doc = entries['01-v2.docx'].slice()
  doc[10] ^= 1
  for (const invalid of [
    new Uint8Array(),
    new Uint8Array(maxPackageSize + 1),
    enc('invalid ZIP archive'.repeat(5)),
    bytes.slice(0, -1),
    metadata,
    repeated,
    Buffer.concat([bytes, enc('extra')]),
    pack({ ...entries, '../note': enc('outside') }),
    pack({ ...entries, 'source.txt': enc('偷偷附带') }),
    pack({ ...entries, '01-v2.md': enc('内容不同') }),
    pack({ ...entries, '01-v2.docx': doc }),
    pack({ ...entries, SHA256SUMS: enc('伪造') }),
    pack({ ...entries, 'manifest.json': enc('{"schema":"bad"}') }),
    zipSync(entries, { level: 6 }),
  ])
    await assert.rejects(verifyPackage(invalid))
})

const script = (
  await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
   import {createRoot} from 'react-dom/client'
   import Panel from './frontend/modules/projects/views/PackagingPanel'
   const root=createRoot(document.querySelector('main'))
   window.paint=()=>root.render(<Panel c={window.company} navigate={id=>window.opened=id} canWrite={()=>!window.stale}
     mutate={fn=>{
       const draft=structuredClone(window.company)
       try{fn(draft)}catch(e){return false}
       window.company=draft
       window.paint()
       return true
     }} />)
 `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text

async function panel(t, company) {
  const errors = [],
    downloads = []
  const dom = new JSDOM('<main></main>', {
    url: 'file:///offline/Consors.html',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, {
    company,
    structuredClone,
    TextEncoder,
    TextDecoder,
    Blob,
    fetch: () => assert.fail('not offline'),
  })
  Object.defineProperty(w.crypto, 'subtle', { value: webcrypto.subtle })
  let offered
  w.URL.createObjectURL = (blob) => {
    offered = blob
    return 'blob:temp'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () {
    if (w.fail) throw Error('download failed')
    downloads.push({ blob: offered, name: this.download })
  }
  w.eval(script)
  w.paint()
  const find = (name) =>
    d.querySelector('[aria-label="' + name + '"]') ||
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const until = async (fn) => {
    for (let i = 0; i < 300; i++) {
      const result = fn()
      if (result) return result
      await delay(10)
    }
    assert.fail(d.body.textContent.slice(-500))
  }
  const press = async (name) => {
    const el = await until(() => {
      const e = find(name)
      return e && !e.disabled && e
    })
    el.click()
    await delay(10)
  }
  const inspect = async (bytes) => {
    const input = await until(() => find('选择交付包核验'))
    Object.defineProperty(input, 'files', {
      value: [new File([bytes], 'example.zip')],
      configurable: true,
    })
    input.dispatchEvent(new w.Event('change', { bubbles: true }))
    await until(
      () =>
        !input.disabled &&
        d.querySelector('.m66 section:last-child :is([role=alert],[role=status])'),
    )
  }
  await until(() => find('选择交付包核验'))
  return { w, d, find, until, press, inspect, downloads }
}

test('M66 · offline panel previews scope, invalidates grants on change and records just the confirmed download', async (t) => {
  const { p, c } = fixture()
  const { w, d, find, until, press, inspect, downloads } = await panel(t, c)
  assert.equal(find('附带完整来源材料').checked, false)
  await press('取消全选')
  await until(() => find('预览交付包')?.disabled)
  await press('打包 报名资料')
  await press('预览交付包')
  await until(() => find('确认本次下载'))
  assert.ok(find('下载交付包').disabled)
  assert.equal(downloads.length, 0)
  assert.equal(w.company.portfolio.projects[0].events.at(-1).type, 'approve')
  await press('确认本次下载')
  await press('附带完整来源材料')
  await until(() => !find('下载交付包'))
  assert.ok(d.body.textContent.includes('仅内部使用的联系电话'))
  await press('预览交付包')
  await until(() => find('确认本次下载'))
  assert.equal(find('确认本次下载').checked, false)
  await press('确认本次下载')
  await press('下载交付包')
  await until(() => find('查看项目回放'))
  assert.equal(downloads.length, 1)
  assert.equal(downloads[0].blob.type, 'application/zip')
  const bytes = new Uint8Array(await downloads[0].blob.arrayBuffer())
  const { sha256, manifest } = await verifyPackage(bytes, p)
  assert.equal(manifest.source, true)
  assert.equal(manifest.tasks.length, 1)
  const event = w.company.portfolio.projects[0].events.at(-1)
  assert.equal(event.type, 'export')
  assert.match(event.note, new RegExp(sha256))
  assert.doesNotMatch(event.note, /内部|联系电话|预约|旧稿/)
  assert.ok(core.validPortfolio(w.company.portfolio))
  assert.equal(find('附带完整来源材料').checked, false)
  await inspect(bytes)
  assert.match(d.body.textContent, /完整性与审批版本核对通过/)
  await press('查看项目回放')
  assert.equal(w.opened, 67)
})

test('M66 · stale company, failed browser download or hidden revision mismatch produces no export', async (t) => {
  const { c } = fixture()
  const { w, d, find, press, downloads, until } = await panel(t, c)
  for (const reason of ['stale', 'fail', 'revision', 'content']) {
    await press('预览交付包')
    await press('确认本次下载')
    const original = w.company
    if (reason === 'revision') {
      w.company = structuredClone(original)
      w.company.portfolio.projects[0].rev++
    } else if (reason === 'content') {
      w.company = structuredClone(original)
      w.company.portfolio.projects[0].states.summary.versions.at(-1).body = '相同版号的另一份内容'
    } else w[reason] = true
    await press('下载交付包')
    await until(() => d.querySelector('[role=alert]'))
    assert.equal(downloads.length, 0)
    assert.ok(!find('确认本次下载'))
    assert.equal(w.company.portfolio.projects[0].events.at(-1).type, 'approve')
    w.company = original
    if (reason === 'stale' || reason === 'fail') w[reason] = false
  }
})

test('M66 · recipient verifies without a project, optional trusted digest rejects wrong files', async (t) => {
  const { bytes, sha256 } = await packProject(fixture().p)
  const { w, d, find, inspect, press, until } = await panel(t, { id: 'empty' })
  assert.ok(!find('预览交付包'))
  await inspect(bytes)
  assert.match(d.body.textContent, /包内完整性核验通过/)
  const input = find('预期整包校验值')
  async function enter(value) {
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new w.Event('input', { bubbles: true }))
    await until(() => !d.querySelector('[role=alert],[role=status]'))
  }
  await enter('1'.repeat(64))
  await inspect(bytes)
  assert.match(d.body.textContent, /提供的校验值不符/)
  await enter(sha256.toUpperCase())
  await inspect(bytes)
  assert.match(d.body.textContent, /整包校验值匹配/)
  await press('前往项目排期')
  assert.equal(w.opened, 63)
})
