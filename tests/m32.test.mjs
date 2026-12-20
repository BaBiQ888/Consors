import assert from 'node:assert/strict'
import { fillField } from './manual-input.mjs'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import { build } from 'esbuild'
import { startAdapters } from '../backend/dist/modules/tools/local-adapters.js'
import { handleTools } from '../backend/dist/modules/tools/registry.js'
import { config, createHandler, httpListener } from '../backend/dist/http/gateway.js'

async function open(t, env = {}) {
  const base = await mkdtemp(join(tmpdir(), 'consors-m32-'))
  const directory = join(base, 'deliveries')
  const adapter = await startAdapters({ env, directory, port: 0 })
  t.after(async () => {
    adapter.close()
    await rm(base, { recursive: true, force: true })
  })
  const call = (d) => handleTools(d, undefined, fetch, env)
  const { connectors } = await call({ action: 'catalog' })
  const ref = (kind) => {
    const { id, key } = connectors.find((c) => c.adapter === kind)
    return { id, key }
  }
  async function prepare(kind, input, fields = {}) {
    const payload = {
      ...ref(kind),
      company: 'company1',
      owner: 'editor1',
      tool: kind === 'checklist' ? 'review_checklist' : '',
      input,
      ...fields,
    }
    const { nonce } = await call({ ...payload, action: 'prepare' })
    return { ...payload, action: 'run', nonce }
  }
  return { ...adapter, call, connectors, directory, base, ref, prepare }
}

async function listen(t, handler) {
  const server = createServer(handler)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return server.address().port
}

test('M32 · adapters are opt-in, keep operator configuration, and reject browser access', async (t) => {
  const env = {
    CONSORS_CONNECTORS: JSON.stringify([
      { id: 'custom', type: 'app', label: '现有预览', url: 'http://127.0.0.1:8181/preview' },
    ]),
  }
  const existing = await handleTools({ action: 'catalog' }, undefined, fetch, env)
  const { call, connectors, origin, base, ref, close } = await open(t, env)
  assert.equal(connectors.length, 4)
  assert.deepEqual(connectors[3], existing.connectors[0])
  assert.doesNotMatch(JSON.stringify(connectors), /Bearer|authorization|headers|token|directory/)
  const unauthorized = await fetch(origin + '/archive', {
    method: 'POST',
    body: '{}',
    headers: { origin, 'content-type': 'application/json' },
  })
  assert.equal(unauthorized.status, 403)
  await assert.rejects(call({ action: 'probe', ...ref('calendar') }))
  await assert.rejects(
    call({ action: 'probe', ...ref('calendar'), confirm: true, input: { body: 'unapproved' } }),
  )
  assert.deepEqual(await call({ action: 'probe', ...ref('calendar'), confirm: true }), {
    status: 204,
  })
  assert.deepEqual(await readdir(base), [])
  close()
  assert.deepEqual(await call({ action: 'catalog' }), existing)
  await assert.rejects(
    startAdapters({ env: { CONSORS_CONNECTORS: '[{"id":"consors-archive"}]' }, port: 0 }),
    /重复/,
  )
  for (const value of ['1023', '4399', '65536', 'not-a-port']) {
    await assert.rejects(
      startAdapters({ env: { CONSORS_TOOLS_PORT: value } }),
      /CONSORS_TOOLS_PORT/,
    )
  }
  await assert.rejects(
    startAdapters({ env: { CONSORS_PORT: '5555', CONSORS_TOOLS_PORT: '5555' } }),
    /不同于工作台/,
  )
})

test('M32 · real MCP directory and call, pinned schema, record-level review, no files or extra tools', async (t) => {
  const { call, prepare, base, ref } = await open(t)
  const { tools } = await call({ action: 'list', ...ref('checklist'), confirm: true })
  assert.deepEqual(
    tools.map((v) => v.name),
    ['review_checklist'],
  )
  const schema = JSON.stringify(tools[0].inputSchema, null, 2)
  const input = { text: '- [x] 已确认。\n- [ ] 林夏负责周四交稿\n- [ ] 核对引语' }
  await assert.rejects(prepare('checklist', { ...input, url: 'x' }), /text/)
  await assert.rejects(prepare('checklist', input, { tool: 'other' }))
  await assert.rejects(call(await prepare('checklist', input, { schema: '{}' })), /格式已变更/)
  const ticket = await prepare('checklist', input, { schema })
  await assert.rejects(call({ ...ticket, schema: '{}' }), /确认/)
  const result = await call(ticket)
  assert.match(result.text, /未完成 2 项，已完成 1 项，需核对 1 项/)
  assert.match(result.text, /第 3 行 · 待核对负责人和期限/)
  await assert.rejects(call(ticket), /确认/)
  assert.deepEqual(await readdir(base), [])
})

