import assert from 'node:assert/strict'
import { fillField } from './manual-input.mjs'
import { test } from 'node:test'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'
import { handleTools } from '../backend/dist/modules/tools/registry.js'
const market = await load('shared/domain/tools/skills.ts')
const company = () => ({
  id: 'office01',
  name: '工作室',
  events: [],
  staff: [
    { id: 'a', name: '林夏', role: '主管' },
    { id: 'b', name: '阿言', role: '编辑' },
  ],
})
function setup() {
  const c = company()
  for (const item of market.localCatalog) {
    market.install(c, item)
    market.setGrant(c, item.id, 'a', true)
  }
  return c
}
const web = {
  type: 'web',
  id: 'notes',
  label: '每周更新',
  url: 'https://example.invalid/docs/week',
}
const app = {
  type: 'app',
  id: 'review',
  label: '审核',
  url: 'http://127.0.0.1:7777/review',
  tokenEnv: 'CONSORS_TOOL_TEST',
}
const mcp = {
  type: 'mcp',
  id: 'office',
  label: '办公室',
  url: 'https://example.invalid/mcp',
  tools: ['summary'],
}
const config = (...list) => ({
  CONSORS_CONNECTORS: JSON.stringify(list),
  CONSORS_TOOL_TEST: 'test-scope-secret',
})
async function client(connector, transport, tool = '', input = {}) {
  const env = config(connector)
  const call = (data) => handleTools(data, undefined, transport, env)
  const meta = (await call({ action: 'catalog' })).connectors[0]
  const body = { company: 'A', owner: 'E', id: meta.id, key: meta.key, tool, input }
  const prepare = async () => {
    const next = await call({ action: 'prepare', ...body })
    return { action: 'run', ...body, nonce: next.nonce }
  }
  return { call, prepare, body, meta }
}

test('M14 安装与员工授权分离，撤权和卸载当即生效，导入公司副本没有原授权', () => {
  const c = setup()
  assert.ok(market.validM14(c.m14, c))
  assert.equal(market.authorizedLocalTools(c, 'a').length, 3)
  assert.equal(market.authorizedLocalTools(c, 'b').length, 0)
  assert.throws(() => market.runLocalTool(c, 'b', 'actions', '明天交付。'), /授权/)
  market.setGrant(c, 'actions', 'b', true)
  const copy = structuredClone(c)
  copy.id = 'office02'
  assert.equal(market.authorizedLocalTools(copy, 'b').length, 0)
  market.setGrant(copy, 'actions', 'b', true)
  assert.deepEqual(copy.m14.installed.find((v) => v.item.id === 'actions').owners, ['b'])
  market.setGrant(c, 'mask', 'a', false)
  assert.throws(() => market.runLocalTool(c, 'a', 'mask', '13800000000'), /授权/)
  market.uninstall(c, 'actions')
  assert.throws(() => market.setGrant(c, 'actions', 'b', true), /选择/)
  assert.throws(() => market.install(c, market.localCatalog[1]), /已安装/)
  assert.ok(!market.validM14({ installed: [null], receipts: [] }, c))
  c.m14.installed[0].owners.push('a')
  assert.ok(!market.validM14(c.m14, c))
})

test('M14 会议清单、权限继承、手机邮箱和身份证号遮盖、表格转 Markdown', () => {
  const c = setup()
  const run = (id, text) => market.runLocalTool(c, 'a', id, text)
  const result = run('actions', '今天开会。\n阿言负责周五交付。\n合同尚未签字。')
  assert.match(result, /阿言.*第 2 行/)
  assert.match(result, /合同.*第 3 行/)
  assert.equal(
    run('mask', '138 0000 0000 sales+1@example.org 32000020010101122X'),
    '〔手机号〕 〔邮箱〕 〔身份证号〕',
  )
  assert.equal(
    run('table', '项\t状态\n甲|乙\t通过'),
    '| 项 | 状态 |\n| --- | --- |\n| 甲\\|乙 | 通过 |',
  )
  assert.throws(() => run('table', '项\t状态\n单格'), /列数/)
  assert.throws(() => run('mask', '0'.repeat(30001)), /30,000/)
  c.staff[0].agent = { model: null, system: '', tools: [] }
  assert.throws(() => run('actions', '周五提交稿件。'), /私聊摘录/)
  assert.ok(!market.authorizedLocalTools(c, 'a').some((s) => s.id === 'actions'))
})

