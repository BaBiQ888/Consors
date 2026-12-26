import { test } from 'node:test'
import assert from 'node:assert/strict'
import { run, wait, html } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'

const [model, expansion, cloud, hr, offices, trade] = await Promise.all(
  ['shared/domain/office/model.ts', 'frontend/modules/organization/application/expansion.ts', 'frontend/modules/platform/application/cloud.ts', 'shared/domain/office/talent.ts', 'shared/domain/office/expansion.ts', 'shared/domain/collaboration/partnerships.ts'].map((name) => load(name)),
)
const panel = '.ws-body button'
const screen = (ui) => ui.d.querySelector('.ws-body')
async function until(condition, message = '页面未响应') {
  for (let i = 0; i < 300; i++) {
    if (condition()) return
    await wait()
  }
  assert.fail(message)
}
async function click(ui, ...names) {
  for (const name of names) {
    const button = ui
      .all(panel)
      .find((b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name)
      ?? ui.all('.ws-directory button').find((b) => b.getAttribute('aria-label') === name)
    assert.ok(
      button && !button.disabled,
      '操作不可用 · ' + name + ' · ' + ui.d.querySelector('.ws-notice')?.textContent,
    )
    button.click()
    await wait()
  }
}
async function openGrowth(t, bridge) {
  const state = model.firstSave()
  // Keep contract dates and birthdays on the isolated browser's clock.
  const [client, provider] = await expansion.samplePair(1_800_000_000_000)
  const initial = expansion.attachCompanies(state, [client, provider])
  const ui = await run(t, { ...initial, active: client.id }, bridge)
  assert.equal(ui.all('button').some((button) => button.textContent.trim() === '成长示例'), false)
  await ui.click('经营工作台', 'nav button')
  ui.d.querySelector('.ws-directory summary').click()
  await ui.click('员工生活', '.ws-directory button')
  await until(() => screen(ui)?.dataset.panel === '20')
  return ui
}

test('M20–M24 · existing companies, staff birthday, training, first floor, template hiring and installation, role switch and approval', async (t) => {
  const ui = await openGrowth(t)
  const original = ui.state().companies[0]
  const before = ui.company()
  assert.equal(ui.state().companies.length, 3)
  const ids = ui.all('[data-module]').map((el) => Number(el.dataset.module))
  assert.equal(ids.length, new Set(ids).size)
  for (const id of [20, 21, 22, 23, 24]) assert.ok(ids.includes(id))
  assert.equal(before.m23.orders[0].offer.cents, 8000)
  assert.equal(before.m23.orders[0].signed, undefined)
  assert.equal(before.staff.length, 5)
  // The panel opens on the floor the 3D office is showing (a62cc39). Visits happen upstairs.
  await click(ui, '一起庆祝', '公司扩张', '2F', '登记来访', '确认完成培训', '1F', '潮汐')
  assert.equal(ui.company().m20.memories[0].scene, 'birthday')
  assert.equal(ui.company().m21.ground, 'sea')
  assert.deepEqual(offices.groundTheme(ui.company()), { floor: '#d2e6eb', wall: '#cee0f2' })
  await click(
    ui,
    '员工与技能',
    '员工市场',
    '查看并录用',
    '确认入职',
    '技能市场',
    '预览并安装',
    '确认安装',
    '使用记录',
  )
  assert.match(screen(ui).textContent, /已安装的指令包/)
  assert.match(screen(ui).textContent, /最近人事记录/)
  assert.doesNotMatch(screen(ui).textContent, /模拟|套餐|试算|订阅|账单|\$/)
  assert.deepEqual(ui.company().m24, before.m24)
  assert.equal(ui.company().staff.length, 6)
  assert.equal(ui.company().m14.installed.length, 2)
  assert.ok(ui.company().m14.installed.every((x) => !x.owners.length))
  assert.deepEqual(ui.company().m19, before.m19)
  await click(ui, '公司间协作', '确认签约')
  assert.doesNotMatch(screen(ui).textContent, /载入示例资料/)
  assert.equal(trade.phase(ui.company().m23.orders[0]), 'active')
  const source = ui.all('.ws-body textarea').find((el) =>
    el.labels[0]?.textContent.includes('指定原文'),
  )
  assert.ok(source, '签约后应展示指定原文输入框')
  assert.equal(source.value, '')
  await ui.fill(source, trade.sampleSource.text)
  await click(ui, '授权资料')
  const from = ui.company()
  assert.equal(from.m23.sources.length, 1)
  assert.equal(JSON.parse(model.backup(from)).company.m23, undefined)
  assert.equal(JSON.parse(cloud.prepareSnapshot(from).raw).company.m23, undefined)
  await click(ui, '切到合作公司')
  assert.notEqual(ui.company().id, before.id)
  assert.deepEqual(ui.company().m23.sources, [])
  await click(ui, '按行摘录', '提交交付', '切到合作公司', '验收通过')
  const c = ui.company()
  assert.equal(c.id, before.id)
  assert.equal(trade.phase(c.m23.orders[0]), 'done')
  assert.deepEqual(c.m23.sources, [])
  assert.deepEqual(ui.state().companies.at(-1).m23.orders, c.m23.orders)
  assert.deepEqual(c.m19, before.m19)
  await click(ui, '转到专业办公')
  assert.equal(screen(ui).dataset.panel, '18')
  assert.ok(ui.all('.ws-body textarea').some((el) => el.value.includes('客户引语')))
  const copy = model.restore(model.backup(c), ui.state().companies)
  assert.equal(copy.m23, undefined)
  for (const k of ['m20', 'm21', 'm24']) assert.deepEqual(copy[k], c[k])
  assert.deepEqual(ui.state().companies[0], original)
  const reopened = await run(t, ui.state())
  assert.equal(reopened.company().m23.orders[0].accepted, c.m23.orders[0].accepted)
  assert.deepEqual(reopened.company().m24, c.m24)
})

test('M21 + M17 · suspending a visitor releases the seat and prevents automatic re-entry', async () => {
  const c = model.makeCompany('楼层联调', true),
    s = c.staff[2]
  offices.addFloor(c)
  offices.beginFloorVisit(c, 2, 0, s.id)
  hr.depart(c, s.id, 'suspend', '')
  assert.deepEqual(c.m21.floors[0].rooms[0].visitors, [])
  hr.reactivate(c, s.id, s.seat)
  assert.deepEqual(model.restore(model.backup(c), []).m21.floors[0].rooms[0].visitors, [])
})

test('M23 · an interrupted exchange cannot partially save, foreign active id and forged links fail closed', async () => {
  const [a, b] = await expansion.samplePair()
  const state = { active: a.id, companies: [a, b] }
  assert.throws(() => expansion.exchangeWith(state, b.id, a.id, () => {}))
  assert.throws(() => expansion.exchangeWith(state, a.id, a.id, () => {}))
  assert.throws(
    () =>
      expansion.exchangeWith(state, a.id, b.id, (from, to) => {
        trade.sign(from, to, from.m23.orders[0].id)
        throw Error('取消')
      }),
    /取消/,
  )
  assert.equal(a.m23.orders[0].signed, undefined)
  assert.deepEqual(a.m23, b.m23)
  assert.throws(() =>
    expansion.exchangeWith(state, a.id, b.id, (_, to) => {
      to.m23.orders[0].provider = 'foreign'
    }),
  )
  const copy = model.restore(
    JSON.stringify({ format: 'consors-company', version: 1, company: a }),
    [],
  )
  assert.equal(copy.m23, undefined)
  assert.notEqual(copy.id, a.id)
})

test('M22 · snapshot inspection survives restart, cannot be accessed by a second account or supersede a newer snapshot', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'consors-cloud-'))
  let now = Date.now()
  const args = { path: join(dir, 'hosted.sqlite'), clock: () => now }
  let hub = openHub(args)
  t.after(async () => {
    hub.close()
    await rm(dir, { recursive: true, force: true })
  })
  const create = (username) =>
    hub.request({ action: 'register', username, password: 'sample-auth-2026' })
  const { session } = await create('示例甲')
  const other = await create('示例乙')
  const c = (await expansion.samplePair())[0]
  const { raw } = cloud.prepareSnapshot(c)
  const { item } = await hub.request({ action: 'push', base: 0, session, raw })
  const req = { action: 'inspection', session, id: item.id, version: item.version }
  const queued = await hub.request({ ...req, op: 'queue', delay: 60 })
  assert.equal(queued.job.status, 'queued')
  assert.equal((await hub.request({ ...req, op: 'queue' })).job.due, queued.job.due)
  await assert.rejects(hub.request({ ...req, op: 'status', session: other.session }), {
    status: 404,
  })
  assert.equal((await hub.request({ ...req, op: 'cancel' })).job.status, 'cancelled')
  await hub.request({ ...req, op: 'queue', delay: 60 })
  hub.close()
  now += 61000
  hub = openHub(args)
  const { job } = await hub.request({ ...req, op: 'status' })
  assert.equal(job.status, 'done')
  assert.match(job.report, /工作交付 2 单 · 已验收 1 · 待验收 1/)
  assert.ok(!JSON.stringify(job).includes('payload'))
  await hub.request({ action: 'push', session, base: 1, id: item.id, raw })
  await assert.rejects(hub.request({ ...req, op: 'queue' }), { status: 409 })
  assert.equal((await hub.request({ ...req, version: 2, op: 'status' })).job, null)
})

