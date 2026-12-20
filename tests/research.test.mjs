import { pendingWork } from './office-work.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'
import { run, wait, html } from './browser-fixture.mjs'
import { config, createHandler } from '../backend/dist/http/gateway.js'

const [r, mod, web, memory, desk, reader, snap, store] = await Promise.all(
  ['frontend/modules/knowledge/application/research.ts', 'shared/domain/office/model.ts', 'frontend/modules/knowledge/application/webResearch.ts', 'shared/domain/knowledge/memory.ts', 'shared/domain/projects/documents.ts', 'frontend/modules/projects/application/documentsRead.ts', 'frontend/modules/platform/application/cloud.ts', 'frontend/modules/platform/application/storage.ts'].map((k) =>
    load(k),
  ),
)
const fixture = () => {
  const c = mod.makeCompany('松柏', true)
  const req = {
    company: c.id,
    lead: c.staff[1].id,
    pool: c.staff.slice(2).map((s) => s.id),
    goal: web.defaultGoal,
    name: '报告资料',
    text: web.demoResearch(),
    memories: [],
    seats: 10,
  }
  return { c, req }
}
const produce = (c, req) => r.research(c, req, new AbortController().signal)
const remember = (c, scope = 'company') => {
  const owner = c.staff[1].id
  memory.remember(c, {
    owner,
    scope,
    confirmed: true,
    company: c.id,
    days: 30,
    title: '审阅要求',
    text: scope === 'company' ? '本次请核对税费和退款条款。' : '我的个人复盘。',
  })
  return c.m34.entries[0].id
}
test('M33–M37 · pasted web excerpts → local team → editable files → unsent mail draft, zero network', async (t) => {
  const ui = await run(t)
  const check = async (f) => {
    for (let n = 0; n < 180; n++) {
      if (f()) return
      await wait()
    }
    assert.fail(ui.d.querySelector('.ws-body')?.textContent?.slice(0, 1100))
  }
  await ui.click('经营工作台', 'nav button')
  for (const [name, id] of [
    ['模型中心', 33],
    ['长期记忆', 34],
    ['自主调度', 35],
    ['应用交付', 37],
    ['网页调研', 36],
  ]) {
    await ui.click(name, '[data-module]')
    await check(() => ui.d.querySelector('.ws-body')?.dataset.panel === String(id))
  }
  assert.doesNotMatch(ui.d.querySelector('.ws-body').textContent, /提取两页示例/)
  await ui.click('调研交付', '[data-module]')
  await check(() => !!ui.d.querySelector('[aria-label="调研原文"]'))
  await ui.fill('[aria-label="调研目标"]', web.defaultGoal)
  await ui.fill('[aria-label="调研原文"]', web.demoResearch())
  assert.equal(ui.d.querySelector('[aria-label="调研原文"]').value, web.demoResearch())
  await ui.click('授权本地团队并生成')
  await check(() => ui.d.querySelector('.research-page'))
  const c = ui.company()
  assert.equal(c.tasks.length, 1)
  assert.equal(c.tasks[0].state, 'review')
  assert.equal(c.m13.runs[0].calls, 0)
  assert.equal(c.m18.files.length, 2)
  assert.match(ui.d.querySelector('.research-page').textContent, /1200 元/)
  await ui.click('下一页')
  assert.match(ui.d.querySelector('.research-page').textContent, /须按年付费/)
  await ui.click('下载 PPTX')
  await ui.click('下载 DOCX')
  globalThis.DOMParser = ui.w.DOMParser
  for (const [i, entry] of ui.downloads.entries()) {
    const data = reader.readFile(entry.name, new Uint8Array(await entry.blob.arrayBuffer()))
    assert.deepEqual(data.content, c.m18.files[i].versions[0].content)
  }
  assert.equal(ui.downloads.length, 2)
  await ui.click('用提要起草邮件')
  await ui.click('下载 .eml 草稿')
  assert.equal(ui.downloads.length, 3)
  const email = await ui.downloads[2].blob.text()
  assert.match(email, /X-Unsent: 1/)
  const body = Buffer.from(email.split('\r\n\r\n')[1], 'base64').toString()
  assert.match(body, /虚构示例/)
  assert.match(body, /1200 元/)
  assert.doesNotMatch(body, /团队工作单/)
  const restored = mod.restore(mod.backup(c), [])
  assert.equal(restored.m18.files.length, 2)
  assert.equal(restored.tasks.length, 1)
})

