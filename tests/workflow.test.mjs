import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { run, wait, html } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'
import { createWorkspace } from '../backend/dist/modules/tools/workspace.js'
import { verifyWorkflow } from '../backend/dist/generated/workflow-verification.js'

const [m, observe] = await Promise.all(['shared/domain/office/model.ts', 'frontend/modules/quality/application/traces.ts'].map((n) => load(n)))
test('M48–52 · the release self-check exercises all five modules and rejects an incorrect report', async () => {
  const messages = []
  const result = await verifyWorkflow({ log: (value) => messages.push(value) })
  assert.equal(result.score, 100)
  assert.equal(messages.length, 5)
  assert.match(result.text, /小林负责/)
  await assert.rejects(verifyWorkflow({ persist: async () => '余位合计 20。' }))
})
test('M48/51/52 · attached model receipts are counted once in their own step and absent from a redacted report', () => {
  const c = m.makeCompany('私人工作室', true)
  const events = [48, 51, 52].map((module, i) => ({
    id: 'step' + i,
    module,
    run: 'run' + i,
    step: '独立复核',
    start: 100 + i * 100,
    end: 160 + i * 100,
    status: i === 2 ? 'blocked' : 'done',
  }))
  const jobs = events.map((event, i) => ({
    id: 'bill' + i,
    target: event.run,
    kind: 'private',
    engine: 'model',
    name: 'private-model',
    owner: 'audit-id',
    status: 'done',
    created: event.start + 1,
    updated: event.end - 1,
    called: event.start + 2,
    usage: { input: 25, output: 5 },
    estimate: 30,
  }))
  c.duty = { ledger: { jobs: [...jobs, { ...jobs[1], actual: 25 }] } }
  const rows = observe.chains(c, events)
  assert.equal(rows.length, 3)
  assert.ok(rows.every((row) => row.accounting && row.points.length === 2))
  const { summary, traces } = JSON.parse(observe.safeReport(rows))
  assert.equal(summary.calls, 3)
  assert.equal(summary.blocked, 1)
  assert.equal(summary.input + summary.output, 90)
  assert.equal(summary.actual, 25)
  assert.equal(summary.estimated, 60)
  assert.doesNotMatch(JSON.stringify(traces), /private-model|run2|audit-id|bill1/)
  assert.equal(observe.measure(observe.chains(c, [])).calls, 3)
})
test('M49/50 · local routes reject a missing token, foreign host, foreign origin, oversized requests, and cloud access', async () => {
  for (const cfg of [cloudSettings({}), config({}, true)]) {
    const handle = createHandler(
      cfg,
      html,
      () => assert.fail('unexpected external call'),
      cfg.cloudOnly ? undefined : {},
    )
    for (const route of ['/api/workspace', '/api/dynamic']) {
      for (const [variant, expected] of [
        ['token', 403],
        ['host', 403],
        ['origin', 403],
        ['size', 413],
        ['malformed', 400],
      ]) {
        const headers = {
          'content-type': 'application/json',
          'x-consors': cfg.token,
          host: new URL(cfg.origin).host,
          origin: cfg.origin,
        }
        if (variant === 'token') delete headers['x-consors']
        if (variant === 'host') headers.host = 'another.invalid'
        if (variant === 'origin') headers.origin = 'https://another.invalid'
        const response = await handle(
          new Request(cfg.origin + route, {
            method: 'POST',
            headers,
            body: variant === 'size' ? 'X'.repeat(512 * 1024 + 1) : '{}',
          }),
        )
        assert.equal(
          response.status,
          variant === 'host' ? 403 : cfg.cloudOnly ? 404 : expected,
          route + ' ' + variant,
        )
      }
    }
  }
})
async function runOpenDay(t, service) {
  const calls = []
  const csv = '场次,展区,余位\n上午,主展厅,24\n下午,创意工坊,8'
  const origin = 'https://events.invalid'
  const dir = await mkdtemp(join(tmpdir(), 'consors-chain-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const workspace = createWorkspace({ directory: dir })
  const client = 'b'.repeat(48)
  const settings = config({}, true)
  const bridge = {
    client,
    html: gatewayPage(html, settings, true),
    async fetch(path, opts) {
      if (path === '/api/duty') return Response.json({})
      assert.equal(opts.headers['X-Consors'], settings.token)
      const data = JSON.parse(opts.body)
      if (path === '/api/dynamic') {
        if (data.action === 'status') return Response.json({ ready: true, origins: [origin] })
        if (data.action === 'close') return Response.json({ closed: true })
        assert.equal(data.action, 'open')
        assert.equal(data.site, origin + '/')
        assert.equal(data.confirmed, true)
        return Response.json({
          session: 'a'.repeat(48),
          origin,
          url: data.site,
          kind: 'web',
          title: '开放日场次',
          labels: [],
          text: csv,
        })
      }
      assert.equal(path, '/api/workspace')
      calls.push(data)
      return Response.json(await workspace(data, opts.signal))
    },
  }
  const ui = await run(t, undefined, service ? bridge : undefined)
  const get = (selector) => ui.d.querySelector(selector)
  const screen = () => get('.ws-body')?.textContent.slice(-510)
  async function until(read, what) {
    for (let i = 0; i < 240; i++) {
      const result = read()
      if (result) return result
      await wait()
    }
    assert.fail(what + ' ' + screen())
  }
  const button = (name) => ui.all('.ws-body button').find((el) => el.textContent.trim() === name)
  async function press(name) {
    const btn = await until(() => {
      const b = button(name)
      return b && !b.disabled && b
    }, name)
    btn.click()
    await wait()
  }
  async function approve(label, action) {
    const box = await until(() => get('[aria-label="' + label + '"]'), label)
    assert.ok(!box.checked && !box.disabled, label)
    assert.ok(button(action)?.disabled, action)
    box.click()
    await press(action)
  }
  await ui.click('经营工作台', 'nav button')
  const file = () => get('[aria-label="工作文件内容"]')?.value
  if (service) {
    await ui.click('动态浏览器', '[data-module]')
    for (const name of ['检查 Playwright', '预览访问', '确认操作一次', '转交工作区'])
      await press(name)
    await until(() => file() === csv, '转入原表')
  } else {
    await ui.click('持久工作区', '[data-module]')
    await until(() => file() !== undefined, '新建文本')
    await ui.fill('[aria-label="工作文件内容"]', csv)
  }
  await ui.fill('[aria-label="工作文件名"]', 'sessions.csv')
  assert.match(file(), /主展厅,24/)
  await press('保存并汇总')
  await until(() => file()?.includes('余位合计 32'), '保存汇总')
  await ui.fill(
    '[aria-label="补充交接说明"]',
    '小林负责周四前复核报名表。\n场地消防检查尚未确认，有延期风险。',
  )
  await press('转交模型决策')
  await approve('授权本次决策', '开始决策')
  await press('转交团队通信')
  await approve('授权团队通信', '开始协作通信')
  await press('转交质量评估')
  const input = get('[aria-label="核对原文"]').value
  assert.match(input, /小林负责/)
  assert.match(input, /延期风险/)
  assert.doesNotMatch(input, /〔第|主展厅,24|\.invalid/)
  assert.match(get('[aria-label="拟交付稿"]').value, /〔第 1 行〕/)
  await approve('授权本次评审', '开始评审')
  assert.ok(!button('下载交付稿'))
  await press('确认验收')
  await press('下载交付稿')
  const delivery = await ui.downloads.at(-1).blob.text()
  assert.match(delivery, /余位合计 32/)
  assert.match(delivery, /小林负责周四前复核报名表/)
  assert.match(delivery, /延期风险/)
  await press('查看执行链路')
  const expectedModules = service ? [48, 49, 50, 51, 52] : [48, 50, 51, 52]
  assert.match(get('.m47-focus')?.textContent ?? '', new RegExp(expectedModules.length + ' 条关联链路'))
  await press('导出脱敏报告')
  const raw = await ui.downloads.at(-1).blob.text()
  assert.doesNotMatch(
    raw,
    /小林|消防检查|延期风险|创意工坊|主展厅|余位合计|开放日|\.csv|report.md|\.invalid/,
  )
  const { traces, summary } = JSON.parse(raw)
  assert.equal(summary.calls, 0)
  assert.deepEqual(traces.map((x) => x.module).sort(), expectedModules)
  let record = traces.find((x) => x.module === 52)
  for (const expected of service ? [51, 48, 50, 49] : [51, 48, 50]) {
    record = traces.find((x) => x.index === record.parent)
    assert.equal(record?.module, expected)
  }
  if (service) {
    assert.equal(calls.filter((c) => c.command.action !== 'open').length, 1)
    assert.doesNotMatch(JSON.stringify(calls), /小林|消防检查|延期风险/)
    const reopened = await workspace({
      company: ui.company().id,
      client,
      command: { id: 'main', action: 'open' },
    })
    assert.ok(
      reopened.page.files.some((f) => f.name === 'report.md' && f.text.includes('余位合计 32')),
    )
  } else assert.deepEqual(calls, [])
}
test('M50 → 48 → 51 → 52 · standalone file, collaboration and human sign-off', (t) =>
  runOpenDay(t, false))
test('M49 → 50 → 48 → 51 → 52 · service page, SQLite reopen and exact redacted trace order', (t) =>
  runOpenDay(t, true))