test('M22 · HTTPS mode requires an invitation and keeps model and tool endpoints private', async (t) => {
  assert.throws(() => cloudSettings({ CONSORS_CLOUD_ORIGIN: 'https://example.invalid' }))
  const settings = cloudSettings({
    CONSORS_CLOUD_ORIGIN: 'https://example.invalid',
    CONSORS_CLOUD_INVITE: 'test-only-invite-1234',
    CONSORS_MODEL: 'should-not-be-shared',
  })
  const hub = openHub({ path: ':memory:' })
  t.after(() => hub.close())
  const handle = createHandler(settings, html, fetch, undefined, hub)
  const post = (path, origin = settings.origin, token = settings.token) =>
    handle(
      new Request(settings.origin + path, {
        method: 'POST',
        headers: {
          origin,
          host: 'example.invalid',
          'x-consors': token,
          'content-type': 'application/json',
        },
        body: '{}',
      }),
    )
  for (const path of ['/api/generate', '/api/duty', '/api/tools'])
    assert.equal((await post(path)).status, 404)
  assert.equal((await post('/api/cloud', 'https://other.invalid')).status, 403)
  assert.equal((await post('/api/cloud', settings.origin, 'bad-token')).status, 403)
  const page = await (
    await handle(new Request(settings.origin, { headers: { host: 'example.invalid' } }))
  ).text()
  assert.ok(page.includes('<meta name="consors-cloud"'))
  assert.ok(
    !page.includes('<meta name="consors-duty"') && !page.includes('<meta name="consors-gateway"'),
  )
  assert.ok(!page.includes('should-not-be-shared'))
})

