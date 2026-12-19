import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { run, wait, html } from './browser-fixture.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { load } from './load.mjs'

const [model, project, hr, snapshots] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/collaboration/project.ts', 'shared/domain/office/talent.ts', 'frontend/modules/platform/application/cloud.ts'].map((k) => load(k)),
)
test('M28–M32 · the release discloses offline limits and offers the five working entry points', async (t) => {
  const ui = await run(t)
  const version = JSON.parse(await readFile('package.json', 'utf8')).version
  await ui.click('经营工作台', 'nav button')
  const details = ui.d.querySelector('details.ws-services')
  assert.match(details.textContent, /离线版/)
  assert.ok(details.textContent.includes(version))
  details.querySelector('summary').click()
  await wait()
  assert.ok(details.open)
  await ui.click('打开版本备份', '.ws-services button')
  await ui.click('保存本页版本', 'dialog[aria-label="版本备份"] button')
  assert.match(ui.d.querySelector('dialog[aria-label="版本备份"]').textContent, /恢复为副本/)
  await ui.click('关闭', 'dialog[aria-label="版本备份"] button')
  for (const [title, id] of [
    ['后台协作', 13],
    ['模型验收', 30],
    ['跨设备同步', 22],
    ['工具与应用', 14],
  ]) {
    if (!ui.d.querySelector('.ws-services').open) ui.d.querySelector('.ws-services summary').click()
    await ui.click('打开' + title, '.ws-services button')
    assert.equal(ui.d.querySelector('.ws-body').dataset.panel, String(id))
    await ui.click('自主经营', '[data-module]')
  }
  assert.equal(ui.company().tasks.length, 0)
})
test('M29 + M28/31 · reserve background members even during a pause, never transfer live requests', () => {
  const c = model.makeCompany('交接团队', true),
    member = c.staff[2].id
  for (const status of ['running', 'budget', 'interrupted']) {
    c.duty = {
      pending: [],
      ack: [],
      ledger: {
        jobs: [],
        teams: [{ id: 'turn12345', members: [member], goal: '内部草稿不外传', status }],
      },
    }
    assert.equal(project.occupation(c, member), '团队协作中')
    assert.equal(project.reserved(c, member).teamRun, true)
    assert.throws(() => model.addTask(c, member, '并行任务', Date.now()), /完成或取消/)
    assert.ok(hr.blockers(c, member).some((x) => x.includes('后台团队协作')))
    const { raw } = snapshots.prepareSnapshot(c)
    assert.doesNotMatch(raw, /turn12345|内部草稿不外传/)
    assert.equal(model.restore(raw, []).duty, undefined)
  }
  delete c.duty.ledger.teams
  assert.equal(project.occupation(c, member), '')
  assert.equal(hr.blockers(c, member).length, 0)
  model.addTask(c, member, '正常派单', Date.now())
  assert.equal(c.tasks.length, 1)
})
test('M30–M32 · the runtime advertises only active local capabilities and omits secrets', () => {
  const cfg = {
    ...config({ CONSORS_API_KEY: 'single-use-fixture', CONSORS_MODEL: 'private-model' }),
    localAdapters: true,
  }
  const home = gatewayPage(html, cfg, true, true).split('</head>')[0]
  assert.match(home, /<meta name="consors-local-tools"/)
  assert.match(home, /<meta name="consors-gateway"/)
  assert.ok(!home.includes('single-use-fixture'))
  const cloud = gatewayPage(html, config({}, true), false, true).split('</head>')[0]
  assert.match(cloud, /<meta name="consors-cloud"/)
  assert.doesNotMatch(cloud, /<meta name="consors-(?:local-tools|gateway|duty)"/)
})