test('M32 · real archive, simultaneous calls, replay, company separation and durable duplicate protection', async (t) => {
  const { call, prepare, directory, base, close } = await open(t)
  const input = { title: '核对方案', body: '林夏周四提交首稿。' }
  await assert.rejects(prepare('archive', { ...input, path: 'other.md' }), /字段/)
  const order = await prepare('archive', input)
  await assert.rejects(call({ ...order, owner: 'other' }), /确认/)
  await assert.rejects(call({ ...order, input: { ...input, body: '变更' } }), /确认/)
  assert.deepEqual(await readdir(base), [])
  const second = await prepare('archive', input)
  const deliveries = await Promise.all([call(order), call(second)])
  assert.deepEqual(deliveries.map((r) => r.file.duplicate).sort(), [false, true])
  assert.deepEqual(
    deliveries.map((r) => r.file.name),
    [deliveries[0].file.name, deliveries[0].file.name],
  )
  await assert.rejects(call(order), /确认/)
  const { file, text } = deliveries[0]
  const path = join(directory, file.group, file.name)
  assert.equal(await readFile(path, 'utf8'), '# 核对方案\n\n林夏周四提交首稿。\n')
  assert.equal(file.sha256, createHash('sha256').update(text).digest('hex'))
  assert.deepEqual(await readdir(join(directory, file.group)), [file.name])
  const other = await call(await prepare('archive', input, { company: 'company2' }))
  assert.notEqual(other.file.group, file.group)
  close()
  const env = {}
  const restarted = await startAdapters({ directory, env, port: 0 })
  t.after(() => restarted.close())
  const retry = (data) => handleTools(data, undefined, fetch, env)
  const { id, key } = (await retry({ action: 'catalog' })).connectors.find(
    (c) => c.adapter === 'archive',
  )
  const again = async () => {
    const body = { ...order, key, id }
    const { nonce } = await retry({ ...body, action: 'prepare' })
    return retry({ ...body, nonce })
  }
  assert.equal((await again()).file.duplicate, true)
  await writeFile(path, '手工修改保留')
  await assert.rejects(again(), /失败/)
  assert.equal(await readFile(path, 'utf8'), '手工修改保留')
})

test('M32 · calendar adapter produces one UTF-8 all-day event, no additional fields or attendees', async (t) => {
  const { call, prepare, directory } = await open(t)
  const input = {
    title: '填报,核对;进度',
    body: '核对项目材料。'.repeat(13) + '\nATTENDEE:示例',
    day: '2028-02-29',
  }
  for (const day of ['2027-02-29', '2026-02-31', '2025-07-01T12:00:00Z', null])
    await assert.rejects(prepare('calendar', { ...input, day }), /日期/)
  await assert.rejects(prepare('calendar', { ...input, attendees: [] }), /字段/)
  const { file, text } = await call(await prepare('calendar', input))
  assert.match(file.name, /\.ics$/)
  assert.equal(await readFile(join(directory, file.group, file.name), 'utf8'), text)
  assert.match(text, /DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301/)
  assert.match(text, /SUMMARY:填报\\,核对\\;进度/)
  assert.ok(text.split('\r\n').every((s) => Buffer.byteLength(s) <= 75))
  assert.doesNotMatch(text, /^(ATTENDEE|METHOD):/m)
  assert.ok(text.replaceAll('\r\n ', '').includes(input.body.replace('\n', '\\n')))
  assert.equal((await call(await prepare('calendar', input))).file.duplicate, true)
})

