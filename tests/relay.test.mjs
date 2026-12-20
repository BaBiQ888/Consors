import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomBytes } from 'node:crypto'
import { checkCollaboration } from '../scripts/check-collaboration.mjs'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'
import { run, html, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'

test('M40–42 · portable acceptance with two real accounts and a restarted HTTP station', async () => {
  const steps = []
  await checkCollaboration((step) => steps.push(step))
  assert.equal(steps.length, 3)
})

async function until(fn) {
  for (let i = 0; i < 600; i++) {
    const value = fn()
    if (value) return value
    await wait()
  }
  assert.fail('Timed out waiting for ' + fn)
}

test('M38–42 · packaged page keeps only the selected extract through login, inbox and collaborator preview', async (t) => {
  const hub = openHub({ path: ':memory:', clock: () => 1_800_000_000_000 })
  t.after(() => hub.close())
  const cfg = cloudSettings({})
  const handle = createHandler(
    cfg,
    html,
    () => assert.fail('unexpected model request'),
    undefined,
    hub,
  )
  const requests = []
  const { firstSave } = await load('shared/domain/office/model.ts')
  const { demoCorpus, demoQuestion } = await load('frontend/modules/knowledge/application/retrieval.ts')
  const initial = firstSave()
  initial.companies = initial.companies.map((c) => c.id === initial.active ? demoCorpus(c) : c)
  const ui = await run(t, initial, {
    html: gatewayPage(html, cfg, false, true),
    fetch: (path, options) => {
      assert.equal(path, '/api/cloud')
      requests.push(JSON.parse(options.body))
      return handle(
        new Request(cfg.origin + path, {
          ...options,
          headers: {
            ...options.headers,
            origin: cfg.origin,
            host: new URL(cfg.origin).host,
          },
        }),
      )
    },
  })
  const { d, click } = ui
  const get = (selector) => d.querySelector(selector)
  const press = async (selector) => {
    const input = get(selector)
    assert.ok(input && !input.disabled, selector)
    input.click()
    await wait()
  }
  await click('经营工作台', 'nav button')
  await press('[data-module="38"]')
  const question = get('[aria-label="混合检索问题"]')
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(question), 'value').set.call(question, demoQuestion)
  question.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
  await click('检索依据')
  await press('[aria-label="选取摘录 1"]')
  await press('[aria-label="转交依据"] input')
  await click('交给代码沙箱')
  const extract = get('[aria-label="文件内容 1"]').value
  assert.match(extract, /3 个工作日内原路退回/)
  await click('检查程序')
  await press('[aria-label="仅授权本次运行"]')
  await click('运行程序')
  await until(() => get('.m39-result pre'))
  await click('notes.txt', '.m39-result button')
  const output = get('.m39-result pre').textContent
  assert.match(output, /3 个工作日内原路退回/)
  await click('交给云端任务')
  assert.ok(get('[data-panel="22"] [aria-label="待转交的沙箱输出"]'))
  assert.ok(!requests.some((req) => JSON.stringify(req).includes('原路退回')))
  await click('注册账号')
  get('.m22 [name=username]').value = '演练测试'
  get('.m22 [name=password]').value = randomBytes(16).toString('hex')
  await click('注册并登录')
  await until(() => get('.m22[aria-busy="false"] .m22-account'))
  await click('继续转交')
  await until(() => get('.m40[aria-busy="false"]'))
  assert.equal(get('[aria-label="云端任务原文"]').value, output)
  assert.ok(!requests.some((req) => JSON.stringify(req).includes('原路退回')))
  assert.ok(ui.btn('确认提交到云端').disabled)
  await press('[aria-label="授权云端任务"]')
  await click('确认提交到云端')
  await until(() => get('.m40[aria-busy="false"] .m40-list'))
  const sent = requests.filter((req) => req.action === 'jobs' && req.op === 'create')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].text, output)
  const command = { action: 'jobs', session: sent[0].session, op: 'get', id: sent[0].id }
  for (let i = 0; i < 500; i++) {
    if ((await hub.request(command)).job.status === 'done') break
    await wait()
  }
  const { job } = await hub.request(command)
  assert.equal(job.status, 'done')
  await press('.ws-bar .m42-bell')
  await until(() => get('.m42-messages')?.textContent.includes('云端任务已交稿'))
  await click('查看详情', '.m42-actions button')
  assert.equal((await until(() => get('.m40-output'))).textContent, job.body)
  await click('转交多人协作')
  assert.equal((await until(() => get('.m41 textarea[rows="6"]'))).value, job.body)
  assert.ok(ui.btn('创建工作单').disabled)
  assert.ok(!requests.some((req) => req.action === 'collab' && req.op === 'create'))
  await hub.request({ action: 'logout', session: sent[0].session })
  ui.w.dispatchEvent(new ui.w.Event('focus'))
  await until(() => !get('.m41'))
  assert.ok(!get('[data-panel="41"]').textContent.includes('原路退回'))
  assert.ok(!JSON.stringify(ui.w.localStorage).includes(sent[0].session))
  await press('.ws-bar .m42-bell')
  assert.ok(!get('[data-panel="42"]').textContent.includes('云端任务已交稿'))
})
