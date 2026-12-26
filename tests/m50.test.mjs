import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readdir, symlink, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'
import { createWorkspace, selfTest } from '../backend/dist/modules/tools/workspace.js'
import { createRuntime } from '../backend/dist/modules/tools/runtime.js'

const m = await load('frontend/modules/platform/application/persistentWorkspace.ts')
const s = await load('shared/domain/platform/persistentWorkspace-store.ts')
const csv = '场次,展区,余位\n10:00,主展厅,24\n14:30,创意工坊,8'
const source = { name: 'input.csv', text: csv }
const env = (command, company = 'current', client = 'a'.repeat(48)) => ({
  client,
  company,
  command,
})
const open = { id: 'main', action: 'open' }
const sum = { action: 'summarize', id: 'main', version: 0, run: 'compute', index: 2, file: source }
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'consors-50-'))
  t.after(() => rm(directory, { force: true, recursive: true }))
  return { directory, send: createWorkspace({ directory }) }
}

test('M50 local service reopens its SQLite directory and preserves the complete source and report', async (t) => {
  assert.equal(await selfTest(), true)
  const { directory, send } = await fixture(t)
  const saved = await send(env(sum))
  assert.equal(saved.head, 1)
  assert.equal(saved.page.files[0].name, 'report.md')
  assert.equal(saved.page.files[0].text, s.summarize(csv))
  assert.match(saved.page.files[0].text, /余位合计 32。/)
  assert.deepEqual(await createWorkspace({ directory })(env(open)), saved)
  assert.deepEqual(await readdir(directory), ['workspace.sqlite'])
  assert.equal((await stat(join(directory, 'workspace.sqlite'))).mode & 0o077, 0)
  assert.equal((await send(env(open, 'different'))).head, 0)
  assert.deepEqual((await send(env(open, 'current', 'b'.repeat(48)))).page.files, [])
  const empty = await send(env({ action: 'create', id: 'second', name: '第二单' }))
  assert.equal(empty.page.files.length, 0)
  assert.equal(empty.spaces.length, 2)
  assert.ok((await send(env({ ...sum, id: 'second' }))).page.files.length === 2)
  const erased = await send(
    env({ action: 'erase', id: 'second', confirmed: true, version: 1, run: 'clear' }),
  )
  assert.deepEqual(erased, saved)
  await assert.rejects(send(env({ ...open, id: 'second' })))
})

