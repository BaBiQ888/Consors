import { readyForReview } from './office-work.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { openCloud } from '../backend/dist/modules/organization/application/station.js'
import { load } from './load.mjs'

const [inbox, model, practice, demo, code] = await Promise.all([
  load('frontend/modules/collaboration/application/inbox.ts'),
  load('shared/domain/office/model.ts'),
  load('frontend/demos/operationsDemo.ts'),
  load('frontend/demos/demo.ts'),
  build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import {DailyView} from './frontend/app/hooks/useCompanySurface'
      import {Operations} from './frontend/app/Operations'
      import Bell,{refresh} from './frontend/modules/collaboration/views/InboxBell'
      import {setSession,currentSession,cloudPost} from './frontend/modules/platform/application/cloud'
      const root=createRoot(document.querySelector('main'))
      const trace=[]
      Object.assign(window,{setSession,currentSession,cloudPost,refresh,trace,unmount:()=>root.unmount()})
      window.render=c=>{
        const events=['openTask','openProject','openBudget','notify','close']
        const callbacks=Object.fromEntries(events.map(name=>[name,(...args)=>trace.push([name,...args])]))
        root.render(<>
          <Bell c={c} open={()=>trace.push(['inbox'])}/>
          <DailyView.Provider value={!window.fullInterface}>
            <Operations {...callbacks} c={c} read={()=>c} start={42} />
          </DailyView.Provider>
        </>)
      }
    `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  }),
])
const wait = (ms = 12) => new Promise((done) => setTimeout(done, ms))
const company = (name = '北岸工作室') => model.makeCompany(name, true)
const taskCompany = () => {
  const c = company()
  const t = Date.now() - 60000
  model.addTask(c, c.staff[0].id, '整理首发记录', t)
  readyForReview(c.tasks[0])
  return c
}
const example = (target = 'b'.repeat(32)) => ({
  title: '云端事件',
  detail: '无需下载原文',
  at: Date.now(),
  level: 'action',
  id: '40:' + target + '.done',
  module: 40,
  target,
})

test('M42 · M13 真实交付、项目审阅和预算回执去重，重试与状态变化产生新消息', async () => {
  const c = await practice.practiceCompany()
  const t = c.tasks.find((t) => t.state === 'review')
  const run = c.m13.runs[0]
  const base = {
    id: t.work.attempt,
    target: t.id,
    owner: t.owner,
    kind: 'private',
    updated: Date.now(),
    name: '核查资料',
  }
  c.duty = { pending: [], ack: [], ledger: { jobs: [{ ...base, status: 'done' }] } }
  const initial = structuredClone(c)
  const items = inbox.companyNotices(c)
  assert.deepEqual(c, initial)
  assert.equal(items.filter((i) => i.destination.id === t.id).length, 1)
  assert.equal(items.filter((i) => i.destination.id === run.id).length, 1)
  assert.equal(
    items.some((i) => i.destination.kind === 'team'),
    false,
  )
  assert.ok(!JSON.stringify(items).includes(t.work.body))
  const row = () => inbox.companyNotices(c).find((i) => i.destination.id === t.id)
  const id = row().id
  assert.equal(row().level, 'action')
  t.work.attempt = 'retry'
  assert.notEqual(row().id, id)
  t.state = 'blocked'
  assert.match(row().title, /待补资料/)
  t.state = 'failed'
  assert.equal(row().level, 'warning')
  c.duty.ledger.jobs = [{ ...base, id: 'retry', status: 'uncertain' }]
  assert.equal(row(), undefined)
  const budget = () => inbox.companyNotices(c).filter((i) => i.destination.kind === 'budget')
  assert.equal(budget().length, 1)
  assert.match(budget()[0].title, /待核对/)
  c.duty.ledger.jobs[0].actual = 0
  assert.equal(budget().length, 0)
  c.duty.ledger.jobs[0].status = 'budget'
  assert.match(budget()[0].title, /预算/)
  const d = await demo.makeDemo()
  const p = d.projects.find((p) => p.stage === 'review')
  assert.ok(inbox.companyNotices(d).some((i) => i.destination.id === p.id && i.level === 'action'))
})

test('M42 · account-specific keys, server deduplication and untrusted input', () => {
  const notice = example()
  const [a, b] = ['甲', '乙'].map((name) => inbox.accountNotices(name, [notice])[0])
  assert.notEqual(a.scope, b.scope)
  assert.notEqual(a.id, b.id)
  const list = inbox.entries(
    [a, b, { ...a, title: '最新消息', at: a.at + 1 }],
    () => new Set([b.id]),
  )
  assert.equal(list.length, 2)
  assert.equal(inbox.select(list, 'unread', 'account')[0].title, '最新消息')
  assert.equal(inbox.select(list, 'all', 'company').length, 0)
  for (const changes of [
    { level: 'urgent' },
    { module: 22 },
    { target: '../secrets' },
    { at: Infinity },
    { id: '' },
  ])
    assert.throws(() => inbox.accountNotices('甲', [{ ...notice, ...changes }]))
})

async function page(t, c, options = {}) {
  const errors = [],
    requests = [],
    notifications = []
  let grants = 0
  const dom = new JSDOM(
    (options.online ? '<meta name=consors-cloud data-token="local-token">' : '') + '<main></main>',
    {
      runScripts: 'outside-only',
      pretendToBeVisual: true,
      url: 'https://local.invalid/',
      virtualConsole: new VirtualConsole().on('jsdomError', (error) => errors.push(error.message)),
    },
  )
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.unmount?.()
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, {
    TextEncoder,
    TextDecoder,
    structuredClone,
    Blob,
    AbortController,
    AbortSignal,
  })
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  w.Notification = class {
    static permission = 'default'
    static async requestPermission() {
      grants++
      return (this.permission = 'granted')
    }
    constructor(title, data) {
      notifications.push({ title, ...data })
    }
  }
  w.fetch = async (url, options_) => {
    assert.equal(url, '/api/cloud')
    assert.equal(options_.headers['X-Consors'], 'local-token')
    const data = JSON.parse(options_.body)
    requests.push(data)
    try {
      return Response.json(await options.handle(data))
    } catch (error) {
      return Response.json({ error: '读取失败' }, { status: error.status ?? 503 })
    }
  }
  w.fullInterface = options.fullInterface
  w.eval(code.outputFiles[0].text)
  if (options.user) w.setSession(options.user)
  w.render(c)
  const until = async (check) => {
    for (let i = 0; i < 300; i++) {
      if (check()) return
      await wait()
    }
    assert.fail(errors.join(' ') + ' ' + d.querySelector('.ws-body')?.textContent.slice(0, 450))
  }
  const query = (selector) => d.querySelector(selector)
  const rows = () => [...d.querySelectorAll('.m42-row')]
  const row = (text) => rows().find((r) => r.textContent.includes(text))
  const click = async (name, area = d) => {
    const button =
      typeof name === 'string'
        ? [...area.querySelectorAll('button')].find((b) => b.textContent.includes(name))
        : name
    assert.ok(button && !button.disabled, 'unavailable ' + name)
    button.click()
    await wait()
  }
  const select = async (label, value) => {
    const el = query('select[aria-label="' + label + '"]')
    el.value = value
    el.dispatchEvent(new w.Event('change', { bubbles: true }))
    await wait()
  }
  await until(() => query('.m42'))
  return {
    w,
    query,
    rows,
    row,
    click,
    until,
    select,
    grants: () => grants,
    notifications,
    requests,
  }
}

test('M42 · 离线双入口同步、筛选、单条与批量已读、公司隔离及本页通知', async (t) => {
  const c = taskCompany()
  const { w, query, click, select, until, rows, notifications, requests, grants } = await page(t, c, { fullInterface: true })
  assert.equal(grants(), 0)
  assert.equal(query('.glass.m42-bell span').textContent, '1')
  assert.equal(query('.m42-compact span').textContent, '1')
  await click(query('.glass.m42-bell'))
  assert.equal(w.trace.at(-1)[0], 'inbox')
  await click('查看任务')
  assert.equal(w.trace.at(-1)[1], c.tasks[0].id)
  assert.equal(query('.m42-bell span'), null)
  await select('消息筛选', 'unread')
  assert.equal(rows().length, 0)
  await select('消息筛选', 'read')
  await click('标为未读')
  assert.equal(rows().length, 0)
  await select('消息筛选', 'all')
  await click('当前筛选标为已读')
  await click('开启系统提醒')
  assert.equal(grants(), 1)
  assert.equal(notifications.length, 0)
  const changed = structuredClone(c)
  model.transition(changed, changed.tasks[0], 'accept', Date.now())
  w.render(changed)
  await until(() => notifications.length === 1)
  assert.match(notifications[0].body, /1 条新消息/)
  assert.doesNotMatch(JSON.stringify(notifications), /北岸|整理首发记录/)
  await click('标为已读')
  await click('标为未读')
  assert.equal(notifications.length, 1)
  w.render({ ...c, id: 'other', name: '另一公司' })
  await until(() => query('.m42-overview').textContent.includes('另一公司'))
  assert.equal(query('.m42-unread h4').textContent, '待验收 · 整理首发记录')
  assert.match(query('.m42-overview').textContent, /开启系统提醒/)
  w.render(c)
  await until(() => !query('.m42-unread'))
  assert.ok(w.localStorage.length > 0)
  assert.doesNotMatch(JSON.stringify(w.localStorage), /北岸|整理首发记录/)
  assert.equal(requests.length, 0)
})

test('M42 · 真实同步站 M22 登录、M40 云端任务和 M41 授权、跳转、撤权、退出', async (t) => {
  const db = openCloud({ path: ':memory:' })
  t.after(() => db.close())
  const register = (username) =>
    db.request({ action: 'register', username, password: 'test-only-credential' })
  const alice = await register('north-editor')
  const bob = await register('south-editor')
  const collab = (actor, op, data = {}) =>
    db.request({ action: 'collab', session: actor.session, op, ...data })
  const {
    item: { id },
  } = await collab(alice, 'create', {
    title: '北岸协作单',
    goal: '复核',
    text: '协作原文仅限工作单',
  })
  await collab(alice, 'invite', { id, version: 1, username: bob.username, role: 'editor' })
  const job = 'd'.repeat(32)
  const jobs = (op, data = {}) =>
    db.request({ action: 'jobs', op, id: job, session: bob.session, confirmed: true, ...data })
  await jobs('create', {
    title: '复核北岸账单',
    goal: '整理重点',
    text: '云端原文仅限任务。',
    delay: 3600,
  })
  await jobs('stop')
  await assert.rejects(() =>
    db.request({ action: 'inbox', session: bob.session, owner: alice.username }),
  )
  const c = taskCompany()
  const { w, query, row, rows, select, requests, click, until } = await page(t, c, {
    online: true,
    fullInterface: true,
    user: bob,
    handle: (data) => db.request(data),
  })
  await until(() => row('收到协作邀请') && row('云端任务已停止'))
  assert.equal(requests.length, 1)
  assert.deepEqual(requests[0], { action: 'inbox', session: bob.session })
  assert.doesNotMatch(query('.m42').textContent, /北岸协作单|复核北岸账单|协作原文|云端原文/)
  await select('消息来源', 'account')
  assert.equal(rows().length, 2)
  await click('当前筛选标为已读')
  assert.equal(query('.m42-compact span').textContent, '1')
  await click('查看详情', row('云端任务已停止'))
  await until(() => query('.m40-grid article')?.textContent.includes('复核北岸账单'))
  await click(query('.m42-compact'))
  await until(() => row('收到协作邀请'))
  await click('查看详情', row('收到协作邀请'))
  await until(() => query('.m41')?.textContent.includes(alice.username))
  const { invitations } = await collab(bob, 'list')
  await w.cloudPost({ action: 'collab', session: bob.session, op: 'join', id: invitations[0].id })
  await until(() => requests.at(-1).action === 'inbox')
  await collab(alice, 'assign', { id, version: 3, username: bob.username })
  await click(query('.m42-compact'))
  await until(() => row('负责人已更新'))
  assert.equal(row('收到协作邀请'), undefined)
  await click('查看详情', row('负责人已更新'))
  await until(() => query('.m41')?.textContent.includes('北岸协作单'))
  await click(query('.m42-compact'))
  await collab(alice, 'revoke', { id, version: 4, username: bob.username })
  await w.refresh()
  await until(() => !row('负责人已更新'))
  assert.ok(row('云端任务已停止'))
  const stored = JSON.stringify(w.localStorage)
  for (const text of [bob.username, bob.session, alice.username, id, job, '云端任务', '北岸'])
    assert.ok(!stored.includes(text))
  await db.request({ action: 'logout', session: bob.session })
  await w.refresh()
  await until(() => !w.currentSession() && !row('云端任务已停止'))
  assert.ok(row('整理首发记录'))
})

test('M42 · 老会话迟到、重复回包、账号切换、断线及会话到期不保留过期内容', async (t) => {
  const account = (name) => ({
    username: name,
    session: name + '-key',
    expires: Date.now() + 30000,
  })
  let release,
    offline = false
  const slow = new Promise((resolve) => (release = resolve))
  const message = example()
  const handle = async (data) => {
    if (offline) throw Error('offline')
    if (data.session === 'old-key') return slow
    return { items: [message, message] }
  }
  const { w, query, until, row, rows, requests, click } = await page(t, company(), {
    online: true,
    user: account('old'),
    handle,
  })
  await until(() => requests.length === 1)
  w.setSession(account('new'))
  await w.refresh()
  release({ items: [{ ...message, title: '上个账号的消息' }] })
  await until(() => row(message.title))
  assert.equal(rows().length, 1)
  assert.equal(row('上个账号的消息'), undefined)
  await click('标为已读')
  w.setSession(account('other'))
  await until(() => !row(message.title))
  await w.refresh()
  await until(() => query('.m42-unread'))
  offline = true
  await w.refresh()
  await until(() => !row(message.title) && query('.m42 [role=alert]'))
  offline = false
  w.setSession({ ...account('new'), expires: Date.now() + 550 })
  await w.refresh()
  await until(() => row(message.title))
  assert.equal(query('.m42-unread'), null)
  await until(() => !row(message.title) && !w.currentSession())
  assert.equal(requests.length, 5)
})

test('M42 · 发行页从铃铛定位当前任务和项目，验收后只显示新状态', async (t) => {
  const { run, wait } = await import('./browser-fixture.mjs')
  const c = taskCompany()
  const ui = await run(t, { active: c.id, companies: [c] })
  const open = async (page) => {
    page.d.querySelector('.topright .m42-bell').click()
    await wait()
    assert.ok(page.d.querySelector('[data-panel="42"]'))
    assert.equal(page.d.querySelector('.m42-compact'), null)
  }
  await open(ui)
  await ui.click('查看任务', '.m42 button')
  assert.equal(ui.d.querySelector('.operations'), null)
  await ui.click('验收通过')
  await open(ui)
  assert.equal(ui.all('.m42-unread').length, 1)
  assert.match(ui.d.querySelector('.m42-row').textContent, /已归档/)
  const d = await demo.makeDemo()
  const other = await run(t, { active: d.id, companies: [d] })
  await open(other)
  const card = other.all('.m42-row').find((r) => r.textContent.includes('待验收'))
  card.querySelector('.m42-actions button').click()
  await wait()
  assert.equal(other.d.querySelector('.operations'), null)
  assert.ok(other.d.body.textContent.includes(d.projects.find((p) => p.stage === 'review').title))
})

test('M42 · 拒绝通知、存储额度不足和长列表不影响本页筛选与读写', async (t) => {
  const c = taskCompany()
  c.tasks = Array.from({ length: 52 }, (_, index) => ({
    ...c.tasks[0],
    id: 'task' + index,
    title: '测试任务' + index,
  }))
  const { w, click, query, rows, select, grants, notifications } = await page(t, c, {
    online: true,
  })
  w.Notification.permission = 'denied'
  await click('开启系统提醒')
  assert.equal(grants(), 0)
  assert.match(w.trace.at(-1)[1], /未开启/)
  assert.equal(rows().length, 50)
  w.Storage.prototype.setItem = () => {
    throw Error('quota')
  }
  await click('当前筛选标为已读')
  assert.match(query('.m42 [role=alert]').textContent, /存储/)
  assert.equal(query('.m42-bell span'), null)
  await click('显示更多')
  assert.equal(rows().length, 52)
  await select('消息筛选', 'unread')
  assert.equal(rows().length, 0)
  await select('消息筛选', 'read')
  await click('标为未读')
  assert.equal(query('.m42-bell span').textContent, '1')
  assert.equal(notifications.length, 0)
})

test('员工工作 · 问候和单步调用静默，同单一条待办，费用异常独立核对', () => {
  const c = model.firstSave().companies[0]
  const { id: owner, name } = c.staff[0]
  const jobs = ['private', 'agent', 'agent', 'agent'].map((kind, i) => ({
    id: 'turn' + i, target: 'request' + i, owner, updated: i, kind, name: 'model', status: 'done',
  }))
  c.duty = { pending: [], ack: [], ledger: { jobs } }
  assert.deepEqual(inbox.companyNotices(c), [])
  const root = {
    source: 'harness', id: 'order', root: 'order', owner, label: '私聊',
    state: 'done', step: '已交稿，待验收', updated: 20, result: '不得放入通知',
  }
  const [review] = inbox.workNotices(c, [root, root])
  assert.equal(review.level, 'action')
  assert.equal(review.title, name + ' · 已交稿，待验收')
  assert.deepEqual(review.destination, { kind: 'work', id: 'order' })
  assert.doesNotMatch(JSON.stringify(review), /不得放入通知/)
  const attention = inbox.workNotices(c, [
    { ...root, state: 'waiting', step: '等待补料' },
    { ...root, id: 'sub', state: 'approval', step: '等待工具确认' },
  ])
  assert.equal(attention.length, 1)
  assert.match(attention[0].title, /等待工具确认/)
  assert.notEqual(attention[0].id, review.id)
  jobs[0].status = 'uncertain'
  assert.deepEqual(inbox.companyNotices(c).map((n) => n.destination.kind), ['budget'])
})
