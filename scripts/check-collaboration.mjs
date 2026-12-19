import { isEntry } from './is-entry.mjs'
// Exercise the actual HTTP entry point, login and durable worker in a disposable
// station. Never load the user's environment file or open the configured station.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'

const key = () => randomBytes(16).toString('hex')
async function station(path, clock) {
  const hub = openHub({ path, clock, invite: '' })
  const server = createServer()
  const close = async () => {
    if (server.listening) {
      const ending = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await ending
    }
    hub.close()
  }
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const cfg = cloudSettings({ CONSORS_CLOUD_PORT: String(server.address().port) })
    const handler = createHandler(
      cfg,
      '<head></head>',
      () => {
        throw Error('自检禁止外部请求')
      },
      undefined,
      hub,
    )
    server.on('request', httpListener(handler, cfg))
    const page = await fetch(cfg.origin, { redirect: 'error', signal: AbortSignal.timeout(8000) })
    const token = (await page.text()).match(
      /<meta name="consors-cloud" data-token="([a-f0-9]{48})">/,
    )?.[1]
    assert.ok(token, '未获取同步站页面授权')
    async function post(data, status = 200) {
      const res = await fetch(cfg.origin + '/api/cloud', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: { origin: cfg.origin, 'X-Consors': token, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      assert.equal(
        res.status,
        status,
        [data.action, data.op].filter(Boolean).join('/') +
          ' 返回 HTTP ' +
          res.status +
          '，预期 ' +
          status,
      )
      return res.json()
    }
    return { post, close }
  } catch (e) {
    await close()
    throw e
  }
}

export async function checkCollaboration(progress = () => {}) {
  const dir = await mkdtemp(join(tmpdir(), 'consors-relay-'))
  const path = join(dir, 'check.sqlite')
  let now = Date.now(),
    host
  const clock = () => now
  const post = (...args) => host.post(...args)
  const collab = (session, op, fields = {}, status) =>
    post({ action: 'collab', session, op, ...fields }, status)
  const inbox = async (session) => (await post({ action: 'inbox', session })).items
  try {
    host = await station(path, clock)
    const a = { username: '演练甲', password: key() },
      b = { username: '演练乙', password: key() }
    const owner = (await post({ action: 'register', ...a })).session
    let editor = (await post({ action: 'register', ...b })).session
    const { item: order } = await collab(owner, 'create', {
      title: '售后口径复核',
      goal: '退款时限是多久',
      text: '登记售后请求。\n退款将在审核通过后 3 个工作日内原路退回。',
    })
    const { id } = order
    await collab(owner, 'invite', {
      id,
      version: order.version,
      username: b.username,
      role: 'editor',
    })
    await collab(editor, 'get', { id }, 404)
    assert.ok((await inbox(editor)).some((n) => n.module === 41 && !n.target))
    const { invitations } = await collab(editor, 'list')
    const { item: member } = await collab(editor, 'join', { id: invitations[0].id })
    const { item: assigned } = await collab(owner, 'assign', {
      id,
      version: member.version,
      username: b.username,
    })
    progress('两账号邀请、加入与派工通过，加入前无法读取原文')
    const workspaceRef = { id, version: assigned.version }
    const task = {
      action: 'jobs',
      session: editor,
      op: 'create',
      id: key(),
      title: assigned.title,
      text: assigned.text,
      goal: assigned.goal,
      delay: 60,
      confirmed: true,
      workspaceRef,
    }
    await post({ ...task, id: key(), workspaceRef: { id, version: member.version } }, 409)
    assert.equal((await post(task)).job.status, 'queued')
    assert.equal((await post(task)).job.id, task.id)
    await post({ action: 'logout', session: editor })
    await post({ action: 'inbox', session: editor }, 401)
    await host.close()
    host = undefined
    now += 61000
    host = await station(path, clock)
    // Wait for the server to finish its own work BEFORE anyone logs back in.
    for (let i = 0; i < 200; i++) {
      if ((await post({ action: 'jobsHealth' })).ready) break
      await sleep(50)
    }
    editor = (await post({ action: 'login', ...b })).session
    const get = { action: 'jobs', op: 'get', id: task.id }
    await post({ ...get, session: owner }, 404)
    let job
    for (let i = 0; i < 200; i++) {
      job = (await post({ ...get, session: editor })).job
      if (!['queued', 'running'].includes(job.status)) break
      await sleep(50)
    }
    assert.equal(job.status, 'done')
    assert.deepEqual(job.workspaceRef, workspaceRef)
    assert.match(job.body, /3 个工作日内原路退回。 〔第 2 行〕/)
    assert.equal(
      (await inbox(editor)).filter((n) => n.module === 40 && n.target === job.id).length,
      1,
    )
    assert.ok(!(await inbox(owner)).some((n) => n.module === 40))
    progress(
      '旧版本被拒绝，重复接单只执行一份。退出账号、重启同步站并推进演练时钟后已收到带行号的稿件',
    )
    const { item: review } = await collab(editor, 'submit', { ...workspaceRef, text: job.body })
    assert.equal(review.state, 'review')
    const notices = await inbox(owner)
    assert.ok(notices.some((n) => n.module === 41 && n.target === id && n.level === 'action'))
    assert.doesNotMatch(JSON.stringify(notices), /售后|原路退回|演练乙/)
    await collab(owner, 'approve', workspaceRef, 409)
    const { item: revision } = await collab(owner, 'return', {
      id,
      version: review.version,
      text: '请补充审核前提。',
    })
    assert.equal(revision.state, 'changes')
    const { item: second } = await collab(editor, 'submit', {
      id,
      version: revision.version,
      text: job.body + '\n以审核通过为准。',
    })
    const { item: done } = await collab(owner, 'approve', { id, version: second.version })
    assert.equal(done.state, 'done')
    assert.equal(done.drafts.length, 2)
    assert.match(done.delivery, /以审核通过为准/)
    await collab(owner, 'revoke', { id, version: done.version, username: b.username })
    await collab(editor, 'get', { id }, 404)
    assert.ok(!(await inbox(editor)).some((n) => n.module === 41))
    await post({ ...task, id: key(), session: editor }, 404)
    progress('通知、退回修改、二次交稿、验收与撤权通过，撤权后协作单和关联消息不可见')
  } finally {
    try {
      await host?.close()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
}

if (isEntry(import.meta.url)) {
  try {
    await checkCollaboration((message) => console.log('✓', message))
    console.log('协作自检通过。已移除临时站点与演练数据。')
  } catch (error) {
    console.error('协作自检失败。', error.message)
    process.exitCode = 1
  }
}