test('M14 网页使用惰性模板，剔除非正文，导入指令以普通文本组装，运行记录不含输入', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously' })
  const text = market.plainPage(
    '<script>window.got = true</script><p>标题</p><div hidden>广告</div><article>更新内容</article>',
    dom.window.document,
  )
  assert.equal(text, '标题\n更新内容')
  assert.equal(dom.window.got, undefined)
  dom.window.close()
  const skill = market.parseSkill('---\nname: 校稿\ndescription: 请编辑校对\n---\n整理 {{input}}')
  assert.equal(market.fillSkill(skill.body, '$& 私密'), '整理 $& 私密')
  assert.throws(() => market.fillSkill('{{input}} {{input}}', '资料'), /一个/)
  assert.throws(() => market.parseSkill('echo hello'), /SKILL.md/)
  const c = company()
  market.install(c, skill)
  market.setGrant(c, skill.id, 'b', true)
  for (let i = 0; i < 30; i++) market.recordTool(c, 'b', skill, '本地', true, 12)
  assert.equal(c.m14.receipts.length, 24)
  assert.ok(market.validM14(c.m14, c))
  assert.doesNotMatch(JSON.stringify(c.m14), /私密/)
})

test('M14 服务器只接受显式配置，拒绝不安全地址、地址注入和未授权外部访问', async () => {
  let called = false
  const transport = () => {
    called = true
    throw Error('不应发出')
  }
  for (const url of [
    'http://example.invalid',
    'https://u:p@example.invalid',
    'file:///tmp/notes',
    'https://example.invalid/?secret=1',
  ]) {
    await assert.rejects(
      handleTools({ action: 'catalog' }, undefined, transport, config({ ...web, url })),
      /配置/,
    )
  }
  await assert.rejects(
    handleTools(
      { action: 'catalog' },
      undefined,
      transport,
      config({ ...app, tokenEnv: 'CONSORS_API_KEY' }),
    ),
    /配置/,
  )
  const { call, body } = await client(web, transport)
  await assert.rejects(call({ ...body, action: 'prepare', url: 'https://elsewhere.invalid' }))
  await assert.rejects(call({ ...body, action: 'prepare', input: { text: '资料' } }))
  await assert.rejects(call({ ...body, action: 'run' }), /确认/)
  await assert.rejects(call({ ...body, action: 'list', confirm: true }))
  assert.equal(called, false)
})

test('M14 应用参数、公司、员工与单次授权绑定。密钥只发送到指定地址，禁止重放', async () => {
  const requests = []
  const { call, body, meta, prepare } = await client(
    app,
    async (url, opts) => {
      requests.push({ url, opts })
      return Response.json({ received: true })
    },
    '',
    { text: '周报' },
  )
  assert.ok(!JSON.stringify(meta).includes('test-scope-secret'))
  await assert.rejects(
    call({ ...body, action: 'prepare', input: { body: 'a'.repeat(24001) } }),
    /24,000/,
  )
  const ticket = await prepare()
  await assert.rejects(call({ ...ticket, owner: 'F' }), /确认/)
  await assert.rejects(call({ ...ticket, company: 'B' }), /确认/)
  await assert.rejects(call({ ...ticket, input: { text: '其他' } }), /确认/)
  assert.equal(requests.length, 0)
  assert.equal((await call(ticket)).text, '{"received":true}')
  assert.equal(requests[0].url, app.url)
  assert.equal(requests[0].opts.method, 'POST')
  assert.equal(requests[0].opts.redirect, 'error')
  assert.equal(requests[0].opts.credentials, 'omit')
  assert.equal(requests[0].opts.headers.authorization, 'Bearer test-scope-secret')
  assert.deepEqual(JSON.parse(requests[0].opts.body), body.input)
  await assert.rejects(call(ticket), /确认/)
  assert.equal(requests.length, 1)
})