test('M50 service rejects stale writers, bad DTOs, symlinks, invalid paths and interrupted saves without mutations', async (t) => {
  const { directory, send } = await fixture(t)
  await symlink(join(directory, 'unintended'), join(directory, 'workspace.sqlite'))
  await assert.rejects(send(env(sum)), /存储/)
  await rm(join(directory, 'workspace.sqlite'))
  const saved = await send(env(sum))
  const change = {
    action: 'save',
    version: 1,
    id: 'main',
    run: 'edit',
    kind: 'input',
    file: { name: 'notes.txt', text: '修改' },
  }
  for (const bad of [
    env(change, '../a'),
    env(change, [], []),
    env({ ...change, client: 'other' }),
    env({ ...change, action: 'run' }),
    env({ ...change, id: '../bad' }),
    env({ ...change, kind: 'program' }),
    env({ ...change, file: { name: 'empty.txt', text: '\0' } }),
    env({ ...change, file: { name: 'Input.csv', text: 'update' } }),
    env({ ...change, file: { name: 'large.txt', text: '测'.repeat(24000) } }),
    env({ ...change, file: { name: '../a.csv', text: '记录' } }),
    env({ ...change, file: { name: 'bad.csv', text: '记录', source: 'other' } }),
    env({ ...sum, version: 1, index: 5 }),
    env({ ...sum, version: 1, file: { ...source, text: '列\n=2+3' } }),
    env({ ...change, version: 0 }),
    env({ action: 'erase', version: 1, id: 'main', run: 'bad', confirmed: false }),
    env({ action: 'restore', id: 'main', run: 'bad', at: 2, version: 1 }),
  ]) {
    await assert.rejects(send(bad))
  }
  await assert.rejects(send(env(change), AbortSignal.abort()))
  assert.deepEqual(await send(env(open)), saved)
  const writes = await Promise.allSettled([
    send(env(change)),
    createWorkspace({ directory })(env(change)),
  ])
  assert.equal(writes.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal((await send(env(open))).head, 2)
})

test('M50 historical preview stays read-only, restoration clones a snapshot and old versions expire', async (t) => {
  const { send } = await fixture(t)
  const req = (cmd) => send(env(cmd))
  const v1 = await req(sum)
  await req({ ...sum, file: { ...source, text: csv + '0' }, version: 1 })
  const read = await req({ ...open, at: 1 })
  assert.deepEqual(read.page, v1.page)
  assert.equal(read.head, 2)
  assert.match((await req(open)).page.files[0].text, /合计 104/)
  const restored = await req({ action: 'restore', id: 'main', run: 'recover', version: 2, at: 1 })
  assert.equal(restored.head, 3)
  assert.deepEqual(restored.page.files, v1.page.files)
  for (let version = 3; version < 10; version++) await req({ ...sum, version })
  assert.deepEqual(
    (await req(open)).versions.map((x) => x.version),
    [10, 9, 8, 7, 6, 5],
  )
  await assert.rejects(req({ ...open, at: 4 }))
  const clear = await req({
    action: 'erase',
    id: 'main',
    version: 10,
    run: 'clear',
    confirmed: true,
  })
  assert.equal(clear.head, 11)
  assert.equal(clear.page.files.length, 0)
  assert.equal(clear.versions.length, 1)
})

test('M50 offline data reloads across tasks, denies invalid state and preserves data under quota failures', () => {
  const records = new Map()
  const storage = { getItem: (k) => records.get(k) ?? null, setItem: (k, v) => records.set(k, v) }
  const send = (cmd) => m.localRequest(storage, 'company', cmd)
  const fresh = send(sum)
  assert.deepEqual(send(open), fresh)
  assert.deepEqual(m.localRequest(storage, 'other', open).page.files, [])
  const old = storage.setItem
  storage.setItem = () => {
    throw Error('quota exceeded')
  }
  assert.throws(() => send({ ...sum, version: 1 }), /本地空间/)
  assert.deepEqual(send(open), fresh)
  storage.setItem = old
  const key = m.storageKey('company')
  const raw = JSON.parse(storage.getItem(key))
  raw.books[0].pages[0].files[0].name = '../../x'
  storage.setItem(key, JSON.stringify(raw))
  assert.throws(() => send(open), /原数据/)
  assert.equal(storage.getItem(key), JSON.stringify(raw))
})

test('M50 Docker · 重开后只传所选文件，产物入库且拒绝旧版本', {
  skip: process.env.CONSORS_TEST_DOCKER !== '1' && '需要显式允许本机 Docker',
  timeout: 30000,
}, async (t) => {
  const { send, directory } = await fixture(t)
  await send(env(sum))
  const script = m.starter('python', ['report.md'])
  script.code = [
    'from pathlib import Path',
    'from consors_stats import summary',
    'import json',
    'sizes = [f.stat().st_size for f in Path("input").iterdir()]',
    'Path("output/manifest.json").write_text(json.dumps(summary(sizes)))',
  ].join('\n')
  const program = { action: 'program', id: 'main', version: 1, run: 'preset', script }
  await send(env(program))
  const reopen = () => createWorkspace({ directory })(env(open))
  const { page, head } = await reopen()
  assert.deepEqual(page.program, script)
  const run = createRuntime({ env: {} })
  const job = s.task(page, page.program)
  const plan = await run({ action: 'preview', job })
  s.matchVersions(page.program, plan.packages)
  const command = { action: 'run', job, token: plan.token, confirmed: true }
  const { ok, files } = await run(command)
  assert.equal(ok, true)
  assert.deepEqual(files.map((file) => file.name), ['manifest.json'])
  const { count, total } = JSON.parse(files[0].text)
  assert.equal(count, 1)
  assert.equal(total, Buffer.byteLength(s.summarize(csv)))
  await assert.rejects(run(command), /失效/)
  const save = env({ ...program, action: 'capture', version: head, files })
  const saved = await send(save)
  await assert.rejects(send(save), /版本|更新/)
  assert.deepEqual(await reopen(), saved)
  assert.ok(saved.page.files.some((file) => file.name === files[0].name && file.text === files[0].text))
})

test('M50 saved runtime pins package versions, stages selected files only and imports successful outputs atomically', async (t) => {
  const { send } = await fixture(t)
  const req = (cmd) => send(env(cmd))
  const v1 = await req(sum)
  const script = m.starter('python', ['input.csv'])
  assert.equal(script.code, '')
  script.code = 'print("检查输入")'
  const program = { action: 'program', id: 'main', version: 1, run: 'preset', script }
  const v2 = await req(program)
  assert.deepEqual((await req(open)).page.program, script)
  assert.deepEqual(s.task(v1.page, script).files, [source])
  assert.throws(() => s.task(v2.page, { ...script, inputs: ['missing.txt'] }), /输入/)
  assert.throws(() => s.matchVersions(script, [{ name: 'consors_stats', version: '2.0' }]), /重新/)
  s.matchVersions(script, [{ name: 'consors_stats', version: '1.0.0' }])
  await assert.rejects(
    req({
      ...program,
      version: 2,
      script: { ...script, packages: [{ name: '../bad', version: '1.0' }] },
    }),
  )
  const out = { name: 'manifest.json', text: '{"count":1}' }
  const capture = { ...program, action: 'capture', version: 2, files: [out] }
  await assert.rejects(req({ ...capture, files: [out, { name: 'bad.sh', text: 'code' }] }))
  assert.equal((await req(open)).head, 2)
  const v3 = await req(capture)
  const second = m.starter('javascript', [out.name])
  second.code = 'console.log("检查输出")'
  const nextTask = s.task(v3.page, second)
  assert.deepEqual(nextTask.files, [out])
  assert.deepEqual(nextTask.packages, ['consors-stats'])
  assert.equal(nextTask.code.includes(out.text), false)
  const removed = await req({
    action: 'remove',
    name: source.name,
    version: 3,
    id: 'main',
    run: 'remove',
  })
  assert.deepEqual(removed.page.program.inputs, [])
  assert.deepEqual((await req({ ...open, at: 3 })).page.program.inputs, [source.name])
})

const app = (
  await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
 import {createRoot} from 'react-dom/client'
 import M50 from './frontend/modules/platform/views/PersistentWorkspacePanel'
 import {trace,readTrace} from './frontend/modules/quality/application/trace'
 const root=createRoot(document.querySelector('main'))
 trace('current',{run:'prior',module:49,step:'采集',status:'done',start:1,end:2})
 window.events=()=>readTrace('current')
 window.paint=(id='current',seeded=true)=>root.render(<M50 c={{id,name:'演练'}} canWrite={()=>!window.stale} share={(...args)=>window.sent=args} seed={seeded?{name:'开放日场次.csv',text:${JSON.stringify(csv)},parentRun:'prior'}:undefined}/>)
 `,
    },
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text

async function panel(t, online) {
  const { send } = await fixture(t)
  const requests = [],
    errors = [],
    jobs = []
  const run = createRuntime({
    env: {},
    docker: async (args, input) => {
      if (args[0] === 'image') return 'sha256:' + 'd'.repeat(64) + ' linux none'
      assert.equal(args[0], 'run')
      jobs.push(JSON.parse(input))
      return JSON.stringify({
        ok: true,
        stdout: '测试统计',
        stderr: '',
        files: [{ name: 'manifest.json', text: '{"count":1}' }],
      })
    },
  })
  const dom = new JSDOM(
    (online ? '<meta name="consors-duty" data-token="demo">' : '') + '<main></main>',
    {
      url: 'https://local.invalid/',
      runScripts: 'outside-only',
      pretendToBeVisual: true,
      virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
    },
  )
  const w = dom.window,
    d = w.document
  Object.assign(w, {
    TextEncoder,
    TextDecoder,
    AbortController,
    Blob,
    fetch: async (path, opts) => {
      const command = JSON.parse(opts.body)
      requests.push(command)
      assert.equal(opts.headers['X-Consors'], 'demo')
      try {
        if (path === '/api/workspace') return Response.json(await send(command, opts.signal))
        assert.equal(path, '/api/runtime')
        return Response.json(await run(command, opts.signal))
      } catch (e) {
        return Response.json({ error: e.message }, { status: 400 })
      }
    },
  })
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  w.eval(app)
  w.paint()
  const find = (name) =>
    d.querySelector('[aria-label="' + name + '"]') ??
    [...d.querySelectorAll('button')].find((x) => x.textContent.trim() === name)
  async function until(fn) {
    for (let i = 0; i < 200; i++) {
      if (fn()) return
      await sleep(10)
    }
    assert.fail(d.body.textContent.slice(-700))
  }
  async function click(name) {
    await until(() => find(name) && !find(name).matches(':disabled'))
    find(name).click()
    await sleep(12)
  }
  async function fill(name, value) {
    const el = find(name)
    assert.ok(el, name)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await sleep(15)
  }
  await until(() => find('保存并汇总'))
  return { w, d, requests, jobs, find, until, click, send, fill }
}

test('M50 offline panel passes the explicit report and notes only, keeps trace links and isolates company reloads', async (t) => {
  const { w, d, requests, find, until, click, fill } = await panel(t, false)
  assert.equal(find('工作文件名').value, 'input.csv')
  assert.equal(find('预览工作区运行'), undefined)
  await click('保存并汇总')
  await until(() => find('补充交接说明'))
  assert.equal(find('工作文件名').value, 'report.md')
  assert.equal(find('工作文件内容').value, s.summarize(csv))
  assert.equal(w.events().at(-1).parent, 'prior')
  assert.doesNotMatch(JSON.stringify(w.events()), /主展厅|input.csv|report.md/)
  await click('转交团队通信')
  assert.equal(w.sent[3], '核对关键数字，整理简报。')
  assert.equal(w.sent[2], s.summarize(csv))
  assert.equal(find('补入示例说明'), undefined)
  await fill('补充交接说明', '小林负责跟进尚未确认的事项，核对风险。')
  await click('转交团队通信')
  assert.equal(w.sent[0], 51)
  assert.equal(w.sent[6], w.sent[2])
  assert.equal(w.sent[2], s.summarize(csv) + '\n小林负责跟进尚未确认的事项，核对风险。')
  assert.equal(w.sent[3], '核对关键数字、行动分工、风险，整理简报。')
  assert.equal(w.sent[5], w.events().at(-1).run)
  w.paint('other', false)
  await until(() => !find('补充交接说明'))
  assert.equal(find('工作文件内容').value, '')
  assert.equal(find('载入开放日表格'), undefined)
  assert.doesNotMatch(d.body.textContent, /report.md资料/)
  w.paint('current', false)
  await until(() => find('补充交接说明'))
  assert.equal(find('补充交接说明').value, '')
  assert.equal(requests.length, 0)
})

test('M50 service panel uses a fresh runtime ticket, allows explicit persistence and refuses stale versions', async (t) => {
  const { w, d, requests, jobs, find, until, click, send, fill } = await panel(t, true)
  await click('保存并汇总')
  await until(() => find('补充交接说明'))
  assert.equal(find('工作区程序').value, '')
  assert.equal(find('预览工作区运行').disabled, true)
  await fill('工作区程序', 'print("检查输入")')
  await click('检查工作区环境')
  await until(() => d.body.textContent.includes('已就绪'))
  await click('预览工作区运行')
  await until(() => find('确认本次工作区运行'))
  assert.ok(find('运行工作区程序').disabled)
  assert.equal(jobs.length, 0)
  await click('确认本次工作区运行')
  await click('运行工作区程序')
  await until(() => find('保存产物与配置'))
  assert.equal(jobs.length, 1)
  assert.deepEqual(jobs[0].files, [{ name: 'report.md', text: s.summarize(csv) }])
  assert.deepEqual(jobs[0].packages, [{ name: 'consors_stats', version: '1.0.0' }])
  assert.equal(find('确认本次工作区运行'), undefined)
  await click('保存产物与配置')
  await until(() => find('工作文件名').value === 'manifest.json')
  assert.equal(find('工作文件内容').value, '{"count":1}')
  const { client } = requests[0]
  const current = await send(env(open, 'current', client))
  assert.equal(current.head, 2)
  assert.deepEqual(current.page.program.inputs, ['report.md'])
  assert.doesNotMatch(JSON.stringify(w.localStorage), /主展厅|manifest.json/)
  await click('预览工作区运行')
  await until(() => find('确认本次工作区运行'))
  await send(env({ ...sum, version: 2 }, 'current', client))
  await click('确认本次工作区运行')
  await click('运行工作区程序')
  await until(() => d.body.textContent.includes('工作区已更新'))
  assert.equal(jobs.length, 1)
})
