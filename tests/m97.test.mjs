import test from 'node:test'
import assert from 'node:assert/strict'
import { fillField } from './manual-input.mjs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { handleApps } from '../backend/dist/modules/tools/delivery.js'
import { sendOnce } from '../backend/dist/modules/tools/application/delivery.js'
import { load } from './load.mjs'

const env = {
  CONSORS_GRAPH_TEST_COMPANY: 'sample',
  CONSORS_GRAPH_TEST_ACCOUNT: 'sender@example.invalid',
  CONSORS_GRAPH_TEST_RECIPIENT: 'receiver@example.invalid',
  CONSORS_GRAPH_MAIL_TOKEN: 'fixture-mail-token',
  CONSORS_GRAPH_CALENDAR_TOKEN: 'fixture-calendar-token',
  CONSORS_GITHUB_REPO: 'sample/project',
  CONSORS_WECOM_WEBHOOK: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=fixture-chat-key',
  CONSORS_WECOM_GROUP: '临时测试群',
}
const mail = {
  app: 'outlook-mail', client: 'b'.repeat(48), company: 'sample',
  action: 'preview', text: '合成材料\n\n请复核明细。',
}
const event = { ...mail, app: 'outlook-event', day: '2028-02-29' }
async function fixture(t, reply) {
  const directory = await mkdtemp(join(tmpdir(), 'consors-m97-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const requests = []
  const transport = async (url, options) => {
    requests.push({ url, options })
    return reply(url, options)
  }
  const call = (data, settings = env, signal) => handleApps(data, signal, transport, settings, directory)
  const approve = async (data, settings = env) => {
    const { nonce } = await call(data, settings)
    return { ...data, action: 'run', nonce, confirmed: true }
  }
  return { call, approve, directory, requests }
}

test('M97 A165 · fixed mailbox, explicit single approval, no recipient override or credential spill', async (t) => {
  const { call, approve, requests, directory } = await fixture(t, () => new Response(null, { status: 202 }))
  for (const patch of [
    { company: 'other' }, { to: 'other@example.invalid' }, { url: 'https://other.invalid' },
    { day: event.day }, { text: '标题\n\n' + env.CONSORS_GRAPH_CALENDAR_TOKEN },
    { text: '单行' }, { text: '标题\n\n' + '文'.repeat(11000) },
  ]) await assert.rejects(call({ ...mail, ...patch }))
  await assert.rejects(call(mail, {}))
  await assert.rejects(call(mail, { ...env, CONSORS_GRAPH_TEST_RECIPIENT: 'a@example.invalid,b@example.invalid' }))
  const preview = await call(mail)
  assert.equal(preview.label, 'sender@example.invalid → receiver@example.invalid')
  assert.doesNotMatch(JSON.stringify(preview), /fixture-|合成材料/)
  for (const patch of [{ confirmed: false }, { client: 'a'.repeat(48) }, { text: mail.text + '改' }]) {
    const job = await approve(mail)
    await assert.rejects(call({ ...job, ...patch }), /授权失效/)
    await assert.rejects(call(job), /授权失效/)
  }
  await assert.rejects(call(await approve(mail), { ...env, CONSORS_GRAPH_MAIL_TOKEN: '' }))
  await assert.rejects(call(await approve(mail), { ...env, CONSORS_GRAPH_TEST_RECIPIENT: 'x@example.invalid' }))
  assert.equal(requests.length, 0)
  const job = await approve(mail)
  assert.equal((await call(job)).accepted, true)
  await assert.rejects(call(job), /授权失效/)
  const rotated = { ...env, CONSORS_GRAPH_MAIL_TOKEN: 'rotated-token' }
  await assert.rejects(call(await approve(mail, rotated), rotated), /未重复/)
  assert.equal(requests.length, 1)
  const [{ url, options }] = requests
  assert.equal(url, 'https://graph.microsoft.com/v1.0/users/sender%40example.invalid/sendMail')
  assert.equal(options.redirect, 'error')
  assert.equal(options.headers.Authorization, 'Bearer fixture-mail-token')
  assert.deepEqual(JSON.parse(options.body), { message: {
    subject: '合成材料', body: { contentType: 'Text', content: '请复核明细。' },
    toRecipients: [{ emailAddress: { address: 'receiver@example.invalid' } }],
  } })
  assert.doesNotMatch(await readFile(join(directory, 'apps.sqlite'), 'utf8'), /fixture-|合成材料|example.invalid/)
})

test('M97 A165 · 无效目标、日期、正文或失效配置也消耗当次确认', async (t) => {
  const { call, approve, requests } = await fixture(t, () => new Response(null, { status: 202 }))
  for (const [request, edit, settings] of [
    [mail, { to: 'other@example.invalid' }, env],
    [mail, { text: '无正文' }, env],
    [event, { day: '2027-02-29' }, env],
    [mail, {}, { ...env, CONSORS_GRAPH_MAIL_TOKEN: '' }],
    [mail, { company: 'other' }, env],
  ]) {
    const job = await approve(request)
    await assert.rejects(call({ ...job, ...edit }, settings))
    await assert.rejects(call(job), /授权失效/)
  }
  assert.equal(requests.length, 0)
  assert.equal((await call(await approve(mail))).accepted, true)
  assert.equal(requests.length, 1)
})

test('M97 A165 · UTC all-day event binds date, includes no invitations and checks transaction identity', async (t) => {
  let wrong = false
  const { call, approve, requests } = await fixture(t, (_, options) => Response.json({
    id: 'private-event-id', transactionId: wrong ? 'other' : JSON.parse(options.body).transactionId,
  }, { status: 201 }))
  await assert.rejects(call({ ...event, day: '2027-02-29' }))
  await assert.rejects(call({ ...await approve(event), day: '2028-03-01' }), /授权失效/)
  assert.match((await call(event)).label, /2028-02-29/)
  const result = await call(await approve(event))
  assert.equal(result.accepted, true)
  assert.doesNotMatch(JSON.stringify(result), /private-event-id/)
  const [{ url, options }] = requests
  const body = JSON.parse(options.body)
  assert.match(url, /\/events$/)
  assert.equal(options.headers.Authorization, 'Bearer fixture-calendar-token')
  assert.equal(body.start.dateTime, '2028-02-29T00:00:00')
  assert.equal(body.end.dateTime, '2028-03-01T00:00:00')
  assert.equal(body.start.timeZone, 'UTC')
  assert.equal(body.isAllDay, true)
  assert.equal(body.isReminderOn, false)
  assert.equal(body.attendees, undefined)
  assert.match(body.transactionId, /^[a-f0-9]{64}$/)
  wrong = true
  const other = { ...event, day: '2028-03-01' }
  await assert.rejects(call(await approve(other)), /未确认/)
  await assert.rejects(call(await approve(other)), /未确认/)
  assert.equal(requests.length, 2)
})

test('M97 A166 · adapter callbacks settle once, including late refusal after cancellation', async () => {
  const writes = []
  const repo = { reserve: () => ({ finish: (state) => writes.push(state) }) }
  const controller = new AbortController()
  const first = await sendOnce(repo, 'one', controller.signal, async (report) => {
    report('sent')
    report('sent')
    report('refused')
    throw Error('provider detail')
  })
  assert.equal(first.accepted, true)
  await assert.rejects(sendOnce(repo, 'two', controller.signal, async (report) => {
    controller.abort()
    report('refused')
  }), /平台未确认/)
  assert.deepEqual(writes, ['sent', 'unknown'])
})

test('M97 A166 · concurrent and reopened reservations block unknown outcomes even after token rotation', async (t) => {
  let complete
  const { requests, approve, call } = await fixture(t, () => new Promise((resolve) => { complete = resolve }))
  const controller = new AbortController()
  const pending = call(await approve(mail), env, controller.signal)
  await assert.rejects(call(await approve(mail)), /未确认/)
  controller.abort()
  await assert.rejects(pending, /未确认/)
  complete(new Response(null, { status: 403 }))
  const rotated = { ...env, CONSORS_GRAPH_MAIL_TOKEN: 'rotated' }
  await assert.rejects(call(await approve(mail, rotated), rotated), /未确认/)
  assert.equal(requests.length, 1)
})

test('M97 A166 · only explicit rejection permits a newly approved retry', async (t) => {
  let status = 403
  const { requests, approve, call } = await fixture(t, () => new Response('fixture-private', { status }))
  await assert.rejects(call(await approve(mail)), /明确拒绝/)
  status = 202
  await assert.rejects(call(await approve(mail)), /未确认/)
  await assert.rejects(call(await approve(mail)), /未确认/)
  assert.equal(requests.length, 2)
})

test('M97 A167 · repository reads remain minimal and corporate chat shares the duplicate barrier', async (t) => {
  const { requests, approve, call } = await fixture(t, (_, options) => options.method === 'GET'
    ? Response.json([{ state: 'open', number: 2, title: '审核', body: '不披露原文' }])
    : Response.json({ errcode: 0 }))
  const github = { ...mail, app: 'github', text: '' }
  const chat = { ...mail, app: 'wecom' }
  assert.deepEqual(await call(await approve(github)), { issues: [{ number: 2, title: '审核' }] })
  assert.equal(requests[0].options.body, undefined)
  assert.equal((await call(await approve(chat))).accepted, true)
  await assert.rejects(call(await approve(chat)), /未重复/)
  assert.equal(requests.length, 2)
})

test('M97 A167 · exported Word and Excel reopen for editing with formula-like input neutralized', async (t) => {
  const dom = new JSDOM('')
  globalThis.DOMParser = dom.window.DOMParser
  t.after(() => { delete globalThis.DOMParser; dom.window.close() })
  const { officeDraft } = await load('frontend/modules/tools/application/integrations.ts')
  const { importDesktopFile } = await load('frontend/modules/projects/application/desktopActions.ts')
  for (const format of ['docx', 'xlsx']) {
    const draft = { title: '合成材料', body: '项目\n复核' }
    const file = officeDraft(draft, format)
    assert.equal(file.name, '合成材料.' + format)
    assert.equal(importDesktopFile(file.name, file.bytes).text, draft.body)
    assert.throws(() => officeDraft({ ...draft, title: '../越界' }, format))
  }
  const sheet = officeDraft({ title: '审核', body: '项目\t=SUM(A1:A3)' }, 'xlsx')
  assert.equal(sheet.rows[1][2], "'=SUM(A1:A3)")
})

test('M97 A165 · the panel invalidates edited previews and separates Office downloads from a single approved send', async (t) => {
  const { requests, call } = await fixture(t, () => new Response(null, { status: 202 }))
  const code = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
        import { createRoot } from 'react-dom/client'
        import Panel from './frontend/modules/tools/views/IntegrationsPanel'
        createRoot(document.querySelector('main')).render(<Panel
          c={{ id: 'sample', tasks: [] }} seed={{name:'合成材料', text:'请复核明细。'}}
          duty={{}} canWrite={() => true}/>)
      `,
    },
    platform: 'browser', bundle: true, jsx: 'automatic', write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const dom = new JSDOM('<meta name="consors-duty" data-token="test"><main></main>', {
    url: 'http://127.0.0.1:4399/', runScripts: 'outside-only',
  })
  const w = dom.window
  const d = w.document
  t.after(() => w.close())
  w.TextEncoder = TextEncoder
  const downloads = []
  w.URL.createObjectURL = () => 'blob:local'
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () { downloads.push(this.download) }
  w.fetch = async (url, opts) => {
    assert.equal(url, '/api/apps')
    return Response.json(await call(JSON.parse(opts.body)))
  }
  w.eval(code.outputFiles[0].text)
  const button = (name) => [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const until = async (fn) => {
    for (let n = 0; n < 150; n++) {
      if (fn()) return
      await delay(15)
    }
    assert.fail(d.body.textContent)
  }
  const click = async (name) => {
    await until(() => button(name) && !button(name).disabled)
    button(name).click()
    await delay(10)
  }
  await click('Word')
  await click('预览 Word')
  await click('下载 Word')
  assert.deepEqual(downloads, ['合成材料.docx'])
  await click('Outlook 邮件')
  assert.ok(button('Outlook 日历'))
  assert.match(d.body.textContent, /测试账号/)
  await click('核对邮箱和邮件')
  await until(() => button('确认发送邮件'))
  assert.equal(button('确认发送邮件').disabled, true)
  assert.match(d.body.textContent, /receiver@example.invalid/)
  assert.equal(button('载入示例'), undefined)
  await fillField(d.querySelector('input[placeholder="本次交付的主题"]'), '更新后的主题')
  assert.equal(button('确认发送邮件'), undefined)
  await click('核对邮箱和邮件')
  await until(() => button('确认发送邮件'))
  assert.equal(requests.length, 0)
  d.querySelector('[type=checkbox]').click()
  await click('确认发送邮件')
  await until(() => d.querySelector('[role=status]')?.textContent.includes('已受理邮件'))
  assert.equal(requests.length, 1)
  assert.doesNotMatch(d.body.textContent, /fixture-mail-token/)
})
