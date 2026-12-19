import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { config, gatewayPage, createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const client = 'c'.repeat(48)
async function until(read) {
  for (let i = 0; i < 100; i++) {
    if (read()) return
    await wait()
  }
  assert.fail('等候历史页面超时')
}

async function office(t, override) {
  const settings = config({}, true)
  const duty = openDuty({ path: ':memory:', settings })
  t.after(() => duty.close())
  const handle = createHandler(settings, html, () => assert.fail('不调用外部服务'), duty)
  const queries = []
  const ui = await run(t, undefined, {
    client,
    html: gatewayPage(html, settings, true),
    fetch: async (url, options) => {
      const data = JSON.parse(options.body)
      if (data.view === 'history') queries.push({ data, signal: options.signal })
      const response = override?.(data)
      if (response) return response
      return handle(
        new Request(settings.origin + url, {
          ...options,
          signal: undefined,
          headers: {
            ...options.headers,
            host: new URL(settings.origin).host,
            origin: settings.origin,
          },
        }),
      )
    },
  })
  await ui.click('秘书简报')
  const stop = (id) =>
    duty.request({
      client,
      company: ui.company().id,
      action: 'stop',
      id,
      view: 'receipt',
      ack: [id],
    })
  return { ...ui, queries, stop, rows: () => ui.all('article.duty-row') }
}

test('M5 秘书简报仅按需读取历史，不确认收件、写回公司或混入新回执', async (t) => {
  const ui = await office(t)
  const before = ui.company().duty
  for (let i = 1; i <= 21; i++) ui.stop('order' + i)
  assert.equal(ui.queries.length, 0)
  await ui.click('历史回执')
  await until(() => ui.rows().length === 20)
  assert.deepEqual(ui.queries[0].data, {
    client,
    company: ui.company().id,
    action: 'sync',
    view: 'history',
    limit: 20,
  })
  assert.match(ui.rows()[0].textContent, /已停止.*order21/)
  assert.ok(ui.btn('上一页').disabled)
  ui.stop('new')
  await ui.click('下一页')
  await until(() => ui.rows().length === 1)
  assert.match(ui.rows()[0].textContent, /order1$/)
  assert.equal(typeof ui.queries[1].data.cursor, 'string')
  assert.ok(ui.btn('下一页').disabled)
  await ui.click('上一页')
  await until(() => ui.rows().length === 20)
  assert.equal(ui.queries[2].data.cursor, undefined)
  await ui.click('刷新至首页')
  await until(() => ui.rows()[0]?.textContent.endsWith('new'))
  assert.deepEqual(ui.company().duty, before)
})

test('M5 历史查询撤销过期请求，处理空页、失效游标、旧服务和超限响应', async (t) => {
  const late = Promise.withResolvers()
  const closed = Promise.withResolvers()
  const job = { id: 'sample', kind: 'reply', status: 'done', updated: 99, actual: 0 }
  const pending = [
    late.promise,
    Response.json({ jobs: [], nextCursor: null }),
    Response.json({ jobs: [job], nextCursor: 'more' }),
    Response.json({ error: 'private detail' }, { status: 400 }),
    Response.json({ jobs: [job], limits: {} }),
    Response.json({ jobs: [{ ...job, message: 'x'.repeat(65536) }], nextCursor: null }),
    closed.promise,
  ]
  const ui = await office(t, (data) => data.view === 'history' && pending.shift())
  const text = () => ui.d.querySelector('dialog').textContent
  await ui.click('历史回执')
  assert.match(text(), /正在读取/)
  await ui.click('刷新至首页')
  await until(() => text().includes('暂无历史回执'))
  assert.ok(ui.queries[0].signal.aborted)
  late.resolve(Response.json({ jobs: [job], nextCursor: null }))
  await wait()
  assert.equal(ui.rows().length, 0)
  await ui.click('刷新至首页')
  await until(() => ui.rows().length === 1)
  assert.match(text(), /账单 \$0\.00/)
  await ui.click('下一页')
  await until(() => text().includes('翻页信息已失效'))
  assert.doesNotMatch(text(), /private detail/)
  await ui.click('刷新至首页')
  await until(() => text().includes('格式不匹配'))
  await ui.click('刷新至首页')
  await until(() => text().includes('暂时无法读取'))
  assert.equal(ui.rows().length, 0)
  await ui.click('刷新至首页')
  await ui.click('关闭', 'dialog button')
  assert.ok(ui.queries.at(-1).signal.aborted)
  closed.resolve(Response.json({ jobs: [job], nextCursor: null }))
  await wait()
  assert.equal(ui.rows().length, 0)
})

test('M5 简报仅挂载一页回执，原有额度优先和全账本费用统计均保留', async (t) => {
  const jobs = Array.from({ length: 23 }, (_, i) => ({
    id: 'work' + i,
    target: 'task',
    kind: 'private',
    owner: 'editor',
    engine: 'model',
    name: '模型' + i,
    created: 100,
    updated: 200 - i,
    ...(i === 22 ? { status: 'budget' } : { status: 'done', called: 101, actual: 1000000 }),
  }))
  const ui = await office(
    t,
    (data) =>
      data.action === 'sync' &&
      !data.view &&
      Response.json({
        jobs,
        limits: { '': { calls: 50, usd: null } },
        totals: { used: 22, held: 0, amount: 22000000, unknown: 0 },
        prices: null,
        version: 'test',
      }),
  )
  await until(() => ui.rows().length === 20)
  assert.match(ui.rows()[0].textContent, /等待额度/)
  await ui.click('下一页')
  assert.equal(ui.rows().length, 3)
  await ui.click('预算与用量')
  assert.equal(ui.rows().length, 20)
  assert.match(ui.d.querySelector('.duty-totals').textContent, /22 次.*\$22\.00/)
  await ui.click('下一页')
  assert.equal(ui.rows().length, 3)
  assert.match(ui.rows()[0].textContent, /work20/)
  assert.match(ui.d.querySelector('.duty-totals').textContent, /22 次.*\$22\.00/)
  assert.equal(ui.queries.length, 0)
})
