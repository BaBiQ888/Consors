import test from 'node:test'
import { load } from './load.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { openCloud } from '../backend/dist/modules/organization/application/station.js'

const draft = {
  title: '未公开活动',
  goal: '提炼小周的任务与风险',
  text: '小周负责周四前提交海报。\n嘉宾尚未确认，需跟进。',
}
const ref = ({ id, version }) => ({ id, version })
const fails = (promise, status) => assert.rejects(promise, (e) => e.status === status)
async function station(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-m41-'))
  const settings = { path: join(dir, 'cloud.sqlite'), ...options }
  let cloud = openCloud(settings)
  t.after(() => {
    cloud.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const request = (data) => cloud.request(data)
  const account = (username, action = 'register') =>
    request({ action, username, password: 'm41-password-' + username })
  const a = await account('发起人甲')
  const b = await account('EditorB')
  const ask = (user, op, args = {}) =>
    request({ action: 'collab', session: user.session, op, ...args })
  const item = async (...args) => (await ask(...args)).item
  const inbox = async (user) =>
    (await request({ action: 'inbox', session: user.session })).items.filter((n) => n.module === 41)
  return {
    a,
    b,
    account,
    ask,
    item,
    inbox,
    request,
    restart() {
      cloud.close()
      cloud = openCloud(settings)
    },
  }
}

test('M41 · accounts share only after admission, persist across restart, resolve conflicts and review revisions', async (t) => {
  const { a, b, ask, item, inbox, restart, account } = await station(t)
  const c = await account('旁观者')
  await fails(ask(a, 'create', { ...draft, goal: '第一行\n第二行' }), 400)
  const first = await item(a, 'create', draft)
  const { id } = first
  assert.equal(first.role, 'owner')
  assert.equal(first.version, 1)
  await fails(ask({}, 'get', { id }), 401)
  await fails(ask(b, 'get', { id }), 404)
  await fails(ask(a, 'assign', { ...ref(first), username: b.username }), 400)
  await fails(ask(a, 'invite', { ...ref(first), username: b.username, role: 'owner' }), 400)
  const invite = await item(a, 'invite', { ...ref(first), username: 'ＥditorB', role: 'editor' })
  const invitation = invite.pending[0].id
  const list = await ask(b, 'list')
  assert.deepEqual(list.items, [])
  assert.equal(list.invitations[0].id, invitation)
  assert.doesNotMatch(JSON.stringify(list), /未公开|小周|海报/)
  assert.equal((await inbox(b))[0].title, '收到协作邀请')
  await fails(ask(b, 'get', { id }), 404)
  await fails(ask(c, 'join', { id: invitation }), 404)
  await fails(ask(b, 'join', { id: invitation, role: 'owner' }), 400)
  const joined = await item(b, 'join', { id: invitation })
  assert.equal(joined.role, 'editor')
  assert.equal(joined.text, draft.text)
  assert.deepEqual(await inbox(b), [])
  await fails(ask(b, 'join', { id: invitation }), 404)
  await fails(ask(a, 'assign', { ...ref(invite), username: b.username }), 409)
  await fails(ask(b, 'submit', { ...ref(joined), text: '绕过分配' }), 403)
  const assigned = await item(a, 'assign', { ...ref(joined), username: b.username.toLowerCase() })
  assert.equal(assigned.assignee, b.username)
  const notices = await inbox(b)
  assert.equal(notices[0].target, id)
  assert.equal(notices[0].level, 'action')
  assert.deepEqual(await inbox(b), notices)
  restart()
  assert.equal((await item(b, 'get', { id })).assignee, b.username)
  const race = await Promise.allSettled([
    ask(a, 'comment', { ...ref(assigned), text: '讨论内容' }),
    ask(b, 'submit', { ...ref(assigned), text: '冲突稿' }),
  ])
  assert.deepEqual(
    race.map((r) => r.status),
    ['fulfilled', 'rejected'],
  )
  assert.equal(race[1].reason.status, 409)
  const current = await item(b, 'get', { id })
  assert.equal(current.history[0].note, '讨论内容')
  assert.equal(current.drafts.length, 0)
  const submitted = await item(b, 'submit', { ...ref(current), text: '第一稿' })
  assert.equal(submitted.state, 'review')
  assert.equal((await inbox(a)).find((n) => n.title === '协作稿待验收').level, 'action')
  await fails(ask(b, 'approve', ref(submitted)), 403)
  await fails(ask(b, 'submit', { ...ref(submitted), text: '覆盖' }), 409)
  const returned = await item(a, 'return', { ...ref(submitted), text: '补充期限' })
  assert.equal(returned.state, 'changes')
  const changes = await inbox(b)
  assert.equal(changes.find((n) => n.title === '协作稿需要修改').level, 'warning')
  assert.equal(changes.find((n) => n.id === notices[0].id).level, 'info')
  const revision = await item(b, 'submit', { ...ref(returned), text: '第二稿' })
  const reviews = await inbox(a)
  assert.deepEqual(
    reviews.filter((n) => n.level === 'action').map((n) => n.id),
    ['41:work-' + id + '-' + revision.version],
  )
  assert.equal(
    reviews.find((n) => n.id === '41:work-' + id + '-' + submitted.version).title,
    '协作稿已提交',
  )
  assert.ok((await inbox(b)).every((n) => n.level === 'info'))
  await fails(ask(a, 'approve', ref(submitted)), 409)
  const done = await item(a, 'approve', ref(revision))
  assert.equal(done.state, 'done')
  assert.deepEqual(
    done.drafts.map((d) => d.body),
    ['第二稿', '第一稿'],
  )
  assert.equal((await item(b, 'get', { id })).delivery, '第二稿')
  const updates = await inbox(b)
  assert.ok(updates.some((x) => x.title === '协作稿已验收'))
  assert.doesNotMatch(
    JSON.stringify([updates, await inbox(a)]),
    /EditorB|未公开|小周|讨论内容|补充期限|第一稿|第二稿/,
  )
  await fails(ask(a, 'comment', { ...ref(done), text: '不能再改' }), 409)
  await fails(ask(b, 'delete', ref(done)), 403)
  await ask(a, 'delete', ref(done))
  await fails(ask(b, 'get', { id }), 404)
  assert.deepEqual(await inbox(b), [])
  assert.deepEqual((await ask(a, 'list')).items, [])
})

test('M41 · cancel, decline and expire invitations, isolate viewers, invalidate suspended assignments and their notices', async (t) => {
  let now = Date.now()
  const { a, b, account, item, ask, inbox, request: send } = await station(t, { clock: () => now })
  const first = await item(a, 'create', draft)
  const { id } = first
  const invite = (order, role = 'viewer', owner = a) =>
    item(owner, 'invite', { ...ref(order), role, username: b.username })
  const pending = await invite(first)
  const cancelled = await item(a, 'cancelInvite', {
    ...ref(pending),
    invitation: pending.pending[0].id,
  })
  assert.deepEqual(await inbox(b), [])
  await fails(ask(b, 'join', { id: pending.pending[0].id }), 404)
  const retry = await invite(cancelled)
  await ask(b, 'decline', { id: retry.pending[0].id })
  assert.deepEqual((await item(a, 'get', { id })).pending, [])
  const expires = await invite(retry)
  now += 86400000
  await fails(ask(b, 'list'), 401)
  const owner = await account(a.username, 'login')
  const member = await account(b.username, 'login')
  await fails(ask(member, 'join', { id: expires.pending[0].id }), 404)
  assert.deepEqual(await inbox(member), [])
  const valid = await invite(expires, 'viewer', owner)
  const viewer = await item(member, 'join', { id: valid.pending[0].id })
  assert.equal(viewer.role, 'viewer')
  assert.deepEqual(viewer.pending, [])
  await fails(ask(owner, 'assign', { ...ref(viewer), username: b.username }), 403)
  for (const [op, extra] of [
    ['comment', { text: '留言' }],
    ['submit', { text: '稿件' }],
    ['approve', {}],
    ['invite', { username: a.username, role: 'editor' }],
    ['revoke', { username: a.username }],
    ['delete', {}],
  ])
    await fails(ask(member, op, { ...ref(viewer), ...extra }), 403)
  const note = await item(owner, 'comment', { ...ref(viewer), text: '仅成员可见' })
  assert.ok((await inbox(member)).some((n) => n.title === '有新讨论'))
  const removed = await item(owner, 'revoke', { ...ref(note), username: b.username })
  assert.deepEqual(await inbox(member), [])
  const reinvite = await invite(removed, 'editor', owner)
  const joined = await item(member, 'join', { id: reinvite.pending[0].id })
  assert.deepEqual(await inbox(member), [])
  const task = await item(owner, 'assign', { ...ref(joined), username: b.username })
  const job = (user, order, number = randomBytes(16).toString('hex')) => ({
    action: 'jobs',
    op: 'create',
    session: user.session,
    id: number,
    delay: 86400,
    confirmed: true,
    ...draft,
    workspaceRef: ref(order),
  })
  await fails(ask(member, 'comment', { ...ref(task), text: 'a'.repeat(1001) }), 400)
  await fails(ask(member, 'submit', { ...ref(task), text: '\u0000' }), 400)
  const workcopy = job(member, task)
  await fails(send(job(owner, task)), 403)
  await fails(send(job(member, joined)), 409)
  assert.equal((await send(workcopy)).job.status, 'queued')
  const revoked = await item(owner, 'revoke', { ...ref(task), username: b.username })
  assert.equal(revoked.assignee, null)
  assert.equal(revoked.state, 'open')
  assert.deepEqual(await inbox(member), [])
  assert.deepEqual((await ask(member, 'list')).items, [])
  await fails(ask(member, 'submit', { ...ref(task), text: '已撤销' }), 404)
  await fails(ask(member, 'get', { id }), 404)
  await fails(send(job(member, task)), 404)
  const lookup = { action: 'jobs', op: 'get', session: member.session, id: workcopy.id }
  assert.deepEqual((await send(lookup)).job.workspaceRef, ref(task))
  await fails(send({ ...lookup, session: owner.session }), 404)
})

// Two isolated document/session contexts talk to one real SQLite station.
// Route only /api/cloud through openCloud, so tests cannot contact a provider.
async function panels(t, request) {
  const js = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
   import {createRoot} from 'react-dom/client'
   import {setSession} from './frontend/modules/platform/application/cloud'
   import Work from './frontend/modules/collaboration/views/CollaborationPanel'
   import Jobs from './frontend/modules/platform/views/CloudTasksPanel'
   setSession(window.account)
   const root=createRoot(document.querySelector('main'))
   let key=0
   function share(id,name,text,goal,workspaceRef) {
     const Panel=id===41 ? Work : Jobs
     root.render(<Panel key={++key} c={{id:'local'}} share={share}
       canWrite={()=>!window.locked} seed={name ? {name,text,goal,workspaceRef} : undefined}/>)
   }
   window.openWork=(...args)=>share(41,...args)
   window.openWork()`,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  return async (account) => {
    const errors = []
    const dom = new JSDOM('<meta name="consors-cloud" data-token="test"><main></main>', {
      url: 'https://example.invalid/',
      runScripts: 'outside-only',
      pretendToBeVisual: true,
      virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
    })
    const w = dom.window
    const d = w.document
    t.after(() => {
      w.close()
      assert.deepEqual(errors, [])
    })
    Object.assign(w, {
      account,
      TextEncoder,
      TextDecoder,
      structuredClone,
      AbortController,
      AbortSignal,
      fetch: async (url, options) => {
        assert.equal(url, '/api/cloud')
        assert.equal(options.headers['X-Consors'], 'test')
        const data = JSON.parse(options.body)
        assert.equal(data.session, account.session)
        try {
          return Response.json(await request(data))
        } catch (e) {
          return Response.json({ error: e.message }, { status: e.status })
        }
      },
    })
    w.eval(js.outputFiles[0].text)
    const button = (name) =>
      [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
    const has = (text) => d.body.textContent.includes(text)
    async function until(predicate) {
      for (let i = 0; i < 500; i++) {
        if (!d.querySelector('[aria-busy=true]') && predicate()) return
        await delay(15)
      }
      assert.fail(d.body.textContent.slice(0, 500) + ' ' + errors.join(','))
    }
    async function click(name, predicate) {
      await until(() => button(name) && !button(name).disabled)
      button(name).click()
      await until(predicate)
    }
    function input(selector, value) {
      const element = d.querySelector(selector)
      assert.ok(element, selector)
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(
        element,
        value,
      )
      element.dispatchEvent(new w.Event('input', { bubbles: true }))
    }
    function check(name) {
      const label = [...d.querySelectorAll('label')].find((l) => l.textContent.includes(name))
      assert.ok(label, name)
      label.querySelector('input').click()
    }
    await until(() => button('新建工作单'))
    return { w, d, button, until, has, click, input, check }
  }
}

test('M41 · separate sessions hand off to a real M40 job, check newer changes before posting back, and clear revoked work', async (t) => {
  const { a, b, request, ask } = await station(t)
  const panel = await panels(t, request)
  const lead = await panel(a)
  const { example } = await load('frontend/modules/collaboration/application/collaboration.ts')
  await lead.click('新建工作单', () => lead.d.querySelector('.m41 textarea[rows="6"]'))
  lead.input('.m41 input[maxlength="120"]', example.title)
  lead.input('.m41 input[maxlength="300"]', example.goal)
  lead.input('.m41 textarea[rows="6"]', example.text)
  await lead.until(() => lead.d.querySelector('textarea')?.value === example.text)
  assert.equal(lead.button('创建工作单').disabled, true)
  lead.check('确认上传')
  await lead.click('创建工作单', () => lead.button('发出邀请'))
  lead.input('.m41-members input', b.username)
  await lead.click('发出邀请', () => lead.button('撤销邀请'))
  const editor = await panel(b)
  assert.equal(editor.has('青禾书店'), false)
  await editor.click('接受邀请', () => editor.has('青禾书店'))
  assert.equal(editor.button('提交给发起人'), undefined)
  await lead.click('刷新协作', () => lead.button('分配给EditorB'))
  await lead.click('分配给EditorB', () => lead.has('进行中'))
  const {
    items: [assigned],
  } = await ask(b, 'list')
  editor.w.openWork('消息定位', assigned.id)
  await editor.until(() => editor.button('转交云端任务'))
  assert.ok(editor.button('转交云端任务').disabled)
  editor.check('已核对转交范围')
  await editor.click('转交云端任务', () => editor.button('确认提交到云端'))
  assert.ok(editor.has('关联协作单'))
  assert.ok(editor.button('确认提交到云端').disabled)
  editor.d.querySelector('input[aria-label=授权云端任务]').click()
  await editor.click('确认提交到云端', () => editor.has('已确认接单'))
  lead.input('textarea[aria-label=协作留言]', '注意摄影授权')
  await lead.click('发送留言', () => lead.has('注意摄影授权'))
  await editor.until(() => editor.button('转交多人协作'))
  const body = editor.d.querySelector('pre').textContent
  assert.match(body, /小周|书店|沙龙/)
  await editor.click('转交多人协作', () => editor.has('基于较旧'))
  assert.ok(editor.has('注意摄影授权'))
  assert.equal(editor.d.querySelector('textarea[rows="7"]').value, body)
  assert.equal(editor.button('提交给发起人').disabled, true)
  editor.check('允许全体成员')
  await editor.click('提交给发起人', () => editor.has('待验收的交付'))
  assert.ok(!editor.button('验收通过'))
  await lead.click('刷新协作', () => lead.button('验收通过'))
  assert.ok(lead.button('验收通过').disabled)
  lead.check('确认第 1 稿')
  await lead.click('验收通过', () => lead.has('已验收的交付'))
  await lead.click('移除 EditorB', () => lead.button('确认移除'))
  await lead.click('确认移除', () => !lead.button('移除 EditorB'))
  await editor.click('刷新协作', () => editor.has('访问权限已撤销'))
  assert.ok(!editor.has('青禾书店'))
  assert.equal(editor.d.querySelector('pre'), null)
})
