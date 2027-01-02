import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { handleApps } from '../backend/dist/modules/tools/delivery.js'
import { load } from './load.mjs'

const { officeTool, checkSandbox, sandboxGrants } =
  await load('frontend/modules/employees/application/companyOffice.ts')
const { makeCompany } = await load('shared/domain/office/model.ts')

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'consors-office-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const c = makeCompany('合成公司', false)
  let client = 'c'.repeat(48)
  const signal = new AbortController().signal
  const env = {
    CONSORS_WECOM_WEBHOOK: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test-placeholder',
    CONSORS_WECOM_GROUP: '合成测试群',
  }
  const calls = []
  const downloads = []
  const state = { ready: false, unknown: false, refused: false }
  function replace(key, value) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    })
  }
  replace('localStorage', { getItem: () => client })
  replace('document', {
    querySelector: () => ({ dataset: { token: 'synthetic' } }),
    createElement: () => ({ click() { downloads.push(this.download) }, remove() {} }),
  })
  replace('fetch', async (path, options) => {
    const request = JSON.parse(options.body)
    if (path === '/api/dynamic' || path === '/api/runtime') {
      assert.equal(request.action, 'status')
      return Response.json({ ready: state.ready, origins: ['https://example.invalid'] })
    }
    assert.equal(path, '/api/apps')
    try {
      return Response.json(await handleApps(request, options.signal, async (_, data) => {
        calls.push(JSON.parse(data.body))
        if (state.unknown) throw Error('未确认')
        return Response.json({ errcode: state.refused ? 1 : 0 })
      }, env, directory))
    } catch (e) {
      return Response.json({ error: e.message }, { status: 400 })
    }
  })
  return {
    c, calls, env, signal, state, directory, downloads,
    changeClient() { client = 'e'.repeat(48) },
    prepare: (args, resolve) => officeTool(c, 'office_deliver', args, signal, resolve),
    receipts: async (company = c) => (await officeTool(company, 'office_receipts', {}, signal)).observation.receipts,
  }
}

test('M108 真实应用目录按配置和浏览器容器状态裁剪，沙箱只授权本人和本单', async t => {
  const { c, env, signal, state, calls } = await fixture(t)
  const status = async () => (await officeTool(c, 'office_catalog', {}, signal)).observation
  assert.deepEqual((await status()).apps, ['wecom'])
  assert.deepEqual((await status()).sandbox, [])
  assert.doesNotMatch(JSON.stringify(await status()), /test-placeholder|合成测试群|example.invalid/)
  await assert.rejects(checkSandbox(c.id, ['desktop_text'], signal), /沙箱/)
  env.CONSORS_EMPLOYEE_SANDBOX = '1'
  assert.deepEqual((await status()).sandbox, ['desktop_text'])
  state.ready = true
  const names = (await status()).sandbox
  assert.deepEqual(names, ['desktop_text', 'browse_public', 'workspace_stats'])
  await checkSandbox(c.id, names, signal)
  const grants = sandboxGrants('owner1', names)
  assert.ok(grants.every(g => g.kind === 'mcp' && g.id === 'mcp:' + g.item.id))
  assert.deepEqual(grants[0].owners, ['owner1'])
  assert.throws(() => sandboxGrants('owner1', ['unavailable']))
  assert.equal(calls.length, 0)
})

