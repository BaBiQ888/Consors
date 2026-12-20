import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { createRuntime, selfTest } from '../backend/dist/modules/tools/runtime.js'

const m = await load('frontend/modules/tools/application/runtime.ts')
const base = (language = 'python') => ({ language, ...m.example(language), files: [m.initial] })
const inspect = (request, job = base()) => request({ action: 'preview', job })
const run = (job, ticket) => ({ action: 'run', job, confirmed: true, token: ticket.token })
const reply = { ok: true, stdout: '120\n', stderr: '', files: [{ name: 'total.txt', text: '420' }] }
const sha = 'sha256:' + 'd'.repeat(64)
function setup(options = {}) {
  const state = {
    inventory: sha + ' linux none',
    now: Date.now(),
    calls: [],
    response: JSON.stringify(reply),
    ...options,
  }
  const request = createRuntime({
    clock: () => state.now,
    env: state.env || {},
    docker: async (args, input, signal, ms) => {
      state.calls.push({ args, input, ms })
      if (args[0] === 'image') return state.inventory
      if (args[0] === 'rm') return ''
      assert.equal(args[0], 'run')
      if (state.execute) return state.execute(signal)
      return state.response
    },
  })
  return { state, request }
}
test('M44 · self-test via a symlink reports invalid images instead of silently succeeding', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'consors-entry44-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const alias = join(dir, 'runtime.mjs')
  await symlink(new URL('../backend/dist/modules/tools/runtime.js', import.meta.url), alias)
  // Reject both image names during validation, before any Docker command.
  const child = spawnSync(process.execPath, [alias, '--self-test'], {
    cwd: dir,
    env: { CONSORS_M44_PYTHON_IMAGE: '--invalid', CONSORS_M44_NODE_IMAGE: '--invalid' },
    encoding: 'utf8',
    timeout: 10000,
  })
  assert.equal(child.status, 1, child.stderr)
  assert.match(child.stdout, /python · 本地镜像/)
  assert.match(child.stdout, /javascript · 本地镜像/)
})

test('M44 · two-language self-test uses local image IDs, no host mounts or CLI payloads, no pull', async () => {
  const { state, request } = setup()
  const logs = []
  assert.equal(await selfTest(request, (line) => logs.push(line)), true)
  assert.equal(logs.length, 2)
  const runs = state.calls.filter((c) => c.args[0] === 'run')
  assert.equal(runs.length, 2)
  assert.ok(state.calls.filter((c) => c.args[0] === 'image').every((c) => c.input === ''))
  for (const [i, { args, input, ms }] of runs.entries()) {
    const payload = JSON.parse(input)
    assert.equal(payload.packages[0].name, i ? 'consors-stats' : 'consors_stats')
    assert.equal(payload.files[0].text, '[180,120,120]')
    assert.equal(ms, 18000)
    for (const control of [
      '--rm',
      '--pull=never',
      '--network=none',
      '--user=65534:65534',
      '--cap-drop=ALL',
      '--read-only',
      '--pids-limit=32',
      '--memory=192m',
      '--memory-swap=192m',
      '--cpus=0.5',
      '--security-opt=no-new-privileges=true',
      '--log-driver=none',
      sha,
      '--entrypoint=/usr/bin/timeout',
      '14s',
    ])
      assert.ok(args.includes(control), control)
    assert.ok(!args.some((x) => /^(-v|--volume|--mount|--privileged)/.test(x)))
    assert.ok(args.some((x) => x.startsWith('--tmpfs=/tmp:rw,noexec,nosuid,nodev,')))
    assert.ok(!args.join(' ').includes(payload.code))
    assert.ok(!args.join(' ').includes('180,120,120'))
    assert.match(args.at(-1), i ? /--ignore-scripts/ : /--no-index/)
  }
})

