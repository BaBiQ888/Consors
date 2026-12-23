import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillField } from './manual-input.mjs'
import { createHmac } from 'node:crypto'
import { readFile, mkdtemp, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { handleApps } from '../backend/dist/modules/tools/delivery.js'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { load } from './load.mjs'

const m = await load('frontend/modules/tools/application/integrations.ts')
const env = {
  CONSORS_GITHUB_REPO: 'company/project',
  CONSORS_GITHUB_TOKEN: 'example-readonly-token',
  CONSORS_FEISHU_WEBHOOK: 'https://open.feishu.cn/open-apis/bot/v2/hook/example-hook-id',
  CONSORS_FEISHU_GROUP: '发布评审群',
  CONSORS_FEISHU_SECRET: 'testing-signature',
  CONSORS_WECOM_WEBHOOK: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=example-wecom-key',
  CONSORS_WECOM_GROUP: '运营评审群',
}
const secret = /example-hook-id|example-readonly-token|testing-signature|example-wecom-key/
const query = (app, text = '发布审核\n\n请核对风险。') => ({
  app,
  action: 'preview',
  client: 'c'.repeat(48),
  company: 'company1',
  text: app === 'github' ? '' : text,
})

async function fixture(t, respond) {
  const directory = await mkdtemp(join(tmpdir(), 'consors-m37-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const calls = []
  const transport = async (...args) => {
    calls.push(args)
    return respond(...args)
  }
  const call = (data, settings = env, signal) =>
    handleApps(data, signal, transport, settings, directory)
  const prepare = async (data) => {
    const preview = await call(data)
    assert.doesNotMatch(JSON.stringify(preview), secret)
    assert.ok(!Object.hasOwn(preview, 'text'))
    return { ...data, action: 'run', confirmed: true, nonce: preview.nonce }
  }
  return { directory, calls, call, prepare }
}

test('M37 · UTF-8 EML drafts preserve subject and long lines without injectable headers', () => {
  const draft = { title: '云笺合并🐦'.repeat(22), body: 'a\nb\r\nc\r中文🐦'.repeat(6000) }
  const email = m.mailDraft(draft, 'team@example.org')
  const [headers, body] = email.split('\r\n\r\n')
  assert.match(headers, /X-Unsent: 1\r\nTo: team@example.org\r\nSubject:/)
  const title = [...headers.matchAll(/=\?UTF-8\?B\?(.*?)\?=/g)]
    .map((row) => Buffer.from(row[1], 'base64').toString('utf8'))
    .join('')
  assert.equal(title, draft.title)
  assert.ok(body.split('\r\n').every((line) => line.length <= 76))
  assert.equal(Buffer.from(body, 'base64').toString(), draft.body.replace(/\r\n?|\n/g, '\r\n'))
  assert.throws(() => m.mailDraft({ ...draft, title: 'ok\r\nBcc: a@b.com' }))
  assert.throws(() => m.mailDraft(draft, 'ok@example.org\r\nBcc: a@b.org'))
  assert.throws(() => m.mailDraft(draft, 'a@b.org,c@d.org'))
  assert.doesNotMatch(m.mailDraft(m.sample), /\r\nTo:/)
})

test('M37 · all-day calendar preserves UTF-8 boundaries and escapes attendees and alarms as text', () => {
  const title = '审阅,测试;'.repeat(22)
  const body = '📄'.repeat(200) + '\nATTENDEE:mailto:example@example.org\r\nBEGIN:VALARM'
  const file = m.calendarDraft({ title, body }, '2028-02-29')
  assert.equal(m.byteCount(body), Buffer.byteLength(body))
  assert.ok(file.split('\r\n').every((line) => Buffer.byteLength(line) <= 75))
  assert.match(file, /DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301/)
  assert.ok(file.replaceAll('\r\n ', '').includes('📄'.repeat(200)))
  assert.doesNotMatch(file, /\r\n(ATTENDEE|BEGIN:VALARM|ORGANIZER)/)
  assert.throws(() => m.calendarDraft(m.sample, '2027-02-29'))
  assert.throws(() => m.calendarDraft(m.sample, '2027-03-01\nBEGIN:VALARM'))
})

test('M37 · GitHub queries a fixed repository once, discards pull requests, bodies and untrusted URLs', async (t) => {
  const { calls, call, prepare } = await fixture(t, () =>
    Response.json([
      {
        number: 1,
        title: '评审',
        body: '隐藏原文',
        state: 'open',
        html_url: 'https://outside.invalid',
      },
      { number: 2, title: 'PR', pull_request: {} },
    ]),
  )
  const data = query('github')
  await assert.rejects(call({ ...data, text: '不能携带资料' }))
  await assert.rejects(call(data, { ...env, CONSORS_GITHUB_REPO: 'user/..' }))
  const job = await prepare(data)
  assert.equal(calls.length, 0)
  assert.deepEqual(await call(job), { issues: [{ number: 1, title: '评审' }] })
  await assert.rejects(call(job), /授权失效/)
  assert.equal(calls.length, 1)
  const [url, opts] = calls[0]
  assert.equal(
    url,
    'https://api.github.com/repos/company/project/issues?state=open&sort=updated&direction=desc&per_page=20',
  )
  assert.equal(opts.method, 'GET')
  assert.equal(opts.headers.Authorization, 'Bearer example-readonly-token')
  assert.equal(opts.redirect, 'error')
  assert.equal(opts.body, undefined)
  const publicEnv = { ...env, CONSORS_GITHUB_TOKEN: '' }
  const { nonce } = await call(data, publicEnv)
  await call({ ...job, nonce }, publicEnv)
  assert.equal(calls[1][1].headers.Authorization, undefined)
})

test('M37 · reject stale authorizations, injected destinations, extra fields, oversized messages and mentions', async (t) => {
  const { call, calls, prepare, directory } = await fixture(t, () => Response.json({ code: 0 }))
  const data = query('feishu')
  for (const url of [
    'https://open.feishu.cn.evil.test/open-apis/bot/v2/hook/example-hook-id',
    env.CONSORS_FEISHU_WEBHOOK + '?next=unexpected',
    'https://open.feishu.cn@other.test/open-apis/bot/v2/hook/example-hook-id',
  ])
    await assert.rejects(call(data, { ...env, CONSORS_FEISHU_WEBHOOK: url }), /WEBHOOK/)
  await assert.rejects(call({ ...data, url: env.CONSORS_FEISHU_WEBHOOK }))
  await assert.rejects(call(data, { ...env, CONSORS_FEISHU_GROUP: env.CONSORS_GITHUB_TOKEN }))
  await assert.rejects(call(query('feishu', env.CONSORS_WECOM_WEBHOOK)))
  await assert.rejects(call(query('wecom', { text: 'not a string' })))
  await assert.rejects(call(query('wecom', '文'.repeat(683))), /2048/)
  await assert.rejects(call(query('feishu', '<at user_id="all">全体</at>')))
  await assert.rejects(call(query('wecom'), { ...env, CONSORS_WECOM_GROUP: '' }))
  for (const edit of [
    { client: 'd'.repeat(48) },
    { company: 'another' },
    { app: 'wecom' },
    { text: '变化' },
    { confirmed: false },
  ]) {
    const job = await prepare(data)
    await assert.rejects(call({ ...job, ...edit }), /授权失效/)
    await assert.rejects(call(job), /授权失效/)
  }
  await assert.rejects(call(await prepare(data), { ...env, CONSORS_FEISHU_GROUP: '换了群' }))
  await assert.rejects(call(await prepare(data), { ...env, CONSORS_FEISHU_SECRET: 'new-secret' }))
  const original = await prepare(data)
  await assert.rejects(call({ ...original, text: '' }))
  await assert.rejects(call(original), /授权失效/)
  const stopped = await prepare(data)
  await assert.rejects(call(stopped, env, AbortSignal.abort()))
  await assert.rejects(call(stopped), /授权失效/)
  assert.deepEqual(await readdir(directory), [])
  assert.equal(calls.length, 0)
})

test('M37 · Feishu signed text, concurrent delivery barrier, durable duplicate record without plaintext', async (t) => {
  const { call, calls, prepare, directory } = await fixture(t, async () => {
    await delay(25)
    return Response.json({ code: 0 })
  })
  const input = query('feishu')
  const results = await Promise.allSettled(
    (await Promise.all([prepare(input), prepare(input)])).map((job) => call(job)),
  )
  assert.equal(results.filter((r) => r.status === 'fulfilled' && r.value.accepted).length, 1)
  await assert.rejects(call(await prepare(input)), /未重复/)
  assert.equal(calls.length, 1)
  const [url, opts] = calls[0]
  assert.equal(url, env.CONSORS_FEISHU_WEBHOOK)
  assert.equal(opts.redirect, 'error')
  const payload = JSON.parse(opts.body)
  const sign = createHmac('sha256', payload.timestamp + '\n' + env.CONSORS_FEISHU_SECRET).digest(
    'base64',
  )
  assert.deepEqual(payload, {
    msg_type: 'text',
    content: { text: input.text },
    timestamp: payload.timestamp,
    sign,
  })
  const stored = await readFile(join(directory, 'apps.sqlite'), 'utf8')
  assert.doesNotMatch(stored, secret)
  assert.doesNotMatch(stored, /发布审核|company1|发布评审群/)
})

test('M37 · conflicting Feishu receipt codes are unknown and block a second delivery', async (t) => {
  let reply
  const { prepare, call, calls } = await fixture(t, () => Response.json(reply))
  for (reply of [
    { code: 19021, StatusCode: 0 },
    { code: 0, StatusCode: 19021 },
    { code: null, StatusCode: 19021 },
  ]) {
    const data = query('feishu', JSON.stringify(reply))
    const before = calls.length
    for (let i = 0; i < 2; i++) await assert.rejects(call(await prepare(data)), /平台未确认/)
    assert.equal(calls.length, before + 1)
  }
  reply = { StatusCode: 0 }
  assert.equal((await call(await prepare(query('feishu', '兼容旧回执')))).accepted, true)
  reply = { code: 0, StatusCode: 0 }
  assert.equal((await call(await prepare(query('feishu', '一致回执')))).accepted, true)
})

test('M37 · WeCom exact payload and indeterminate failure cannot be replayed even with fresh approval', async (t) => {
  let mode = 'reject'
  const { prepare, call, calls } = await fixture(t, () => {
    if (mode === 'reject')
      return Response.json({ errcode: 93000, errmsg: env.CONSORS_WECOM_WEBHOOK })
    if (mode === 'fail') throw Error(env.CONSORS_WECOM_WEBHOOK)
    if (mode === 'invalid') return Response.json({ code: 0 })
    if (mode === 'oversize') return Response.json({ errcode: 0, pad: 'a'.repeat(65536) })
    if (mode === 'redirect') return Response.redirect('https://outside.invalid/', 302)
    return Response.json({ errcode: 0 })
  })
  const data = query('wecom')
  await assert.rejects(call(await prepare(data)), /明确拒绝/)
  mode = 'success'
  assert.ok((await call(await prepare(data))).accepted)
  const [url, opts] = calls[1]
  assert.equal(url, env.CONSORS_WECOM_WEBHOOK)
  assert.deepEqual(JSON.parse(opts.body), { msgtype: 'text', text: { content: data.text } })
  assert.equal(opts.method, 'POST')
  assert.equal(opts.redirect, 'error')
  for (mode of ['fail', 'invalid', 'oversize', 'redirect']) {
    const sample = query('wecom', mode)
    const count = calls.length
    for (let i = 0; i < 2; i++) {
      await assert.rejects(
        call(await prepare(sample)),
        (error) => error.message.includes('平台未确认') && !secret.test(error.message),
      )
    }
    assert.equal(calls.length, count + 1)
  }
})

test('M37 · gateway limits apps to local duty with a valid token and origin', async (t) => {
  for (const key of ['CONSORS_GITHUB_REPO', 'CONSORS_GITHUB_TOKEN']) {
    const saved = process.env[key]
    t.after(() => {
      if (saved === undefined) delete process.env[key]
      else process.env[key] = saved
    })
    process.env[key] = env[key]
  }
  let calls = 0
  const transport = async () => {
    calls++
    return Response.json([])
  }
  const settings = config({}, true)
  const origin = settings.origin
  const local = createHandler(settings, '<head></head>', transport, {})
  const cloud = createHandler({ ...settings, cloudOnly: true }, '', transport, {}, {})
  const plain = createHandler(settings, '', transport)
  const post = (handler, data, headers = {}) =>
    handler(
      new Request(origin + '/api/apps', {
        method: 'POST',
        body: JSON.stringify(data),
        headers: {
          host: new URL(origin).host,
          origin,
          'X-Consors': settings.token,
          'Content-Type': 'application/json',
          ...headers,
        },
      }),
    )
  const data = query('github')
  assert.equal((await post(cloud, data)).status, 404)
  assert.equal((await post(plain, data)).status, 404)
  assert.equal((await post(local, data, { 'X-Consors': 'not-current' })).status, 403)
  assert.equal((await post(local, data, { origin: 'https://another.invalid' })).status, 403)
  const preview = await (await post(local, data)).json()
  assert.doesNotMatch(JSON.stringify(preview), secret)
  assert.equal(calls, 0)
  const req = { ...data, action: 'run', confirmed: true, nonce: preview.nonce }
  assert.deepEqual(await (await post(local, req)).json(), { issues: [] })
  assert.equal(calls, 1)
})

async function panel(t, hosted) {
  const { calls, call } = await fixture(t, (url) =>
    url.startsWith('https://api.github.com/')
      ? Response.json([
          { state: 'open', number: 3, title: '修复边框' },
          { state: 'open', number: 8, title: '忽略本条' },
        ])
      : Response.json({ code: 0 }),
  )
  const code = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
        import {createRoot} from 'react-dom/client'
        import Panel from './frontend/modules/tools/views/IntegrationsPanel'
        const c={ id: 'co1', name:'一部', tasks:[], events:[] }
        createRoot(document.querySelector('main')).render(<Panel
          c={c} share={(...args)=>window.handoff=args} seed={{name:'竞品评审',text:'请核对原文。'}}
          duty={window.hosted ? {} : undefined} canWrite={()=>!window.stale}/>)
      `,
    },
    platform: 'browser',
    bundle: true,
    jsx: 'automatic',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const dom = new JSDOM(
    (hosted ? '<meta name="consors-duty" data-token="test">' : '') + '<main></main>',
    {
      url: 'http://127.0.0.1:4399/',
      runScripts: 'outside-only',
    },
  )
  const w = dom.window
  const d = w.document
  t.after(() => w.close())
  w.hosted = hosted
  w.TextEncoder = TextEncoder
  const files = []
  const downloads = []
  const requests = []
  w.URL.createObjectURL = (blob) => {
    files.push(blob)
    return 'blob:local'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () {
    downloads.push(this.download)
  }
  w.fetch = async (url, opts) => {
    assert.equal(url, '/api/apps')
    assert.equal(opts.headers['X-Consors'], 'test')
    const data = JSON.parse(opts.body)
    requests.push(data)
    try {
      return Response.json(await call(data))
    } catch (error) {
      return Response.json({ error: error.message }, { status: 400 })
    }
  }
  w.eval(code.outputFiles[0].text)
  const get = (name) => [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const until = async (fn) => {
    for (let n = 0; n < 200; n++) {
      if (fn()) return
      await delay(13)
    }
    assert.fail(d.body.textContent)
  }
  const click = async (name) => {
    await until(() => get(name) && !get(name).disabled)
    get(name).click()
    await delay(8)
  }
  await until(() => get('邮件草稿'))
  return { w, d, calls, files, downloads, requests, until, get, click }
}

test('M37 · a transferred report exports two offline files with no request', async (t) => {
  const page = await panel(t, false)
  assert.equal(page.d.querySelector('textarea').value, '请核对原文。')
  await page.click('下载 .eml 草稿')
  await page.click('日历文件')
  await page.click('下载 .ics 日程')
  assert.deepEqual(page.downloads, ['Consors-竞品评审.eml', 'Consors-竞品评审.ics'])
  assert.deepEqual(
    page.files.map((x) => x.type),
    ['message/rfc822', 'text/calendar;charset=utf-8'],
  )
  await page.click('企业微信')
  assert.match(page.d.body.textContent, /不连接个人微信/)
  assert.ok(!page.get('核对群和消息'))
  assert.deepEqual(page.requests, [])
})

test('M37 · preview resets on edits, stale pages cannot send, only selected GitHub issues reach the team', async (t) => {
  const { w, d, calls, requests, until, get, click } = await panel(t, true)
  await click('飞书')
  await click('核对群和消息')
  await until(() => get('确认发送到群'))
  assert.equal(get('确认发送到群').disabled, true)
  assert.equal(d.querySelector('pre').textContent, '竞品评审\n\n请核对原文。')
  d.querySelector('[type=checkbox]').click()
  assert.ok(!get('载入示例'))
  await fillField(d.querySelector('input[placeholder="本次交付的主题"]'), m.sample.title)
  await fillField(d.querySelector('textarea'), m.sample.body)
  assert.ok(!get('确认发送到群'))
  await click('核对群和消息')
  await until(() => get('确认发送到群'))
  assert.equal(get('确认发送到群').disabled, true)
  d.querySelector('[type=checkbox]').click()
  w.stale = true
  await click('确认发送到群')
  await until(() => d.querySelector('[role=alert]')?.textContent.includes('过期'))
  assert.equal(calls.length, 0)
  w.stale = false
  await click('核对群和消息')
  await until(() => get('确认发送到群'))
  d.querySelector('[type=checkbox]').click()
  await click('确认发送到群')
  await until(() => d.querySelector('[role=status]')?.textContent.includes('已受理'))
  assert.equal(calls.length, 1)
  assert.equal(JSON.parse(calls[0][1].body).content.text, m.message(m.sample))
  await click('GitHub')
  await click('核对仓库')
  await until(() => get('确认读取议题'))
  assert.equal(calls.length, 1)
  assert.equal(requests.at(-1).text, '')
  d.querySelector('[type=checkbox]').click()
  await click('确认读取议题')
  await until(() => d.querySelector('.m37-issue'))
  d.querySelector('.m37-issue input').click()
  await click('转交团队协作')
  assert.equal(w.handoff[0], 13)
  assert.equal(w.handoff[2], '#3 修复边框\nhttps://github.com/company/project/issues/3')
  assert.doesNotMatch(d.body.textContent, secret)
  assert.deepEqual(
    requests.map((v) => v.action),
    ['preview', 'preview', 'preview', 'run', 'preview', 'run'],
  )
})

test('M37 · different companies cannot inherit pending approval or inspect earlier message receipts', async (t) => {
  const { call, calls, prepare } = await fixture(t, () => Response.json({ StatusCode: 0 }))
  const first = query('feishu')
  const second = { ...first, company: 'company2' }
  const original = await prepare(first)
  await assert.rejects(call({ ...original, company: second.company }), /授权失效/)
  const a = await call(await prepare(first))
  const b = await call(await prepare(second))
  assert.ok(a.accepted && b.accepted)
  assert.notEqual(a.receipt, b.receipt)
  await assert.rejects(call(await prepare(second)), /未重复/)
  assert.equal(calls.length, 2)
})
