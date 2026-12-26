import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readdir, readFile, writeFile, symlink, link, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { unzipSync, strFromU8 } from 'fflate'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'
import { createDesktop, selfTest } from '../backend/dist/modules/tools/desktop.js'

const [{ prepareDesktopFile, importDesktopFile }, { launchInput: sample }] = await Promise.all(
  ['frontend/modules/projects/application/desktopActions.ts', 'shared/domain/projects/launch.ts'].map((s) => load(s)),
)
const preview = { action: 'preview', name: sample.name, text: sample.text, format: 'docx' }
const commit = ({ nonce }) => ({ action: 'commit', approved: true, nonce })
const open = ({ nonce }, mode = 'open') => ({ action: 'launch', approved: true, nonce, mode })
const list = { action: 'list', approved: true }
const read = (item) => ({ action: 'read', ...item, approved: true })

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'desktop-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const calls = []
  let now = Date.now()
  const factory = () =>
    createDesktop({
      directory,
      prepare: prepareDesktopFile,
      clock: () => now,
      openApp: async (action) => calls.push(action),
    })
  const service = factory()
  const envelope = (command, company = 'alpha', client = 'b'.repeat(48)) => ({
    company,
    client,
    command,
  })
  const request = (...args) => service(envelope(...args))
  const location = async () =>
    resolve(directory, (await request(list)).folder.slice('.consors/'.length))
  return {
    directory,
    calls,
    factory,
    service,
    envelope,
    request,
    location,
    advance: (ms) => (now += ms),
  }
}

test('M58 · Word, Excel and text are real editable files with no embedded macros or references', (t) => {
  const w = new JSDOM('')
  globalThis.DOMParser = w.window.DOMParser
  t.after(() => {
    delete globalThis.DOMParser
    w.window.close()
  })
  for (const format of ['docx', 'xlsx', 'txt']) {
    const prepared = prepareDesktopFile(sample, format)
    assert.equal(importDesktopFile(prepared.name, prepared.bytes).text, sample.text)
    assert.equal(prepared.goal, sample.goal)
    if (format === 'txt') continue
    const parts = unzipSync(prepared.bytes)
    assert.ok(parts['[Content_Types].xml'])
    const xml = strFromU8(
      parts[format === 'docx' ? 'word/document.xml' : 'xl/worksheets/sheet1.xml'],
    )
    assert.match(xml, /东厅可预约 24 席/)
    assert.doesNotMatch(xml, /调度|合计|外部|External/)
    assert.ok(!Object.keys(parts).some((k) => /macro|vba|external/i.test(k)))
  }
  const grid = prepareDesktopFile({ ...sample, text: 'a\tb\n=SUM(A1:A3)\t<引用>&\n3\t8' }, 'xlsx')
  const sheet = strFromU8(unzipSync(grid.bytes)['xl/worksheets/sheet1.xml'])
  assert.doesNotMatch(sheet, /<f>/)
  assert.match(sheet, /&lt;引用&gt;&amp;/)
  assert.equal(grid.rows[2][1], "'=SUM(A1:A3)")
  const csv = importDesktopFile('表格.csv', new TextEncoder().encode('姓名,人数\r\n甲,30'))
  assert.equal(csv.text, '姓名\t人数\n甲\t30')
})
test('M58 · Excel 文本交付保留小数位、负零及形似转义符的原文', (t) => {
  const dom = new JSDOM('')
  globalThis.DOMParser = dom.window.DOMParser
  t.after(() => {
    delete globalThis.DOMParser
    dom.window.close()
  })
  const text = '0012\t1.00\t_x0041_\n0033\t-0\t_x000D_\n0044\t2.30\t_x005F_x0041_'
  const grid = prepareDesktopFile({ name: '原文', text }, 'xlsx')
  const xml = strFromU8(unzipSync(grid.bytes)['xl/worksheets/sheet1.xml'])
  assert.match(xml, /_x005F_x0041_/)
  assert.match(xml, /_x005F_x000D_/)
  assert.doesNotMatch(xml, /<v>(?:1\.00|-0|2\.30)<\/v>/)
  assert.equal(importDesktopFile(grid.name, grid.bytes).text, text)
})