// Exercise the exact guest launchers with the fixed, harmless diagnostic only.
// This test never accepts user input, runs a package manager or dispatches a
// browser request. Production never uses a host interpreter.
test('M44 · trusted built-in guest fixtures produce real UTF-8 output under Node and available Python', async () => {
  const { state, request } = setup()
  await selfTest(request, () => {})
  const runs = state.calls.filter((c) => c.args[0] === 'run')
  for (const [i, { args, input }] of runs.entries()) {
    const py = i === 0
    if (py && spawnSync('python3', ['-I', '--version']).error?.code === 'ENOENT') continue
    const fixture = JSON.parse(input)
    assert.deepEqual(fixture.files, [{ name: 'data.json', text: '[180,120,120]' }])
    assert.deepEqual(fixture.packages, [
      { name: py ? 'consors_stats' : 'consors-stats', version: '1.0.0' },
    ])
    const dir = await mkdtemp(join(tmpdir(), 'consors-fixture44-'))
    try {
      const result = spawnSync(
        py ? 'python3' : process.execPath,
        [...(py ? ['-I', '-B', '-S', '-c'] : ['-e']), args.at(-1)],
        {
          input,
          cwd: dir,
          timeout: 10000,
          encoding: 'utf8',
          env: { HOME: dir, PATH: process.env.PATH, LANG: 'C.UTF-8' },
        },
      )
      assert.equal(result.status, 0, result.stderr)
      assert.deepEqual(JSON.parse(result.stdout), reply)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
})

test('M44 · no engine, wrong OS and image volumes fail closed before starting a job', async () => {
  for (const inventory of ['', sha + ' windows none', sha + ' linux volumes', 'garbage']) {
    const { state, request } = setup({ inventory })
    const s = await request({ action: 'status', language: 'python' })
    assert.equal(s.ready, false)
    assert.match(s.reason, /Docker/)
    await assert.rejects(inspect(request), /Docker/)
    assert.ok(state.calls.every((c) => c.args[0] === 'image'))
  }
})

test('M44 · reject arbitrary dependencies, paths, extra fields, oversized inputs and invalid encoding', async () => {
  const { state, request } = setup()
  const duplicate = { name: 'ITEM.txt', text: '甲' }
  for (const bad of [
    { language: 'bash' },
    { packages: ['npm'] },
    { code: ' ' },
    { owner: 'other' },
    { image: 'custom' },
    { code: 'a'.repeat(10001) },
    { code: '\ud800' },
    { code: '\u202e' },
    { files: [duplicate, { name: 'item.txt', text: '乙' }] },
    { files: [{ name: 'a.txt', text: '中'.repeat(22000) }] },
    ...['../a.txt', 'one/two.txt', '.env', 'stdout.txt', 'script.js', 'a.tar.gz', 'x\\y.md'].map(
      (name) => ({ files: [{ name, text: '内容' }] }),
    ),
  ])
    await assert.rejects(inspect(request, { ...base(), ...bad }))
  await assert.rejects(request({ action: 'status', language: 'python', image: 'x' }))
  assert.equal(state.calls.length, 0)
  const seed = { name: '../file.txt', text: '来自网页的材料不属于源代码' }
  assert.equal(m.firstFile(seed).name, 'source.txt')
  for (const language of ['python', 'javascript']) {
    assert.ok(!m.fromSeed(language, seed).code.includes(seed.text))
    assert.equal(m.issue(base(language)), '')
  }
  assert.equal(m.importName('材料.md', [{ name: 'input.md', text: '' }]), 'input1.md')
  assert.throws(() => m.importName('bad.zip', []))
})

test('M44 · process-local tickets bind the preview to the job and image, expire and cannot be replayed', async () => {
  const { request, state } = setup()
  const task = base()
  const ticket = await inspect(request)
  await assert.rejects(request({ ...run(task, ticket), confirmed: false }))
  await assert.rejects(request(run({ ...task, code: 'print(0)' }, ticket)), /预览/)
  await assert.rejects(request(run(task, ticket)), /预览/)
  const expired = await inspect(request)
  state.now += 120001
  await assert.rejects(request(run(task, expired)), /预览/)
  const updated = await inspect(request)
  state.inventory = 'sha256:' + 'a'.repeat(64) + ' linux none'
  await assert.rejects(request(run(task, updated)), /预览/)
  const fresh = await inspect(request)
  assert.equal((await request(run(task, fresh))).ok, true)
  await assert.rejects(request(run(task, fresh)), /预览/)
  assert.equal(state.calls.filter((c) => c.args[0] === 'run').length, 1)
})

test('M44 · approved offline packages are server-only, validated and pinned across confirmation', async () => {
  const pkg = {
    language: 'python',
    name: 'approved',
    version: '1.0.0',
    file: 'approved-1.0.0-py3-none-any.whl',
    sha256: 'd'.repeat(64),
  }
  const env = {
    CONSORS_M44_PACKAGES: JSON.stringify([pkg]),
    CONSORS_M44_PYTHON_IMAGE: 'local/python-job:2026',
  }
  const { request, state } = setup({ env })
  const status = await request({ action: 'status', language: 'python' })
  assert.equal(status.ready, true)
  assert.deepEqual(status.packages.at(-1), { name: pkg.name, version: pkg.version })
  assert.equal(status.image, env.CONSORS_M44_PYTHON_IMAGE)
  const job = { ...base(), packages: ['approved'] }
  await request(run(job, await inspect(request, job)))
  assert.deepEqual(JSON.parse(state.calls.at(-1).input).packages, [pkg])
  const old = await inspect(request, job)
  env.CONSORS_M44_PACKAGES = JSON.stringify([{ ...pkg, sha256: 'b'.repeat(64) }])
  await assert.rejects(request(run(job, old)), /预览/)
  for (const diff of [
    { file: '../wheel.whl' },
    { sha256: 'wrong' },
    { name: '@scope/module' },
    { file: 'wrong.js' },
  ]) {
    env.CONSORS_M44_PACKAGES = JSON.stringify([{ ...pkg, ...diff }])
    await assert.rejects(inspect(request, job), /清单/)
  }
  env.CONSORS_M44_PYTHON_IMAGE = '--remote='
  await assert.rejects(inspect(request), /固定标签/)
})

test('M44 · cancellation removes only the active container, rejects overlap and discards invalid output', async () => {
  const { request, state } = setup()
  const first = await inspect(request),
    second = await inspect(request)
  const ctrl = new AbortController()
  const started = Promise.withResolvers()
  state.execute = (signal) =>
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(Error('停止')), { once: true })
      started.resolve()
    })
  const running = request(run(base(), first), ctrl.signal)
  await started.promise
  await assert.rejects(request(run(base(), second)), /正在执行/)
  ctrl.abort()
  await assert.rejects(running, /停止/)
  const name = state.calls
    .find((c) => c.args[0] === 'run')
    .args.find((v) => v.startsWith('--name='))
    .slice(7)
  assert.match(name, /^consors-m44-[a-f0-9]{32}$/)
  assert.deepEqual(state.calls.at(-1).args, ['rm', '--force', name])
  state.execute = null
  for (const response of [
    { ...reply, files: [{ name: '../a.txt', text: 'x' }] },
    { ...reply, ok: false },
    { ...reply, stdout: '一'.repeat(24000) },
    { ...reply, stderr: '\0' },
    { error: 'limit' },
    { error: 'guest' },
  ]) {
    state.response = JSON.stringify(response)
    await assert.rejects(request(run(base(), await inspect(request))))
  }
  state.response = 'not json'
  await assert.rejects(request(run(base(), await inspect(request))))
  state.response = JSON.stringify({ ok: false, stdout: '', stderr: 'line 1 error', files: [] })
  const result = await request(run(base(), await inspect(request)))
  assert.equal(m.artifacts(result)[0].name, 'stderr.txt')
})