test('M22 · packaged pages on real loopback, two sessions, copy identity, scheduled inspection and stale update', async (t) => {
  let now = 1_800_000_000_000
  const hub = openHub({ path: ':memory:', clock: () => now })
  const settings = cloudSettings({})
  const server = createServer()
  t.after(() => {
    server.close()
    hub.close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = (settings.origin = 'http://127.0.0.1:' + server.address().port)
  server.on('request', httpListener(createHandler(settings, html, fetch, undefined, hub), settings))
  const statuses = []
  const bridge = {
    html: await (await fetch(origin)).text(),
    fetch: async (path, options) => {
      assert.equal(path, '/api/cloud')
      const response = await fetch(origin + path, {
        ...options,
        headers: { ...options.headers, origin },
      })
      statuses.push(response.status)
      return response
    },
  }
  const a = await openGrowth(t, bridge),
    b = await run(t, undefined, bridge)
  const bOriginal = b.company()
  await click(a, '一起庆祝', '云端同步', '注册账号')
  const ready = (ui) => until(() => ui.d.querySelector('.m22[aria-busy="false"]'))
  async function login(ui, button) {
    ui.d.querySelector('.m22 [name=username]').value = '两端联调'
    ui.d.querySelector('.m22 [name=password]').value = 'temporary-test-only'
    await click(ui, button)
    await ready(ui)
    assert.ok(ui.d.querySelector('.m22-account').textContent.includes('两端联调'))
  }
  async function consent(ui, operation, approve) {
    await click(ui, operation)
    await ready(ui)
    const box = ui.d.querySelector('.m22 input[type=checkbox]')
    assert.ok(box, '预览之前需要明确确认')
    box.click()
    await wait()
    await click(ui, approve)
    await ready(ui)
  }
  await login(a, '注册并登录')
  await consent(a, '新建云端快照', '确认上传')
  const select = a.d.querySelector('[aria-label="巡检时间"]')
  select.value = '60'
  select.dispatchEvent(new a.w.Event('change', { bubbles: true }))
  await wait()
  await click(a, '安排巡检')
  await until(() => screen(a).textContent.includes('撤销巡检'))
  now += 61000
  await b.click('经营工作台', 'nav button')
  b.d.querySelector('.ws-directory summary').click()
  b.d.querySelector('[data-module="22"]').click()
  await wait()
  await login(b, '登录')
  await click(b, '查看巡检结果')
  await until(() => screen(b).textContent.includes('工作交付 2 单'))
  await consent(b, '拉取副本', '确认导入副本')
  await until(() => b.company().name === a.company().name)
  assert.notEqual(a.company().id, b.company().id)
  assert.deepEqual(b.state().companies[0], bOriginal)
  assert.deepEqual(b.company().m20, a.company().m20)
  assert.equal(b.company().m23, undefined)
  assert.equal(b.company().duty, undefined)
  await consent(b, '更新云端快照', '确认上传')
  await consent(a, '更新云端快照', '确认上传')
  assert.equal(statuses.at(-1), 409)
  assert.match(screen(a).textContent, /本地副本已保留/)
  assert.equal(a.company().m23.orders.length, 1)
  assert.ok(!JSON.stringify(a.state()).includes('temporary-test-only'))
})
