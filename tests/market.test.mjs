import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { html, run, wait } from './browser-fixture.mjs'
import { localHandler } from '../backend/dist/bootstrap/handler.js'
import { config, createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { openCloud } from '../backend/dist/modules/organization/application/station.js'
import { openEnterprise } from '../backend/dist/modules/organization/application/enterprise.js'
import { launchInput } from '../backend/dist/generated/documents.js'

const clock = () => 1800000000000
const forbid = () => assert.fail('不应连接外部服务')
async function market(t, local = false) {
  let bridge
  const calls = []
  if (local) {
    const settings = config({}, true)
    const cloud = openCloud({ path: ':memory:', clock })
    t.after(() => cloud.close())
    const handle = localHandler(settings, html, forbid, {}, cloud)
    bridge = {
      html: gatewayPage(html, settings, true, true),
      client: 'c'.repeat(48),
      fetch: (path, opts) => {
        if (path === '/api/duty') return Response.json({})
        calls.push([path, JSON.parse(opts.body)])
        return handle(
          new Request(settings.origin + path, {
            ...opts,
            headers: {
              ...opts.headers,
              origin: settings.origin,
              host: new URL(settings.origin).host,
            },
          }),
        )
      },
    }
  }
  const ui = await run(t, undefined, bridge)
  await ui.click('经营工作台', 'nav button')
  ui.d.querySelector('.ws-directory summary').click()
  const get = (s) => ui.d.querySelector(s)
  const text = () => get('.ws-body')?.textContent ?? ''
  const button = (name) => ui.all('.ws-body button').find((b) => b.textContent.trim() === name)
  async function until(fn, what) {
    for (let i = 0; i < 450; i++) {
      const answer = fn()
      if (answer) return answer
      await wait()
    }
    assert.fail(what + ' · ' + text().slice(-430))
  }
  async function press(...names) {
    for (const name of names) {
      const b = await until(() => {
        const b = button(name)
        return b && !b.disabled && b
      }, name)
      b.click()
      await wait()
    }
  }
  const field = (label) => get('[aria-label="' + label + '"]')
  async function approve(label, name) {
    const box = await until(() => field(label) && !field(label).disabled && field(label), label)
    assert.equal(box.checked, false)
    assert.ok(button(name).disabled)
    box.click()
    await press(name)
  }
  async function fill(label, value) {
    const el = await until(() => field(label) && !field(label).disabled && field(label), label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(
      new ui.w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
    )
    await wait()
  }
  async function draft() {
    await ui.click('桌面操作', '[data-module]')
    assert.equal(field('交付正文').value, '')
    assert.equal(field('调度目标').value, '')
    assert.equal(button('载入市集示例'), undefined)
    await fill('交付文件名', launchInput.name)
    await fill('交付正文', launchInput.text)
    await fill('调度目标', launchInput.goal)
  }
  return { ...ui, get, text, until, press, field, approve, fill, calls, draft }
}

test('市集 · 离线制作两种 Office 文件并试算，不访问站点', async (t) => {
  const { press, downloads, fill, click, text, draft } = await market(t)
  await draft()
  await press('预览交付', '下载文件')
  assert.match(downloads[0].name, /\.docx$/)
  await fill('输出格式', 'xlsx')
  await press('预览交付', '下载文件')
  assert.match(downloads[1].name, /\.xlsx$/)
  await click('订阅与计费', '[data-module]')
  await fill('试算任务数', '125')
  await press('试算费用')
  assert.match(text(), /\$5\.50/)
  await click('Mac 客户端', '[data-module]')
  assert.match(text(), /菜单栏/)
})

test('市集 · 页面不提供测试入口，独立联测接口仍需明确授权且接管只计一单', async (t) => {
  const { w, d, calls } = await market(t, true)
  assert.doesNotMatch(d.body.textContent, /制作市集文稿|本机联测|授权市集联测/)
  assert.ok(calls.every(([path]) => path !== '/api/market'))
  const verify = (approved) => w.fetch('/api/market', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Consors': d.querySelector('meta[name="consors-duty"]').dataset.token,
    },
    body: JSON.stringify({ op: 'verify', approved }),
  })
  assert.equal((await verify(false)).ok, false)
  const result = await verify(true)
  assert.equal(result.status, 200)
  const proof = await result.json()
  assert.match(proof.text, /合计 32 席/)
  assert.equal(proof.attempts, 2)
  assert.equal(proof.units, 1)
  assert.equal(proof.checks.length, 5)
})