test('M44 · gateway refuses hosted, cross-origin or missing-page-token execution requests', async () => {
  const settings = config({}, true)
  const request = (extra = {}) =>
    new Request(settings.origin + '/api/runtime', {
      method: 'POST',
      headers: {
        host: new URL(settings.origin).host,
        origin: settings.origin,
        'content-type': 'application/json',
        'x-consors': settings.token,
        ...extra,
      },
      body: JSON.stringify({ action: 'preview', job: { ...base(), image: 'unauthorized' } }),
    })
  const deny = () => assert.fail('no external requests')
  const handle = createHandler(settings, '<head></head>', deny, {})
  assert.equal((await handle(request({ 'x-consors': '' }))).status, 403)
  assert.equal((await handle(request({ origin: 'https://elsewhere.invalid' }))).status, 403)
  assert.equal((await handle(request())).status, 400)
  assert.equal(
    (await createHandler({ ...settings, cloudOnly: true }, '', deny, {})(request())).status,
    404,
  )
  assert.equal((await createHandler(settings, '', deny)(request())).status, 404)
})

const bundle = (
  await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
    import {createRoot} from 'react-dom/client'
    import Panel from './frontend/modules/tools/views/RuntimePanel'
    import {trace,readTrace} from './frontend/modules/quality/application/trace'
    const root=createRoot(document.querySelector('main'))
    window.log=()=>readTrace('first')
    trace('first',{run:'prior',module:45,step:'采集',status:'done',start:1,end:2})
    window.paint=(id='first')=>root.render(<Panel c={{id,name:'演练'}} canWrite={()=>!window.stale} share={(...args)=>window.sent=args} seed={id==='first'?{name:'网页材料',text:'保密文本',parentRun:'prior'}:undefined}/>)
  `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text

async function panel(t, online = true) {
  const { state, request } = setup()
  const errors = [],
    commands = [],
    downloads = []
  const dom = new JSDOM(
    (online ? '<meta name="consors-duty" data-token="page">' : '') + '<main></main>',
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
    fetch: async (path, options) => {
      assert.equal(path, '/api/runtime')
      assert.equal(options.headers['X-Consors'], 'page')
      const msg = JSON.parse(options.body)
      commands.push(msg)
      try {
        return Response.json(await request(msg, options.signal))
      } catch (e) {
        return Response.json({ error: e.message }, { status: 400 })
      }
    },
  })
  w.URL.createObjectURL = (blob) => {
    downloads.push({ blob })
    return 'blob:result'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () {
    downloads.at(-1).name = this.download
  }
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  w.eval(bundle)
  w.paint()
  const find = (name) =>
    d.querySelector('[aria-label="' + name + '"]') ||
    Array.from(d.querySelectorAll('button')).find((button) => button.textContent.trim() === name)
  const until = async (fn) => {
    for (let i = 0; i < 150; i++) {
      if (fn()) return
      await sleep(10)
    }
    assert.fail(d.body.textContent.slice(-440))
  }
  async function click(name) {
    await until(() => find(name) && !find(name).disabled)
    find(name).click()
    await sleep(15)
  }
  await until(() => find('预览隔离运行'))
  return { w, d, state, until, commands, downloads, find, click }
}

test('M44 · panel keeps transferred material out of executable source and traces, previews once, downloads and hands off', async (t) => {
  const { w, d, commands, find, click, downloads, until } = await panel(t)
  assert.equal(find('输入文件名').value, 'source.txt')
  assert.equal(find('输入文件内容').value, '保密文本')
  await click('JavaScript')
  assert.doesNotMatch(find('自定义程序源码').value, /保密文本/)
  await click('检查本机环境')
  assert.deepEqual(commands, [{ action: 'status', language: 'javascript' }])
  await click('预览隔离运行')
  assert.equal(commands[1].job.files[0].text, '保密文本')
  await until(() => find('运行自定义程序'))
  assert.ok(find('运行自定义程序').disabled)
  assert.ok(find('输入文件内容').disabled)
  await click('仅授权当前容器一次')
  await click('返回编辑')
  assert.equal(commands.length, 2)
  await click('预览隔离运行')
  await until(() => find('运行自定义程序'))
  assert.ok(find('运行自定义程序').disabled)
  await click('仅授权当前容器一次')
  await click('运行自定义程序')
  await until(() => d.querySelector('.m44-result pre'))
  assert.equal(d.querySelector('.m44-result pre').textContent, '420')
  assert.equal(commands[3].confirmed, true)
  assert.equal(w.log().at(-1).status, 'done')
  assert.equal(w.log().at(-1).parent, 'prior')
  assert.doesNotMatch(
    JSON.stringify(w.localStorage),
    /保密文本|source\.txt|total\.txt|\.readFileSync/,
  )
  await click('下载当前结果')
  assert.equal(downloads[0].name, 'total.txt')
  assert.equal(await downloads[0].blob.text(), '420')
  await click('交给自主规划')
  assert.equal(w.sent[0], 43)
  assert.equal(w.sent[2], '420')
  assert.equal(w.sent[5], w.log().at(-1).run)
  await click('stdout.txt')
  await click('交给代码沙箱')
  assert.equal(w.sent[2], '120\n')
  w.stale = true
  await click('下载当前结果')
  assert.equal(downloads.length, 1)
  assert.match(d.body.textContent, /存档已变化/)
  w.paint('second')
  await until(() => !d.querySelector('.m44-result'))
  assert.equal(find('输入文件内容').value, '')
  assert.equal(find('自定义程序源码').value, '')
})

test('M44 · panel stops pending work, ignores late responses, hides controls offline', async (t) => {
  const { w, d, click, find, state, until } = await panel(t)
  let complete
  state.execute = () =>
    new Promise((resolve) => {
      complete = resolve
    })
  await click('预览隔离运行')
  await click('仅授权当前容器一次')
  await click('运行自定义程序')
  await until(() => complete)
  await click('停止')
  complete(JSON.stringify(reply))
  await until(() => w.log().at(-1).status === 'stopped')
  assert.equal(d.querySelector('.m44-result'), null)
  assert.ok(!find('自定义程序源码').disabled)
  assert.equal(find('运行自定义程序'), undefined)
  const offline = await panel(t, false)
  assert.ok(offline.find('预览隔离运行').disabled)
  assert.ok(offline.find('检查本机环境').disabled)
  assert.equal(offline.commands.length, 0)
  assert.match(offline.d.body.textContent, /自定义代码需要 Docker/)
})
