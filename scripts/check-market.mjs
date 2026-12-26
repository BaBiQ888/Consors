import { isEntry } from './is-entry.mjs'
// Portable, disposable end-to-end check. Only fixed fictional input crosses the
// local HTTP boundary. The real station, application launcher and Stripe keys
// are never used. Each worker runs the same entry point as a remote node.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { selfTest } from '../backend/dist/modules/tools/desktop.js'
import { launchInput, officeProof } from '../backend/dist/generated/documents.js'
import { executeDispatch, dispatchLeaseMs } from '../backend/dist/modules/organization/application/workers.js'
import { billingSelfTest } from '../backend/dist/modules/organization/billing.js'

const random = () => randomBytes(16).toString('hex')
const workerFile = fileURLToPath(new URL('./worker60.mjs', import.meta.url))
const runFile = promisify(execFile)

async function station(path, clock, onDelivery, signal) {
  const hub = openHub({ path, clock, invite: '' })
  const server = createServer()
  async function close() {
    if (server.listening) {
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await closed
    }
    hub.close()
  }
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const cfg = cloudSettings({ CONSORS_CLOUD_PORT: String(server.address().port) })
    const handle = createHandler(
      cfg,
      '<head></head>',
      () => assert.fail('外部请求已禁用'),
      undefined,
      hub,
    )
    server.on(
      'request',
      httpListener(async (req) => {
        if (new URL(req.url).pathname === '/api/worker60') {
          const command = await req.clone().json()
          if (command.op === 'complete') onDelivery(command)
        }
        return handle(req)
      }, cfg),
    )
    const auth = { origin: cfg.origin, 'x-consors': cfg.token }
    async function post(data, status = 200, worker = false) {
      const timeout = AbortSignal.timeout(12000)
      const r = await fetch(cfg.origin + (worker ? '/api/worker60' : '/api/cloud'), {
        method: 'POST',
        redirect: 'error',
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        headers: { 'content-type': 'application/json', ...(worker ? {} : auth) },
        body: JSON.stringify(data),
      })
      const output = await r.json()
      assert.equal(
        r.status,
        status,
        (data.command?.op || data.op || data.action) +
          ' · HTTP ' +
          r.status +
          ' · ' +
          (output.error || '未得到预期响应'),
      )
      return output
    }
    const run = (key) =>
      runFile(process.execPath, [workerFile, cfg.origin, '--once'], {
        signal,
        timeout: 15000,
        maxBuffer: 8192,
        env: { CONSORS_WORKER_KEY: key },
      })
    return { post, close, run }
  } catch (e) {
    await close()
    throw e
  }
}