test('M32 · custom web/app server receives distinct probe methods without inputs and only approved requests', async (t) => {
  const seen = []
  const port = await listen(t, async (req, res) => {
    let body = ''
    for await (const part of req) body += part.toString()
    seen.push([
      req.method,
      req.url,
      req.headers.authorization,
      body,
      req.headers['x-consors-workspace'],
    ])
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('收到请求')
  })
  const env = {
    CONSORS_CONNECTORS: JSON.stringify(
      ['web', 'app'].map((type) => ({
        id: type,
        type,
        label: type,
        url: 'http://127.0.0.1:' + port + '/' + type,
        tokenEnv: 'CONSORS_TOOL_LOCAL',
      })),
    ),
    CONSORS_TOOL_LOCAL: 'test-token-for-loopback',
  }
  const call = (d) => handleTools(d, undefined, fetch, env)
  const { connectors } = await call({ action: 'catalog' })
  for (const { id, key, type } of connectors) {
    await call({ id, key, action: 'probe', confirm: true })
    const req = {
      id,
      key,
      input: type === 'web' ? {} : { text: '周报' },
      tool: '',
      owner: 'owner01',
      company: 'office01',
    }
    const { nonce } = await call({ ...req, action: 'prepare' })
    const output = await call({ ...req, nonce, action: 'run' })
    assert.equal(output.text, '收到请求')
    const pending = await call({ ...req, action: 'prepare' })
    env.CONSORS_TOOL_LOCAL = 'rotated-local-key'
    await assert.rejects(call({ ...req, action: 'run', nonce: pending.nonce }), /确认/)
    env.CONSORS_TOOL_LOCAL = 'test-token-for-loopback'
  }
  assert.deepEqual(
    seen.map((v) => v[0]),
    ['HEAD', 'GET', 'OPTIONS', 'POST'],
  )
  assert.deepEqual(
    seen.map((v) => v[3]),
    ['', '', '', '{"text":"周报"}'],
  )
  assert.ok(seen.every((v) => v[2] === 'Bearer test-token-for-loopback' && v[4] === undefined))
})