test('M108 生成办公文件，拒绝替换原文、回退版本或移动收件人', async t => {
  const { c, prepare, env, signal, calls, downloads } = await fixture(t)
  const args = { app: 'wecom', title: '通知', body: '只发送确认的合成材料' }
  const proposal = await prepare(args)
  assert.match(proposal.preview.join(' '), /合成测试群/)
  assert.doesNotMatch(JSON.stringify(proposal.observation), /合成材料|合成测试群|test-placeholder/)
  args.body = '替换原文'
  await assert.rejects(proposal.execute(signal), /变化/)
  const newPlan = await prepare(args)
  env.CONSORS_WECOM_GROUP = '变更群'
  await assert.rejects(newPlan.execute(signal), /授权失效/)
  const work = { title: '合成交付', body: '已验收内容', version: 'v2' }
  const revision = await prepare({ app: 'wecom', workId: 'work1' }, async () => work)
  work.version = 'v1'
  await assert.rejects(revision.execute(signal), /变化/)
  assert.equal(calls.length, 0)
  await assert.rejects(prepare({ ...args, to: 'reader@example.invalid' }), /收件人/)
  c.tasks.push({ id: 'demo', round: 1, title: '本地文件', state: 'done', work: { body: '保留字样' } })
  c.m18 = {files:[{id:'draft',versions:[{title:'方案',content:{kind:'docx',text:'保留字样'}}]}]}
  const { sources } = (await officeTool(c, 'office_catalog', {}, signal)).observation
  assert.equal(sources[0].id, undefined)
  assert.deepEqual(sources[1], {id:'draft',version:'1',source:'file/draft/1',title:'方案'})
  assert.doesNotMatch(JSON.stringify(sources), /保留字样/)
  const file = await prepare({ app: 'docx', source: sources[0].source })
  const timer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    const task = timer(fn, ms, ...args)
    if (ms === 10000) task.unref()
    return task
  })
  await file.execute(signal)
  assert.deepEqual(downloads, ['本地文件.docx'])
  const stale = await prepare({ app: 'xlsx', source: sources[0].source })
  c.tasks[0].round++
  await assert.rejects(stale.execute(signal), /变化/)
  assert.deepEqual(downloads, ['本地文件.docx'])
})

test('M108 企业发送逐次确认，未知回执持久阻止重发，历史按客户端和公司隔离', async t => {
  const { calls, signal, state, prepare, receipts, changeClient, directory } = await fixture(t)
  const args = { app: 'wecom', title: '合成资料', body: '请核对第一项' }
  const proposal = await prepare(args)
  assert.equal(calls.length, 0)
  assert.match(await proposal.execute(signal), /已受理/)
  await assert.rejects(proposal.execute(signal), /已处理/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].text.content, '合成资料\n\n请核对第一项')
  state.unknown = true
  const changed = { ...args, body: '请核对第二项' }
  await assert.rejects((await prepare(changed)).execute(signal), /未确认/)
  await assert.rejects((await prepare(changed)).execute(signal), /未确认/)
  assert.equal(calls.length, 2)
  const rows = await receipts()
  assert.deepEqual(rows.map(r => r.state).sort(), ['sent', 'unknown'])
  assert.doesNotMatch(JSON.stringify(rows), /合成资料|请核对|合成测试群|test-placeholder/)
  assert.deepEqual(await receipts(makeCompany('另一公司', false)), [])
  changeClient()
  assert.deepEqual(await receipts(), [])
  assert.doesNotMatch(await readFile(join(directory, 'apps.sqlite'), 'utf8'), /合成资料|请核对|合成测试群|test-placeholder/)
})

test('M108 旧库回执不猜测归属，原未知记录仍阻止重发，明确拒绝才可重新授权', async t => {
  const { state, calls, directory, signal, prepare, receipts } = await fixture(t)
  const args = { app: 'wecom', title: '历史通知', body: '合成条目' }
  state.unknown = true
  await assert.rejects((await prepare(args)).execute(signal), /未确认/)
  const path = join(directory, 'apps.sqlite')
  const legacy = new DatabaseSync(path)
  try {
    // Keep the actual digest occupying the legacy table.
    legacy.exec('DROP TABLE delivery_scope')
  } finally {
    legacy.close()
  }
  assert.deepEqual(await receipts(), [])
  const check = new DatabaseSync(path, { readOnly: true })
  try {
    assert.equal(check.prepare("SELECT 1 FROM sqlite_schema WHERE name='delivery_scope'").get(), undefined)
  } finally {
    check.close()
  }
  state.unknown = false
  await assert.rejects((await prepare(args)).execute(signal), /未确认/)
  assert.equal(calls.length, 1)
  state.refused = true
  const next = { ...args, body: '新通知' }
  await assert.rejects((await prepare(next)).execute(signal), /拒绝/)
  assert.deepEqual(await receipts(), [])
  state.refused = false
  assert.match(await (await prepare(next)).execute(signal), /已受理/)
  assert.equal(calls.length, 3)
  assert.deepEqual((await receipts()).map(row => row.state), ['sent'])
})