test('M58 · validation rejects paths, executable formats, invalid characters and oversize inputs', () => {
  for (const name of [
    '',
    '..',
    '../evil',
    '绝对/路径',
    'a\\b',
    'a:b',
    'x\nfile',
    'x／y',
    '.hidden',
    'a\u202etxt',
    ' .txt',
    'x'.repeat(81),
  ]) {
    assert.throws(() => prepareDesktopFile({ ...sample, name }))
  }
  for (const text of ['', 'a'.repeat(30001), 'x\0', '\ud800']) {
    assert.throws(() => prepareDesktopFile({ ...sample, text }))
  }
  for (const format of ['command', 'docm', 'xlsm', '__proto__', 'constructor'])
    assert.throws(() => prepareDesktopFile(sample, format))
  assert.throws(() => prepareDesktopFile({ ...sample, text: 'x\n'.repeat(199) }, 'xlsx'), /199/)
  assert.throws(() => prepareDesktopFile({ ...sample, text: 'x\t'.repeat(25) }, 'xlsx'), /25/)
  assert.throws(() => prepareDesktopFile({ ...sample, text: 'x'.repeat(4001) }, 'xlsx'), /4,000/)
  assert.throws(() => importDesktopFile('x.txt', new Uint8Array(1000001)), /1 MB/)
})

test('M58 · preview writes nothing, authorizations are scoped, one-use, revocable and time limited', async (t) => {
  const { request, service, envelope, calls, directory, advance } = await setup(t)
  const plan = await request(preview)
  assert.deepEqual(await readdir(directory), [])
  await assert.rejects(request({ ...commit(plan), approved: false }))
  await assert.rejects(request({ ...commit(plan), text: 'change' }))
  await assert.rejects(request(commit(plan), 'other'))
  await assert.rejects(request(commit(plan), 'alpha', 'a'.repeat(48)))
  await assert.rejects(request(open(plan)))
  await request({ action: 'revoke', nonce: plan.nonce })
  await assert.rejects(request(commit(plan)), /授权/)
  const later = await request(preview)
  advance(120000)
  await assert.rejects(request(commit(later)), /过期/)
  const fresh = await request(preview)
  await assert.rejects(service(envelope(commit(fresh)), AbortSignal.abort()))
  assert.deepEqual(await readdir(directory), [])
  const receipt = await request(commit(fresh))
  await assert.rejects(request(commit(fresh)))
  await assert.rejects(request({ ...open(receipt), bundle: 'com.other' }))
  await assert.rejects(request(open(receipt, 'shell')))
  await assert.rejects(request({ ...open(receipt), approved: false }))
  assert.equal(calls.length, 0)
  await request(open(receipt))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].bundle, 'com.microsoft.Word')
  await assert.rejects(request(open(receipt)))
  assert.equal(calls.length, 1)
})
test('M58 · concurrent saves cannot overwrite, disk reopens and cross-scope reads fail', async (t) => {
  const { request, envelope, factory, location } = await setup(t)
  const [a, b] = await Promise.all([request(preview), request({ ...preview, text: '第二份' })])
  const receipt = await request(commit(a))
  await assert.rejects(request(commit(b)), /同名/)
  const files = await readdir(await location())
  assert.deepEqual(files, [receipt.name])
  const restarted = factory()
  const [item] = (await restarted(envelope(list))).files
  assert.equal(item.name, receipt.name)
  assert.equal((await request(list, 'other')).files.length, 0)
  await assert.rejects(request(read(item), 'other'))
  await assert.rejects(request(read(item), 'alpha', 'a'.repeat(48)))
  await assert.rejects(request({ ...read(item), approved: false }))
  await assert.rejects(request(read({ ...item, name: '../x.txt' })))
  const copy = await restarted(envelope(read(item)))
  const bytes = Buffer.from(copy.base64, 'base64')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), a.digest)
  assert.deepEqual(bytes, await readFile(join(await location(), item.name)))
  await assert.rejects(restarted(envelope(open(receipt))))
})
test('M58 · reject symlinks, hardlinks, changed content and replaced directories before opening', async (t) => {
  const { request, directory, location, calls } = await setup(t)
  const receipt = await request(commit(await request(preview)))
  const [item] = (await request(list)).files
  const dir = await location()
  const path = join(dir, receipt.name)
  await writeFile(path, 'changed')
  await assert.rejects(request(open(receipt)), /变化/)
  await assert.rejects(request(read(item)), /变化/)
  const target = join(directory, 'other.txt')
  await writeFile(target, 'private')
  await symlink(target, join(dir, 'link.txt'))
  await link(target, join(dir, 'hard.txt'))
  assert.deepEqual(
    (await request(list)).files.map((f) => f.name),
    [receipt.name],
  )
  for (const name of ['link.txt', 'hard.txt']) {
    await assert.rejects(request(read({ ...item, name })), /读取/)
    await assert.rejects(request({ ...preview, name, format: 'txt' }), /同名/)
  }
  const plan = await request({ ...preview, name: 'new.txt' })
  await rm(dir, { recursive: true })
  const replacement = join(directory, 'replacement')
  await mkdir(replacement)
  await symlink(replacement, dir)
  await assert.rejects(request(list), /链接/)
  await assert.rejects(request(commit(plan)), /链接/)
  assert.deepEqual(await readdir(replacement), [])
  assert.equal(await readFile(target, 'utf8'), 'private')
  assert.equal(calls.length, 0)
})
test('M58 · portable check runs the three production encoders with an injected app opener', async () => {
  assert.deepEqual(await selfTest(sample, prepareDesktopFile), sample)
})