// Spin up the actual office HTTP listener and adapters with independent
// loopback ports. jsdom only supplies the UI and same-origin fetch binding.
test('M32 · live gateway and React panel, separate staff grants, stale window guard and MCP to archive handoff', async (t) => {
  const old = process.env.CONSORS_CONNECTORS
  process.env.CONSORS_CONNECTORS = '[]'
  t.after(() => {
    if (old === undefined) delete process.env.CONSORS_CONNECTORS
    else process.env.CONSORS_CONNECTORS = old
  })
  const { base, directory } = await open(t, process.env)
  let route
  const port = await listen(t, (req, res) => route(req, res))
  const settings = config({ CONSORS_PORT: String(port) }, true)
  route = httpListener(
    createHandler(settings, '<html><head></head><body><main></main></body></html>', fetch, {}),
    settings,
  )
  const page = await (await fetch(settings.origin)).text()
  const code = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
  import {createRoot} from 'react-dom/client'
  import {useState} from 'react'
  import M14 from './frontend/modules/tools/views/SkillsPanel'
  function Desk(){
    const [c,set]=useState({id:'company1',name:'一部',events:[],staff:[{id:'e1',name:'林夏',role:'编辑'}]})
    window.current=c
    const mutate=fn=>{const v=JSON.parse(JSON.stringify(c)); fn(v);set(v);return true}
    return <M14 duty={{}} c={c} mutate={mutate} share={(...args)=>window.sent=args} canWrite={()=>!window.outdated}/>
  }
  createRoot(document.querySelector('main')).render(<Desk/>)
  `,
    },
    platform: 'browser',
    bundle: true,
    jsx: 'automatic',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const dom = new JSDOM(page, { url: settings.origin, runScripts: 'dangerously' })
  t.after(() => dom.window.close())
  const w = dom.window
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  // The in-process transport uses Node fetch, which expects its own AbortSignal.
  w.AbortController = AbortController
  w.AbortSignal = AbortSignal
  const requests = []
  w.fetch = (url, init) => {
    assert.equal(url, '/api/tools')
    requests.push(JSON.parse(init.body).action)
    return fetch(settings.origin + url, {
      ...init,
      headers: { ...init.headers, origin: settings.origin },
    })
  }
  w.eval(code.outputFiles[0].text)
  const get = (label, container = w.document) =>
    [...container.querySelectorAll('button')].find(
      (b) =>
        b.textContent.trim() === label ||
        b.getAttribute('aria-label') === label ||
        b.querySelector('b')?.textContent === label,
    )
  const until = async (test) => {
    for (let i = 0; i < 180; i++) {
      if (test()) return
      await delay(12)
    }
    assert.fail(w.document.querySelector('main').textContent.slice(0, 650))
  }
  const click = async (label, container = w.document) => {
    await until(() => get(label, container) && !get(label, container).disabled)
    get(label, container).click()
    await delay(10)
  }
  await click('外部连接')
  await click('读取本机配置')
  await until(() => get('归档交付稿'))
  const row = get('归档交付稿').closest('.m14-connector')
  await click('检查连接', row)
  await until(() => row.textContent.includes('HTTP 204'))
  await click('归档交付稿')
  await click('安装技能')
  assert.ok(!get('检查发送内容'))
  await click('授权林夏')
  await click('外部连接')
  await click('连接并读取 MCP 目录')
  await until(() => get('review_checklist'))
  await click('安装技能')
  await click('授权林夏')
  assert.ok(!get('载入参数示例'))
  await fillField(
    w.document.querySelector('[aria-label="技能输入"]'),
    JSON.stringify({ text: '- [x] 确认展板尺寸\n- [ ] 林夏负责周四提交首稿\n- [ ] 确认封面引语授权' }),
  )
  await click('检查发送内容')
  await click('确认发送并执行')
  await until(() => w.document.querySelector('.m14-result pre'))
  assert.match(w.document.querySelector('.m14-result pre').textContent, /第 3 行/)
  await click('交给归档工具')
  assert.match(w.document.querySelector('textarea').value, /核对封面引语授权|确认封面引语授权/)
  await click('检查发送内容')
  await until(() => get('确认发送并执行'))
  assert.deepEqual(await readdir(base), [])
  w.outdated = true
  await click('确认发送并执行')
  await until(() => w.document.querySelector('[role="alert"]')?.textContent.includes('冲突'))
  assert.deepEqual(await readdir(base), [])
  w.outdated = false
  await click('检查发送内容')
  await click('确认发送并执行')
  await until(() => w.document.querySelector('.m14-result [role="status"]'))
  const [folder] = await readdir(directory)
  const [filename] = await readdir(join(directory, folder))
  assert.equal(
    await readFile(join(directory, folder, filename), 'utf8'),
    w.document.querySelector('.m14-result pre').textContent,
  )
  assert.deepEqual(requests, [
    'catalog',
    'probe',
    'list',
    'prepare',
    'run',
    'prepare',
    'prepare',
    'run',
  ])
  assert.equal(w.current.m14.receipts.length, 2)
  assert.equal(
    w.current.m14.receipts[0].target,
    '.consors/tool-deliveries/' + folder + '/' + filename,
  )
  assert.doesNotMatch(JSON.stringify(w.current), /确认封面引语授权|Bearer|nonce/)
  await click('转到办公')
  assert.equal(w.sent[0], 18)
  assert.match(w.sent[2], /第 3 行/)
})

test('M32 · 已有归档和日历重提只读验证，不再写临时文件或改变目录时间', async (t) => {
  const { call, prepare, directory } = await open(t)
  for (const kind of ['archive', 'calendar']) {
    const input = {
      title: '交付复核',
      body: '保留第一次归档',
      ...(kind === 'calendar' ? { day: '2028-03-01' } : {}),
    }
    const first = await call(await prepare(kind, input))
    const folder = join(directory, first.file.group)
    const path = join(folder, first.file.name)
    await utimes(folder, 1, 1)
    const before = await stat(path)
    const retry = await call(await prepare(kind, input))
    assert.equal(retry.file.duplicate, true)
    assert.equal(retry.file.sha256, first.file.sha256)
    assert.equal((await stat(folder)).mtimeMs, 1000)
    assert.equal((await stat(path)).mtimeMs, before.mtimeMs)
  }
})