test('Research · exact per-seat figures, capacity and currency safeguards, plain notes and tampered sources', async () => {
  const { c, req } = fixture()
  const body = async (overrides) =>
    (await produce(c, { ...req, ...overrides })).product.report.content.text
  const full = await body({})
  assert.match(full, /4680 元/)
  assert.match(full, /3480 元/)
  assert.match(full, /风险排查/)
  assert.match(full, /\[2:4\]/)
  assert.match(full, /https:\/\/qingteng.example/)
  assert.doesNotMatch(full, /## 标题提案/)
  const tooLarge = await body({ seats: 21 })
  assert.match(tooLarge, /容纳不了 21 人/)
  assert.doesNotMatch(tooLarge, /全年标价相差/)
  const uncertain = await body({ text: req.text.replace('39 元', '39 美元') })
  assert.doesNotMatch(uncertain, /全年标价相差|4680 元/)
  const single = await body({ text: '唯一一句可追溯的交接笔记。' })
  assert.match(single, /仅收到一份材料/)
  assert.doesNotMatch(single, /全年标价/)
  await assert.rejects(
    produce(c, { ...req, text: req.text.replace('[1:1]', '[2:9]') }),
    /来源或行号/,
  )
  await assert.rejects(produce(c, { ...req, seats: 1.5 }), /整数/)
  await assert.rejects(produce(c, { ...req, company: 'other' }), /公司已变更/)
})
test('Research · all-or-nothing saves, duplicate submission, expired consent and cancellation', async () => {
  const { c, req } = fixture()
  const session = await produce(c, req)
  for (let i = 0; i < 35; i++) desk.saveRevision(c, desk.blank('docx'))
  assert.throws(() => session.commit(c), /容量/)
  assert.equal(c.tasks.length, 0)
  assert.equal(c.m18.files.length, 35)
  assert.equal(c.m13, undefined)
  c.m18.files.pop()
  session.commit(c)
  assert.throws(() => session.commit(c), /变更/)
  assert.equal(c.tasks.length, 1)
  assert.equal(c.m18.files.length, 36)
  const next = fixture()
  const paused = await produce(next.c, next.req)
  mod.addTask(next.c, next.req.pool[0], '其他任务', Date.now())
  pendingWork(next.c.tasks[0])
  assert.throws(() => paused.commit(next.c), /变|权限|范围/)
  assert.equal(next.c.m18, undefined)
  const ac = new AbortController()
  ac.abort()
  await assert.rejects(r.research(c, req, ac.signal), /abort/i)
})
test('Research · only selected company memory, recheck deletion and reject transferring device-local state', async () => {
  const { c, req } = fixture()
  const privateId = remember(c, 'personal')
  const shared = remember(c)
  c.m35 = { receipts: [{ id: 'm35abc', mark: '12345678abcdef99', at: Date.now() }] }
  const saved = JSON.stringify({ active: c.id, companies: [c] })
  const local = new store.WorkspaceStore(() => ({ getItem: () => saved }))
  assert.equal(local.state, 'ready')
  assert.equal(local.initial.companies[0].m34.entries.length, 2)
  assert.equal(local.initial.companies[0].m35.receipts.length, 1)
  for (const raw of [mod.backup(c), snap.prepareSnapshot(c).raw]) {
    assert.doesNotMatch(raw, /我的个人复盘|退款条款|m35abc|"m34"|"m35"/)
  }
  await assert.rejects(produce(c, { ...req, memories: [privateId] }), /公司记忆/)
  const s = await produce(c, { ...req, memories: [shared] })
  assert.match(s.product.report.content.text, /核对税费/)
  assert.doesNotMatch(s.product.report.content.text, /我的个人复盘/)
  assert.doesNotMatch(JSON.stringify(s.product.deck), /核对税费/)
  memory.retire(c, c.id, req.lead, shared, 'forget')
  assert.throws(() => s.commit(c), /公司记忆/)
  assert.equal(c.m18, undefined)
})
test('M36 + M37 · local gateway requires an active duty service, matching origin and token', async () => {
  const settings = config({}, true)
  const external = () => assert.fail('unexpected external transport')
  const handle = createHandler(settings, html, external, {})
  const cloud = createHandler({ ...settings, cloudOnly: true }, html, external, undefined, {})
  for (const path of ['/api/browser', '/api/apps']) {
    const call = (route, headers) =>
      route(
        new Request(settings.origin + path, {
          method: 'POST',
          headers: {
            host: new URL(settings.origin).host,
            origin: settings.origin,
            'content-type': 'application/json',
            'x-consors': settings.token,
            ...headers,
          },
          body: JSON.stringify({ action: 'origins' }),
        }),
      )
    assert.equal((await call(cloud)).status, 404)
    assert.equal((await call(handle, { origin: 'https://other.invalid' })).status, 403)
    assert.equal((await call(handle, { 'x-consors': 'wrong' })).status, 403)
    assert.equal((await call(handle)).status, path === '/api/browser' ? 200 : 400)
  }
})
test('Research · keep pasted notes, explicit cross-department consent and stale save protection', async (t) => {
  const ui = await run(t)
  await ui.click('经营工作台', 'nav button')
  await ui.click('调研交付', '[data-module]')
  await ui.fill('[aria-label="调研目标"]', web.defaultGoal)
  const input = ui.d.querySelector('[aria-label="调研原文"]')
  const original = '新人团队下次需要先核对续约条款。'
  assert.equal(input.value, '')
  await ui.fill(input, original)
  assert.doesNotMatch(ui.d.querySelector('.research-form').textContent, /载入两家虚构竞品|恢复原材料/)
  for (const label of ui
    .all('.research-form label')
    .filter((n) => n.textContent.includes('跨部门'))) {
    assert.equal(label.querySelector('input').checked, false)
  }
  assert.equal(input.value, original)
  const snapshot = ui.state()
  snapshot.companies[0].name = '另一个窗口已编辑'
  ui.w.localStorage.setItem(mod.storeKey, JSON.stringify(snapshot))
  await ui.click('授权本地团队并生成')
  assert.deepEqual(ui.state(), snapshot)
  assert.equal(ui.d.querySelector('.research-page'), null)
})