const render = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: [
      "import {createRoot} from 'react-dom/client'",
      "import Panel from './frontend/modules/projects/views/DesktopActionsPanel'",
      "import {trace,readTrace} from './frontend/modules/quality/application/trace'",
      "const root=createRoot(document.querySelector('main'))",
      'Object.assign(window,{trace,readTrace,end:()=>root.unmount()})',
      "window.render=(seed)=>root.render(<Panel c={{id:'alpha'}} seed={seed} share={(...a)=>window.shared=a} canWrite={()=>!window.stale}/>)",
    ].join('\n'),
  },
  format: 'iife',
  jsx: 'automatic',
  bundle: true,
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})
async function page(t, service, seed) {
  const errors = [],
    downloads = [],
    requests = []
  const dom = new JSDOM(
    (service ? '<meta name="consors-duty" data-token="page">' : '') + '<main></main>',
    {
      url: 'https://offline.invalid',
      runScripts: 'outside-only',
      virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
    },
  )
  const w = dom.window,
    d = w.document
  Object.assign(w, {
    TextEncoder,
    TextDecoder,
    Blob,
    structuredClone,
    async fetch(path, opts) {
      if (!service || path !== '/api/desktop' || opts.headers['X-Consors'] !== 'page')
        errors.push('unexpected network')
      const data = JSON.parse(opts.body)
      requests.push(data.command)
      try {
        return Response.json(await service(data))
      } catch (e) {
        return Response.json({ error: e.message }, { status: 400 })
      }
    },
  })
  w.URL.createObjectURL = (b) => {
    downloads.push(b)
    return 'blob:local'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = () => {}
  w.eval(render.outputFiles[0].text)
  t.after(() => {
    w.end()
    w.close()
    assert.deepEqual(errors, [])
  })
  const get = (s) => d.querySelector(s)
  const btn = (label) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === label) ||
    get('[aria-label="' + label + '"]')
  const until = async (read) => {
    for (let i = 0; i < 180; i++) {
      const result = read()
      if (result) return result
      await wait(10)
    }
    assert.fail(d.body.textContent.slice(-310))
  }
  async function press(...labels) {
    for (const label of labels) {
      const item = await until(() => {
        const el = btn(label)
        return el && !el.disabled && el
      })
      item.click()
      await wait(10)
    }
  }
  w.render(seed)
  await until(() => btn('交付正文'))
  return { w, d, requests, downloads, get, btn, until, press }
}
test('M58 · offline UI reads Office, downloads, and sends the text to M60 with a trace', async (t) => {
  const { w, btn, get, downloads, press, until } = await page(t, undefined, {
    ...sample,
    parentRun: 'upstream',
  })
  w.trace('alpha', { run: 'upstream', step: '转交', status: 'done', start: 1, end: 2, module: 57 })
  await press('预览交付', '下载文件', '转交分布式调度')
  assert.equal(btn('预览写入'), null)
  assert.equal(downloads.length, 1)
  assert.ok(downloads[0].size > 500)
  assert.equal(w.shared[0], 60)
  assert.equal(w.shared[1], '春日市集交接单.docx')
  assert.equal(w.shared[2], sample.text)
  assert.equal(w.shared[3], sample.goal)
  const records = w.readTrace('alpha').filter((x) => x.module === 58)
  assert.ok(
    records.length >= 3 && records.every((r) => r.parent === 'upstream' && r.run === w.shared[5]),
  )
  assert.doesNotMatch(JSON.stringify(records), /春日市集|预约|docx/)
  const selected = btn('选择交付来源')
  Object.defineProperty(selected, 'files', {
    value: [
      { name: '测试.docx', size: downloads[0].size, arrayBuffer: () => downloads[0].arrayBuffer() },
    ],
  })
  selected.dispatchEvent(new w.Event('change', { bubbles: true }))
  await until(() => get('[role=status]')?.textContent.includes('已读入副本'))
  assert.equal(btn('交付正文').value, sample.text)
  assert.equal(get('.m58-page'), null)
})
test('M58 · service UI cancels changed previews, checks application consent, then reopens a saved file', async (t) => {
  const { service, calls } = await setup(t)
  const { w, btn, requests, press, until, get } = await page(t, service, sample)
  await press('预览交付', '预览写入')
  assert.ok(btn('确认写入').disabled)
  await press('授权本次写入')
  const input = btn('交付正文')
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value').set.call(
    input,
    '新的正文。',
  )
  input.dispatchEvent(new w.Event('input', { bubbles: true }))
  await until(() => requests.some((c) => c.action === 'revoke'))
  assert.ok(!btn('确认写入'))
  await press('预览交付', '预览写入', '授权本次写入', '确认写入')
  await until(() => get('[role=status]')?.textContent.includes('写入成功'))
  assert.equal(calls.length, 0)
  if (process.platform === 'darwin') {
    assert.ok(btn('在访达中显示').disabled)
    await press('授权本次打开', '在访达中显示')
    await until(() => calls.length)
    assert.equal(calls[0].mode, 'reveal')
  }
  await press('读取交付目录', '读入副本')
  await until(() => get('[role=status]')?.textContent.includes('已读入副本'))
  assert.equal(input.value, '新的正文。')
  assert.equal(requests.filter((s) => s.action === 'commit').length, 1)
  assert.ok(requests.every((s) => !('goal' in s) && !('bytes' in s)))
})