export async function checkMarket({ signal, log = () => {} } = {}) {
  const checks = []
  const mark = (message) => {
    checks.push(message)
    log(message)
    signal?.throwIfAborted()
  }
  signal?.throwIfAborted()
  const input = await selfTest(launchInput)
  officeProof('docx')
  officeProof('xlsx')
  mark('Word、Excel 和文本写入临时目录，读回原文，拒绝重复写入')
  const dir = await mkdtemp(join(tmpdir(), 'consors-market-'))
  let host
  try {
    // Keep the test clock clear of month boundaries for the usage assertions.
    let now = Date.UTC(2026, 11, 18, 9)
    const clock = () => now
    const path = join(dir, 'market.sqlite')
    const deliveries = []
    function intercept(command) {
      if (!deliveries.length) now += dispatchLeaseMs + 1
      deliveries.push(command)
    }
    host = await station(path, clock, intercept, signal)
    const register = async (username) =>
      (await host.post({ action: 'register', username, password: random() })).session
    const owner = await register('市集负责人')
    const helper = await register('席位专员')
    const call = (session, module, command, status) =>
      host.post({ action: 'enterprise', module, command, session }, status)
    const org = (command, status) => call(owner, 59, command, status)
    const { tenant: team } = await org({ op: 'create', name: '周末市集' })
    const tenant = team.id
    const other = (await call(helper, 59, { op: 'create', name: '独立展会' })).tenant.id
    const dispatch = (command, status) => call(owner, 60, { tenant, ...command }, status)
    const bill = () => call(owner, 61, { tenant, op: 'summary' })
    const device = (command, status) => host.post(command, status, true)
    await call(helper, 60, { tenant, op: 'list' }, 403)
    await call(owner, 61, { tenant: other, op: 'summary' }, 403)
    await org({
      op: 'invite',
      tenant,
      version: team.version,
      username: '席位专员',
      role: 'operator',
    })
    const invitation = (await call(helper, 59, { op: 'list' })).invitations[0]
    await call(helper, 59, { op: 'join', invitation: invitation.id })
    await call(helper, 60, { tenant, op: 'register', name: '未授权节点' }, 403)
    await call(helper, 61, { tenant, op: 'summary' }, 403)
    mark('两个账号分属不同组织，受邀专员能派单，不能注册节点或查看账单')
    const a = await dispatch({ op: 'register', name: '节点甲' })
    const b = await dispatch({ op: 'register', name: '节点乙' })
    const command = { op: 'submit', tenant, kind: 'seats', requestId: random(), ...input }
    const { job } = await call(helper, 60, command)
    assert.equal((await call(helper, 60, command)).job.id, job.id)
    assert.equal((await bill()).units, 0)
    await assert.rejects(host.run(a.key), (e) => e.code === 1 && e.stderr.includes('租约'))
    assert.equal(deliveries.length, 1)
    assert.equal(deliveries[0].job, job.id)
    assert.equal((await bill()).units, 0)
    await host.close()
    host = undefined
    host = await station(path, clock, intercept, signal)
    await host.run(b.key)
    assert.equal(deliveries.length, 2)
    const [late, successful] = deliveries
    assert.notEqual(late.lease, successful.lease)
    assert.equal(successful.key, b.key)
    await device(late, 409)
    assert.equal((await device(successful)).duplicate, true)
    const queue = await dispatch({ op: 'list' })
    const done = queue.jobs.find((j) => j.id === job.id)
    assert.equal(done.status, 'done')
    assert.equal(done.attempts, 2)
    assert.equal(done.text, '东厅可预约 24 席。\n西厅可预约 8 席。\n可预约合计 32 席。')
    assert.equal((await call(helper, 60, { tenant: other, op: 'list' })).jobs.length, 0)
    mark('甲节点超时后重启临时站，乙节点接管同一单，合计 32 席')
    const second = await call(helper, 60, { ...command, requestId: random() })
    const { task } = await device({ op: 'claim', key: b.key })
    assert.equal(task.id, second.job.id)
    const current = (await org({ op: 'get', tenant })).tenant
    await org({ op: 'revoke', tenant, version: current.version, username: '席位专员' })
    await device(
      { op: 'complete', key: b.key, job: task.id, lease: task.lease, text: executeDispatch(task) },
      409,
    )
    await call(helper, 60, { tenant, op: 'list' }, 403)
    const audit = (await org({ op: 'get', tenant })).tenant.events
    assert.equal(audit.filter((event) => event.action === 'job.complete').length, 1)
    assert.doesNotMatch(JSON.stringify(audit), /东厅|西厅|可预约|春日市集|交接单/)
    const ledger = await bill()
    assert.equal(ledger.units, 1)
    assert.equal(ledger.estimateCents, 0)
    assert.equal(ledger.mode, 'off')
    mark('旧回执、重复提交和撤权后的交稿均未多记用量，只计 1 单')
    const payment = await billingSelfTest()
    assert.equal(payment.ok, true)
    mark('模拟支付回调通过签名校验，拒绝篡改，重复回调只处理一次')
    return {
      checks,
      text: done.text,
      attempts: done.attempts,
      units: ledger.units,
      estimateCents: ledger.estimateCents,
    }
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
    const result = await checkMarket({ log: (line) => console.log('✓ ' + line) })
    console.log(
      '\n' + result.text + '\n\n市集验收通过。临时站点已清理，未连接真实支付或启动外部应用。',
    )
  } catch (e) {
    console.error('市集验收未通过。', e.message)
    process.exitCode = 1
  }
}
