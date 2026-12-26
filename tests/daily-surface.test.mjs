import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'

const { firstSave } = await load('shared/domain/office/model.ts')
const nav = 'nav[aria-label="主导航"] button'
const revision = 'a'.repeat(64)
async function until(check) {
  for (let n = 0; n < 90; n++) {
    if (check()) return
    await wait()
  }
  assert.fail('未显示预期状态')
}
const sheet = (items, nextCursor = null) => ({
  version: 1, revision, items, more: !!nextCursor, nextCursor,
})
async function office(t, read) {
  const save = firstSave()
  const settings = config({ CONSORS_MODEL: 'test-only' })
  const duty = openDuty({ path: ':memory:', settings, transport: assert.fail })
  t.after(() => duty.close())
  const [person] = save.companies[0].staff
  const row = {
    source: 'harness', kind: 'harness', owner: person.id, label: '邀请函',
    id: 'draft', root: 'draft', state: 'done', delivery: 'pending', step: '已交稿，待验收',
    next: '查看稿件', updated: 1730000000000, reason: '',
  }
  return run(t, save, {
    client: 'c'.repeat(48), html: gatewayPage(html, settings, true, false, false, true),
    async fetch(path, opts) {
      const body = JSON.parse(opts.body)
      if (path === '/api/duty') {
        assert.equal(body.action, 'sync')
        return Response.json(duty.request(body))
      }
      assert.equal(path, '/api/harness')
      assert.equal(body.op, 'workStatus')
      assert.equal(body.company, save.active)
      return Response.json(read(body, row))
    },
  })
}

test('M117 默认让出办公室，展开名单、聊天转任务和查看档案均不派工', async t => {
  const ui = await run(t)
  assert.ok(ui.d.querySelector('.daily-home.closed'))
  await ui.click('展开侧栏')
  assert.ok(ui.d.querySelector('.daily-home:not(.closed)'))
  assert.equal(ui.d.querySelector('.company-roster').open, false)
  assert.doesNotMatch(ui.d.querySelector('.company-roster').textContent, /执行型/)
  ui.d.querySelector('.company-roster summary').click()
  ui.d.querySelector('.company-roster .row').click()
  await wait()
  assert.ok(ui.d.querySelector('.employee-panel #employee-message'))
  assert.equal(ui.all('aside').length, 0)
  assert.ok(ui.d.querySelector('[aria-label="在此浏览器保留聊天"]').closest('details:not([open])'))
  await ui.fill('#employee-message', '明天给我邀请函')
  await ui.click('用这段话起草任务')
  assert.equal(ui.d.querySelector('#employee-goal').value, '明天给我邀请函')
  await ui.fill('#employee-goal', '保留这份任务草稿')
  await ui.click('聊天', '.staff-views button')
  assert.equal(ui.d.querySelector('#employee-message').value, '明天给我邀请函')
  assert.doesNotMatch(ui.d.querySelector('.staff-chat').textContent, /用这段话起草任务/)
  const panel = ui.d.querySelector('.employee-panel')
  await ui.click('档案', '.staff-views button')
  assert.equal(ui.all('aside').length, 0)
  assert.match(panel.querySelector('.office-more').textContent, /执行型/)
  await ui.click('历史', '.staff-views button')
  assert.equal(ui.d.querySelector('.employee-panel'), panel)
  assert.equal(ui.all('aside').length, 0)
  await ui.click('交代工作', '.staff-views button')
  assert.equal(ui.d.querySelector('#employee-goal').value, '保留这份任务草稿')
  assert.equal(ui.company().tasks.length, 0)
})

test('M117 空成果仅一条提示，总经理小窗精简提示，附件不需展开凭据', async t => {
  const ui = await office(t, () => sheet([]))
  await ui.click('成果', nav)
  await until(() => ui.d.querySelector('.file-center p'))
  assert.equal(ui.all('.file-center input, .file-center select').length, 0)
  assert.equal(ui.all('.company-results p').length, 1)
  await ui.click('对话', nav)
  assert.equal(ui.d.querySelector('dialog, .ca-example'), null)
  assert.equal(ui.d.querySelector('.manager-panel').dataset.side, 'below')
  assert.equal(ui.d.querySelector('.ca-options input[type="password"]').closest('details').open, false)
  assert.equal(ui.btn('添加附件').closest('details'), null)
  await ui.click('关闭', '.manager-panel button')
  await ui.click('对话', nav)
  assert.equal(ui.d.querySelector('.ca-example'), null)
  await ui.click('关闭', '.manager-panel button')
  await ui.click('工作', nav)
  await until(() => ui.d.querySelector('.daily-status')?.textContent.includes('暂无工作记录'))
  assert.doesNotMatch(ui.d.querySelector('.ws-body').textContent, /服务端|刷新首屏|第 1 页|0 项|项目与任务/)
})

test('M117 待办展开侧栏，验收与执行分组，读取失败不放行旧单且可恢复', async t => {
  let fail = false
  const ui = await office(t, (body, row) => {
    if (body.attention) return sheet([row])
    if (fail) return sheet([{ ...row, delivery: 'unknown' }])
    const { delivery, ...other } = row
    return sheet([{ ...other, id: 'work', root: 'work', state: 'running', step: '撰写中' }, row])
  })
  await until(() => ui.d.querySelector('.daily-home:not(.closed) .company-home .task-row'))
  await ui.click('工作', nav)
  await until(() => ui.all('.daily-status li').length === 2)
  assert.deepEqual(ui.all('.daily-status h3').map(n => n.textContent), ['需要你处理', '进行中'])
  assert.doesNotMatch(ui.d.querySelector('.daily-status').textContent, /技术详情|自动刷新|手动刷新|第 1 页/)
  fail = true
  await ui.click('刷新工作')
  await until(() => ui.d.querySelector('.daily-status [role=alert]'))
  assert.equal(ui.btn('查看并验收').disabled, true)
  fail = false
  await ui.click('重试', '.daily-status button')
  await until(() => !ui.btn('查看并验收').disabled)
  assert.equal(ui.d.querySelector('.daily-status [role=alert]'), null)
})

test('M117 成果跨页不误报空库，搜索保留，费用、分项及无稿根单不入列', async t => {
  const ui = await office(t, (body, row) => {
    if (body.attention) return sheet([])
    if (body.cursor) return sheet([row])
    const { delivery, ...other } = row
    return sheet([
      { ...other, source: 'duty', label: '回执' },
      { ...other, id: 'part', label: '同事回复' },
      { ...row, delivery: 'none', label: '仅完成执行', step: '执行已结束' },
    ], 'older')
  })
  await ui.click('成果', nav)
  await until(() => ui.d.querySelector('.result-tools')?.textContent.includes('下一页交稿'))
  assert.equal(ui.all('.file-center p, .file-center .shelf-row').length, 0)
  await ui.click('下一页交稿')
  await until(() => ui.all('.file-center .shelf-row').length === 1)
  await ui.fill('[aria-label="搜索文件"]', '不存在')
  assert.equal(ui.all('.file-center .shelf-row').length, 0)
  assert.match(ui.d.querySelector('.file-center').textContent, /没有匹配/)
  await ui.fill('[aria-label="搜索文件"]', '小满')
  await ui.fill('[aria-label="文件状态"]', '待验收')
  assert.match(ui.d.querySelector('.file-center .shelf-row').textContent, /邀请函/)
  await ui.click('刷新成果')
  assert.equal(ui.d.querySelector('[aria-label="搜索文件"]').value, '小满')
})
