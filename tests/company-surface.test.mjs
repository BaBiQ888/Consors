import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'

const { makeCompany } = await load('shared/domain/office/model.ts')
const { moduleDestinations } = await load('frontend/app/workbench/destinations.ts')
const nav = 'nav[aria-label="主导航"] button'
const home = ['办公室', '对话', '工作', '成果']
const labels = ui => ui.all(nav).map(button => button.textContent.trim())

test('M110 总经理手动交付只带入本次要求，员工原稿保留，切换公司清空人选', async t => {
  const a = makeCompany('合成工作室', true)
  const b = makeCompany('另一家公司', true)
  const ui = await run(t, { active: a.id, companies: [a, b] })
  const lead = a.staff[2]
  const owner = '.ca-manager select'
  const request = '列出周五的行动项'
  await ui.click('查看' + lead.name)
  await ui.click('交代工作', '.staff-views button')
  await ui.fill('#employee-goal', '保留原有草稿')
  await ui.click('和总经理聊天', '.pins button')
  await ui.click('交代工作', '.manager-chat button')
  assert.equal(ui.d.activeElement.id, 'company-request')
  assert.equal(ui.btn('填写交付单').disabled, true)
  await ui.fill(owner, lead.id)
  await ui.fill('#company-request', request)
  await ui.click('填写交付单')
  assert.equal(ui.d.querySelector('[aria-label="私聊员工"]').value, lead.id)
  assert.equal(ui.d.querySelector('[aria-label="工作要求"]').value, request)
  assert.equal(ui.d.querySelector('[aria-label="参考资料"]').value, '')
  assert.equal(ui.d.querySelector('.grant input').checked, false)
  assert.equal(ui.company().tasks.length, 0)
  await ui.fill('[aria-label="参考资料"]', '周五由小林准备活动清单。周六由小秋布置会场。')
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  await wait()
  assert.equal(ui.company().tasks[0].owner, lead.id)
  assert.equal(ui.company().tasks[0].state, 'review')
  await ui.click('查看' + lead.name)
  assert.equal(ui.d.querySelector('#employee-goal').value, '保留原有草稿')
  ui.d.querySelector('.brand').click()
  await wait()
  ui.all('.company')[1].click()
  await wait()
  await ui.click('对话', nav)
  assert.match(ui.d.querySelector('.manager-panel').getAttribute('aria-label'), /另一家公司/)
  assert.equal(ui.d.querySelector(owner).value, '')
  assert.equal(ui.d.querySelector('#company-request').value, '')
  assert.deepEqual(ui.all(owner + ' option').map(o => o.value), ['', ...b.staff.map(s => s.id)])
  assert.equal(ui.company().tasks.length, 0)
})

test('M110 空公司仅展示四个日常入口，离线可回退，键盘关闭高级管理', async t => {
  const c = makeCompany('合成工作室', false)
  const ui = await run(t, { active: c.id, companies: [c] })
  assert.deepEqual(labels(ui), home)
  assert.equal(ui.d.querySelector('.company-manual').open, false)
  const more = ui.d.querySelector('.company-more')
  assert.equal(more.open, false)
  assert.ok(ui.btn('创建部门').closest('.company-manual'))
  await ui.click('对话', nav)
  assert.ok(ui.d.querySelector('#company-request'))
  assert.equal(ui.btn('发送', '.company-assistant button').disabled, true)
  await ui.click('关闭', '.manager-panel button')
  await ui.click('工作', nav)
  assert.ok(ui.d.querySelector('.company-work'))
  assert.equal(ui.d.querySelector('.ws-menu'), null)
  await ui.click('关闭工作台')
  await ui.click('成果', nav)
  assert.ok(ui.d.querySelector('.file-center'))
  assert.equal(ui.d.querySelector('.company-results'), null)
  more.querySelector('summary').click()
  assert.equal(more.open, true)
  ui.w.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  assert.equal(more.open, false)
  more.querySelector('summary').click()
  await ui.click('切换到完整界面')
  assert.ok(labels(ui).includes('员工'))
  assert.ok(ui.d.querySelector('.stats'))
  await ui.click('切换到精简界面')
  assert.deepEqual(labels(ui), home)
  assert.equal(ui.company().staff.length, 0)
})

test('M110 每个注册模块有唯一去向，原工作台可从高级菜单打开', async t => {
  const ui = await run(t)
  const more = ui.d.querySelector('.company-more')
  more.querySelector('summary').click()
  await ui.click('经营工作台', '.company-shortcuts button')
  assert.equal(more.open, false)
  const entries = ui.all('.ws-menu [data-module]').map(el => ({
    id: Number(el.dataset.module), access: el.dataset.access,
  }))
  const byId = moduleDestinations(entries)
  assert.equal(entries.length, byId.size)
  assert.equal(byId.get(33), 'connection')
  assert.equal(byId.get(76), 'work')
  assert.equal(byId.get(17), 'assistant')
  assert.equal(byId.get(68), 'service')
  assert.equal(byId.get(62), 'advanced')
  assert.ok(entries.every(e => e.access === byId.get(e.id)))
  assert.throws(() => moduleDestinations([...entries, { id: 999 }]), /清单/)
  assert.throws(() => moduleDestinations(entries.slice(1)), /清单/)
})

test('M110 已有公司可直接核对异常与交稿，保留原单号，拒绝把子单和费用当交付', async t => {
  const c = makeCompany('合成工作室', true)
  const settings = config({}, true)
  const duty = openDuty({ path: ':memory:', settings, transport: assert.fail })
  t.after(() => duty.close())
  const row = {
    source: 'harness', kind: 'harness', id: 'parent', root: 'parent', owner: c.staff[0].id,
    label: '合成交稿', state: 'done', step: '待验收', reason: '', next: '', updated: 1730000000000,
  }
  const ui = await run(t, { active: c.id, companies: [c] }, {
    client: 'c'.repeat(48), html: gatewayPage(html, settings, true),
    async fetch(url, opts) {
      const body = JSON.parse(opts.body)
      if (url === '/api/duty') return Response.json(duty.request(body))
      assert.equal(url, '/api/harness')
      assert.equal(body.company, c.id)
      assert.equal(body.op, 'workStatus')
      return Response.json({
        version: 1, revision: 'a'.repeat(64), more: false, nextCursor: null,
        items: [
          row,
          { ...row, id: 'child', label: '仅子单' },
          { ...row, source: 'duty', label: '仅回执', kind: 'private' },
          { ...row, id: 'problem', root: 'problem', state: 'uncertain', step: '待核对', reason: '结果未知' },
        ],
      })
    },
  })
  assert.deepEqual(labels(ui), home)
  assert.ok(ui.btn('连接公司模型', '.company-home button'))
  await ui.click('工作', nav)
  await wait()
  assert.match(ui.d.querySelector('.hr-status').textContent, /结果未知/)
  await ui.click('关闭工作台')
  await ui.click('成果', nav)
  await wait()
  const outputs = ui.d.querySelector('.company-results')
  assert.match(outputs.textContent, /合成交稿/)
  assert.doesNotMatch(outputs.textContent, /仅子单|仅回执|结果未知/)
  assert.equal(outputs.querySelectorAll('.task-row').length, 1)
})