test('M14 发送确认在两分钟边界失效，重新确认后只发一次', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let sent = 0
  const { call, prepare } = await client(app, async () => {
    sent++
    return Response.json({ accepted: true })
  }, '', { text: '核对发送内容' })
  const old = await prepare()
  now += 120000
  await assert.rejects(call(old), /确认已失效/)
  assert.equal(sent, 0)
  const fresh = await prepare()
  now += 119999
  await call(fresh)
  await assert.rejects(call(fresh), /确认已失效/)
  assert.equal(sent, 1)
})

test('M14 网页只 GET 指定页面，拒绝过大响应和重新配置后的旧授权', async () => {
  const { call, prepare } = await client(web, async (url, options) => {
    assert.equal(url, web.url)
    assert.equal(options.method, 'GET')
    assert.equal(options.body, undefined)
    return new Response('x'.repeat(262145), { headers: { 'content-type': 'text/html' } })
  })
  const ticket = await prepare()
  await assert.rejects(
    handleTools(
      ticket,
      undefined,
      () => {},
      config({ ...web, url: 'https://example.invalid/new' }),
    ),
    /配置/,
  )
  await assert.rejects(call(ticket), /256 KiB/)
})

test('M14 MCP 兼容 JSON 和 SSE，先初始化协商会话、读取分页目录、按名单检查入参再调用', async () => {
  const calls = []
  const transport = async (url, opts) => {
    assert.equal(url, mcp.url)
    const { method, params, id } = JSON.parse(opts.body)
    calls.push(method)
    const success = (result) => ({ jsonrpc: '2.0', id, result })
    if (method === 'initialize')
      return Response.json(
        success({ protocolVersion: '2025-06-18', capabilities: { tools: {} } }),
        { headers: { 'Mcp-Session-Id': 'S1' } },
      )
    assert.equal(opts.headers['mcp-session-id'], 'S1')
    assert.equal(opts.headers['mcp-protocol-version'], '2025-06-18')
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    if (method === 'tools/list') {
      if (!params.cursor)
        return Response.json(
          success({
            tools: [{ name: 'hidden', inputSchema: { type: 'object' } }],
            nextCursor: 'next',
          }),
        )
      return Response.json(
        success({
          tools: [{ name: 'summary', inputSchema: { type: 'object', required: ['topic'] } }],
        }),
      )
    }
    assert.equal(method, 'tools/call')
    assert.deepEqual(params, { name: 'summary', arguments: { topic: '纪要' } })
    const packet = success({ content: [{ type: 'text', text: '收到纪要' }] })
    return new Response('event: message\ndata: ' + JSON.stringify(packet) + '\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    })
  }
  const { call, body, meta, prepare } = await client(mcp, transport, 'summary', { topic: '纪要' })
  const listing = { action: 'list', id: meta.id, key: meta.key }
  await assert.rejects(call(listing))
  await assert.rejects(call({ ...body, action: 'prepare', tool: 'hidden' }))
  assert.equal(calls.length, 0)
  const { tools } = await call({ ...listing, confirm: true })
  assert.deepEqual(
    tools.map((t) => t.name),
    ['summary'],
  )
  assert.deepEqual(calls, ['initialize', 'notifications/initialized', 'tools/list', 'tools/list'])
  const c = company()
  market.install(c, market.connectorItem(meta, tools[0]))
  assert.ok(market.validM14(c.m14, c))
  const missing = await client(mcp, transport, 'summary', {})
  await assert.rejects(call(await missing.prepare()), /必填/)
  assert.ok(!calls.includes('tools/call'))
  assert.equal((await call(await prepare())).text, '收到纪要')
  assert.equal(calls.filter((v) => v === 'tools/call').length, 1)
})

test('M14 前端实际点击安装、授权、运行、撤销、卸载，并验证转交知识库', async (t) => {
  const code = await build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client'
        import { useState } from 'react'
        import M14 from './frontend/modules/tools/views/SkillsPanel'
        function Demo(){
          const [c, save] = useState(${JSON.stringify(company())})
          const mutate = (fn) => { const next=JSON.parse(JSON.stringify(c));fn(next);save(next);return true }
          return <M14 c={c} mutate={mutate} share={(...args)=>window.sent=args} />
        }
        createRoot(document.querySelector('main')).render(<Demo/>)
      `,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    platform: 'browser',
    jsx: 'automatic',
    write: false,
    bundle: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const dom = new JSDOM('<main></main>', { runScripts: 'dangerously' })
  t.after(() => dom.window.close())
  const w = dom.window
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.fetch = () => {
    throw Error('意外请求')
  }
  w.eval(code.outputFiles[0].text)
  const get = (label) =>
    [...w.document.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label || b.getAttribute('aria-label') === label,
    )
  async function click(label) {
    const btn = get(label)
    assert.ok(btn, label)
    assert.equal(btn.disabled, false)
    btn.click()
    await new Promise((r) => setTimeout(r, 12))
  }
  await new Promise((r) => setTimeout(r, 24))
  await click('安装技能')
  await click('授权林夏')
  assert.equal(get('载入示例'), undefined)
  await fillField(
    w.document.querySelector('[aria-label="技能输入"]'),
    '阿言负责周四提交首稿。\n阿禾周五前交付封面。\n客户照片尚未授权，存在延期风险。',
  )
  await click('运行技能')
  assert.match(w.document.querySelector('.m14-result pre').textContent, /交付封面/)
  await click('转到知识库')
  assert.equal(w.sent[0], 15)
  assert.match(w.sent[2], /第 1 行/)
  await click('撤销林夏')
  assert.equal(get('运行技能'), undefined)
  await click('卸载')
  await click('确认卸载并撤权')
  assert.ok(get('安装技能'))
})

test('M14 同源网关拒绝错误来源与旧令牌，确认后只请求一次网页', async (t) => {
  const { createHandler, config: settingsFrom } = await import('../backend/dist/http/gateway.js')
  const old = process.env.CONSORS_CONNECTORS
  t.after(() => {
    if (old === undefined) delete process.env.CONSORS_CONNECTORS
    else process.env.CONSORS_CONNECTORS = old
  })
  process.env.CONSORS_CONNECTORS = config(web).CONSORS_CONNECTORS
  const settings = settingsFrom({}, true)
  const { origin, token } = settings
  let external = 0
  const route = createHandler(
    settings,
    '',
    async (url) => {
      external++
      assert.equal(url, web.url)
      return new Response('<main>本周进度</main>', { headers: { 'content-type': 'text/html' } })
    },
    {},
  )
  const call = (data, overwrite = {}) =>
    route(
      new Request(origin + '/api/tools', {
        method: 'POST',
        body: JSON.stringify(data),
        headers: {
          host: new URL(origin).host,
          origin,
          'content-type': 'application/json',
          'x-consors': token,
          ...overwrite,
        },
      }),
    )
  assert.equal((await call({ action: 'catalog' }, { origin: 'https://wrong.invalid' })).status, 403)
  assert.equal((await call({ action: 'catalog' }, { 'x-consors': 'old' })).status, 403)
  const {
    connectors: [entry],
  } = await (await call({ action: 'catalog' })).json()
  const body = { company: 'A', owner: 'B', id: web.id, key: entry.key, tool: '', input: {} }
  const { nonce } = await (await call({ ...body, action: 'prepare' })).json()
  assert.equal(external, 0)
  const run = { ...body, action: 'run', nonce }
  const response = await (await call(run)).json()
  assert.equal(response.html, true)
  assert.match(response.text, /本周进度/)
  assert.equal((await call(run)).status, 400)
  assert.equal(external, 1)
})

test('M14 阻止第三方应用在响应中回显明文凭据', async () => {
  const { call, prepare } = await client(app, async (_, opts) =>
    Response.json({ auth: opts.headers.authorization }),
  )
  await assert.rejects(call(await prepare()), /包含凭据/)
})