test('市集 · 登录、建组织保留文稿，确认前不上传，派单后对照本地成果与账单', async (t) => {
  const { press, approve, get, until, calls, field, fill, val, downloads, draft } = await market(t, true)
  await draft()
  await press('预览交付', '转交分布式调度', '注册账号')
  val('username', '本机市集负责人')
  val('password', randomUUID())
  await press('注册并登录', '先管理组织')
  await fill('组织名称', '试验集市')
  await press('创建组织')
  await until(
    () =>
      get('[aria-label="切换组织"]')?.value ||
      get('.ws-body')?.textContent.includes('前往分布式调度'),
    '组织已创建',
  )
  await press('继续转交')
  await until(() => field('授权本次派单'), '待派单')
  assert.ok(!JSON.stringify(calls).includes('东厅'))
  await approve('授权本次派单', '提交任务')
  await approve('授权本站首单', '本站运行一单')
  const result = await until(() => get('.m60-output'), '任务交付')
  assert.match(result.textContent, /可预约合计 32 席。/)
  const posted = calls.map(([, x]) => x.command).filter((x) => x?.op === 'submit')
  assert.equal(posted.length, 1)
  assert.equal(posted[0].text, launchInput.text)
  await press('查看用量账单', '导出用量')
  const csv = await downloads.at(-1).blob.text()
  assert.match(csv, /\d{4}-\d\d,1,0,0/)
  assert.doesNotMatch(csv, /东厅|试验集市|本机市集负责人/)
  await press('查看调度任务', '转交桌面操作')
  assert.equal(field('交付正文').value, result.textContent)
})

test('市集 · 同步站只开放组织和机器接口，页面凭证与节点、原始支付回调分开', async () => {
  const cfg = { ...config({}, true), cloudOnly: true }
  let captured
  const handle = createHandler(cfg, '<head></head>', forbid, undefined, {
    worker: forbid,
    webhook: (raw, sig) => {
      captured = [raw, sig]
    },
  })
  const body = '{ "说明": "原始字节" }\n'
  const send = (path, headers = {}) =>
    handle(
      new Request(cfg.origin + path, {
        method: 'POST',
        body,
        headers: { host: new URL(cfg.origin).host, 'content-type': 'application/json', ...headers },
      }),
    )
  const browser = { origin: cfg.origin, 'x-consors': cfg.token }
  for (const path of ['/api/market', '/api/desktop'])
    assert.equal((await send(path, browser)).status, 404)
  for (const path of ['/api/worker60', '/api/billing/webhook'])
    assert.equal((await send(path, browser)).status, 403)
  assert.equal((await send('/api/billing/webhook')).status, 400)
  assert.equal(captured, undefined)
  assert.equal((await send('/api/billing/webhook', { 'stripe-signature': 'sample' })).status, 200)
  assert.deepEqual(captured, [Buffer.from(body), 'sample'])
  const local = createHandler({ ...cfg, cloudOnly: false }, '<head></head>', forbid, {})
  for (const [auth, code] of [
    [{}, 403],
    [browser, 400],
  ]) {
    const response = await local(
      new Request(cfg.origin + '/api/market', {
        method: 'POST',
        body: '{"op":"verify"}',
        headers: { host: new URL(cfg.origin).host, 'content-type': 'application/json', ...auth },
      }),
    )
    assert.equal(response.status, code)
  }
})