test('M58 · gateway disallows cloud, foreign origin, stale token and oversized requests', async () => {
  const { config, createHandler } = await import('../backend/dist/http/gateway.js')
  const { cloudSettings } = await import('../backend/dist/bootstrap/station-settings.js')
  for (const settings of [config({}, true), cloudSettings({})]) {
    const handle = createHandler(
      settings,
      '<html></html>',
      () => assert.fail('external call'),
      settings.cloudOnly ? undefined : {},
    )
    for (const [variant, expected] of [
      ['origin', 403],
      ['token', 403],
      ['large', 413],
      ['host', 403],
    ]) {
      const headers = {
        host: variant === 'host' ? 'elsewhere.invalid' : new URL(settings.origin).host,
        origin: variant === 'origin' ? 'https://invalid.example' : settings.origin,
        'X-Consors': variant === 'token' ? 'expired' : settings.token,
        'Content-Type': 'application/json',
      }
      const response = await handle(
        new Request(settings.origin + '/api/desktop', {
          method: 'POST',
          headers,
          body: variant === 'large' ? 'a'.repeat(2 * 1024 * 1024 + 1) : '{}',
        }),
      )
      assert.equal(response.status, variant === 'host' ? 403 : settings.cloudOnly ? 404 : expected)
    }
  }
})
test('M58 · oversized transfers remain available as local downloads', async (t) => {
  const { btn, press, get, downloads } = await page(t, undefined, {
    ...sample,
    text: '东'.repeat(12001),
  })
  await press('预览交付')
  assert.ok(btn('转交分布式调度').disabled)
  assert.match(get('[role="alert"]').textContent, /12,000/)
  await press('下载文件')
  assert.equal(downloads.length, 1)
})