test('市集 · 即刻恢复管理员权限不会复活旧机器或失效任务，计量失败同步回滚交付', async (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(
    "CREATE TABLE cloud_users(id TEXT PRIMARY KEY,account TEXT UNIQUE,display TEXT); INSERT INTO cloud_users VALUES('a','alice','Alice'),('b','bob','Bob')",
  )
  const api = openEnterprise(db, clock, (x) => x)
  const call = (user, module, command) => api.request(user, { session: user, module, command })
  const org = (command) => call('a', 59, command)
  let team = (await org({ op: 'create', name: '春日市集' })).tenant
  const tenant = team.id
  const role = async (op, role) => {
    team = (await org({ op, tenant, version: team.version, username: 'Bob', role })).tenant
  }
  await role('invite', 'admin')
  team = (await call('b', 59, { op: 'join', invitation: team.pending[0].id })).tenant
  const dispatch = (command) => call('b', 60, { tenant, ...command })
  const { key } = await dispatch({ op: 'register', name: '原节点' })
  const submit = () =>
    dispatch({
      op: 'submit',
      kind: 'seats',
      requestId: randomUUID().replaceAll('-', ''),
      ...launchInput,
    })
  const old = await submit()
  await role('update', 'viewer')
  await role('update', 'admin')
  await assert.rejects(async () => api.worker({ op: 'claim', key }), { status: 403 })
  const list = () => dispatch({ op: 'list' })
  assert.equal((await list()).jobs.find((x) => x.id === old.job.id).status, 'cancelled')
  const { job } = await submit()
  const run = () => dispatch({ op: 'local', job: job.id, approved: true })
  db.exec(
    "CREATE TRIGGER block_unit BEFORE INSERT ON billing61_usage BEGIN SELECT RAISE(ABORT,'test-billing-write'); END;",
  )
  await assert.rejects(run, /test-billing-write/)
  assert.equal((await list()).next, job.id)
  db.exec('DROP TRIGGER block_unit')
  await run()
  assert.equal((await list()).jobs.find((x) => x.id === job.id).status, 'done')
  assert.equal(db.prepare('SELECT count(*) AS n FROM billing61_usage').get().n, 1)
  const events = (await org({ op: 'get', tenant })).tenant.events
  assert.equal(events.filter((x) => x.action === 'job.complete').length, 1)
})

test('市集 · 账单确认前不调用支付服务，失败后只返回安全的重试提示', async (t) => {
  let calls = 0
  const env = {
    CONSORS_STRIPE_MODE: 'test',
    CONSORS_STRIPE_SECRET: 'sk_test_ONLY_IN_MEMORY',
    CONSORS_STRIPE_WEBHOOK_SECRET: 'whsec_ONLY_IN_MEMORY',
    CONSORS_STRIPE_PRICE: 'price_Flat',
    CONSORS_STRIPE_USAGE_PRICE: 'price_Volume',
    CONSORS_STRIPE_METER: 'done',
    CONSORS_STRIPE_RETURN_URL: 'https://billing.invalid/',
  }
  const cloud = openCloud({
    path: ':memory:',
    clock,
    billing: {
      env,
      transport: async () => {
        calls++
        throw Error('test-transport-private-details')
      },
    },
  })
  t.after(() => cloud.close())
  const { session } = await cloud.request({
    action: 'register',
    username: '市集财务测试',
    password: randomUUID(),
  })
  const invoke = (module, command) =>
    cloud.request({ action: 'enterprise', session, module, command })
  const tenant = (await invoke(59, { op: 'create', name: '市集测试空间' })).tenant.id
  const { revision, mode } = await invoke(61, { tenant, op: 'summary' })
  assert.equal(mode, 'test')
  const checkout = (approved) => invoke(61, { tenant, op: 'checkout', approved, revision })
  await assert.rejects(checkout(false), { status: 409 })
  assert.equal(calls, 0)
  await assert.rejects(
    checkout(true),
    (error) =>
      error.status === 502 &&
      /请勿另开订单/.test(error.message) &&
      !error.message.includes('test-transport-private-details'),
  )
  assert.equal(calls, 1)
  await cloud.request({ action: 'logout', session })
  await assert.rejects(checkout(true), { status: 401 })
  assert.equal(calls, 1)
})
