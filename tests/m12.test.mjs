import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { calendar } from '../backend/dist/modules/workforce/application/schedule.js'
import { config } from '../backend/dist/http/gateway.js'
import { load } from './load.mjs'

const { reconcile } = await load('frontend/modules/platform/application/duty.ts')
const { daily } = await load('shared/domain/employees/operations.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const monday = new Date(2026, 11, 14, 8, 59, 59).getTime()
const hour = 3600000
const client = 'a'.repeat(48)
const input = {
  title: '交接纪要',
  prompt: '列出需要跟进的事项',
  owner: 'editor',
  role: '内容编辑',
  authorized: true,
  engine: 'extract',
  cadence: 'daily',
  time: '09:00',
  weekday: 1,
  mode: 'text',
  text: '团队周五需要提交文案。\n本周仍缺少产品图片。',
  profile: { tools: ['build_brief'], model: null, system: '' },
}
const request = (db, command = {}) =>
  db.request({ company: 'company1', client, action: 'sync', ...command })
const cmd = (operation, fields = {}) => ({ action: 'schedule', id: 'desk1', operation, ...fields })
const create = (fields) => cmd('create', { input: { ...input, ...fields } })
function open(t, options = {}) {
  const db = openDuty({
    path: ':memory:',
    settings: config({}, true),
    clock: () => monday,
    transport: () => assert.fail('本地计划不应访问外部模型'),
    ...options,
  })
  t.after(() => db.close())
  return db
}
async function delivered(db) {
  for (let i = 0; i < 100; i++) {
    const snap = request(db)
    if (snap.jobs.some((r) => r.status === 'done' && r.cycle)) return snap
    await wait(5)
  }
  assert.fail('没有收到周期任务交付')
}

test('M12 周一至周五和每周遵循本机日历，准点只执行一次', () => {
  const mondayNine = monday + 1000
  assert.equal(calendar(input, monday), mondayNine)
  assert.equal(calendar(input, mondayNine), mondayNine + 24 * hour)
  const work = { ...input, cadence: 'workdays' }
  const week = { ...input, cadence: 'weekly' }
  assert.equal(calendar(work, mondayNine + 4 * 24 * hour), mondayNine + 7 * 24 * hour)
  assert.equal(calendar(work, mondayNine + 6 * 24 * hour, -1), mondayNine + 4 * 24 * hour)
  assert.equal(calendar(week, mondayNine), mondayNine + 7 * 24 * hour)
  assert.equal(calendar(week, mondayNine, -1), mondayNine)
})

test('M12 计划严格限制本机摘录与明确授权，跨公司、跨客户端不可读写', (t) => {
  const db = open(t)
  for (const bad of [
    { authorized: false },
    { engine: 'model' },
    { profile: { ...input.profile, tools: [] } },
    { time: '24:00' },
    { time: {} },
    { cadence: 'fast' },
    { text: '' },
    { text: 'x'.repeat(8001) },
  ])
    assert.throws(() => request(db, create(bad)), { name: 'DutyError' })
  assert.equal(request(db, create()).schedules.length, 1)
  const snapshot = request(db, create())
  assert.equal(snapshot.schedules.length, 1)
  assert.equal(snapshot.jobs.length, 0)
  assert.ok(!JSON.stringify(snapshot).includes('产品图片'))
  assert.equal(request(db, { client: 'b'.repeat(48) }).schedules.length, 0)
  assert.equal(request(db, { company: 'other' }).schedules.length, 0)
  assert.throws(() => request(db, { ...cmd('preview', { run: 'go' }), company: 'x' }), /不存在/)
  assert.throws(() => request(db, create({ title: '新计划' })), /变更/)
})

test('M12 无页面自动触发，真实 Pi 交付原始行号，回填和重放均只有一份文件，副本不继承计划', async (t) => {
  let now = monday
  const db = open(t, { clock: () => now })
  request(db, create())
  db.tick()
  assert.equal(request(db).jobs.length, 0)
  now += 1000
  db.tick()
  db.tick()
  await wait(25)
  const snapshot = await delivered(db)
  assert.equal(snapshot.jobs.length, 1)
  const r = snapshot.jobs[0]
  assert.match(r.result.output.body, /产品图片。 〔第 2 行〕/)
  assert.equal(snapshot.totals.used, 0)
  assert.equal(snapshot.totals.held, 0)
  assert.equal(r.cycle.slot, now)
  assert.equal(snapshot.schedules[0].next, now + 24 * hour)
  const c = makeCompany('周期任务工作室', true)
  c.id = 'company1'
  c.staff[2].id = 'editor'
  reconcile(c, snapshot, [])
  reconcile(c, snapshot, [])
  assert.equal(c.tasks.length, 1)
  assert.equal(c.tasks[0].state, 'review')
  assert.match(c.tasks[0].work.body, /产品图片/)
  assert.deepEqual(c.duty.ack, [r.id])
  const received = request(db, { ack: [r.id] })
  assert.equal(received.jobs[0].result, undefined)
  reconcile(c, received, [r.id])
  assert.equal(c.duty.ack.length, 0)
  const backupCopy = restore(backup(c), [c])
  assert.equal(backupCopy.duty, undefined)
  assert.equal(backupCopy.tasks.length, 1)
  const brief = daily(c)
  assert.equal(brief.shipped.length, 1)
  assert.equal(brief.pending.length, 1)
  assert.equal(brief.calls.length, 0)
  assert.match(brief.output, /CEO 晨报/)
  assert.match(brief.output, /员工日报/)
  assert.match(brief.output, /交接纪要/)
})

test('M12 重启只补最近一次，保留未回收成果，重复重启不会再派单', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'consors-m12-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'duty.sqlite')
  let now = monday
  const reopen = () => open(t, { path, clock: () => now })
  const db = reopen()
  request(db, create())
  db.close()
  now += 76 * hour
  const boot = reopen()
  const deliveredOnce = await delivered(boot)
  assert.equal(deliveredOnce.jobs.length, 1)
  assert.equal(deliveredOnce.jobs[0].cycle.slot, monday + 1000 + 72 * hour)
  assert.equal(deliveredOnce.schedules[0].next, monday + 1000 + 96 * hour)
  boot.close()
  const fresh = reopen()
  fresh.tick()
  assert.equal(request(fresh).jobs.length, 1)
  assert.match(request(fresh).jobs[0].result.output.body, /产品图片/)
})

test('M12 试跑请求幂等，不改变下次时间，暂停终止排队并跳过过去的时间，撤销清除资料授权', (t) => {
  let now = monday
  const db = open(t, { clock: () => now })
  request(db, create())
  request(db, cmd('preview', { run: 'run1' }))
  const snap = request(db, cmd('preview', { run: 'run1' }))
  assert.equal(snap.jobs.length, 1)
  assert.equal(snap.schedules[0].next, monday + 1000)
  const paused = request(db, cmd('pause'))
  assert.equal(paused.jobs[0].status, 'cancelled')
  assert.equal(paused.schedules[0].next, null)
  assert.throws(() => request(db, cmd('preview', { run: 'run2' })), /恢复计划/)
  now += hour
  db.tick()
  assert.equal(request(db, cmd('resume')).schedules[0].next, monday + 1000 + 24 * hour)
  assert.equal(request(db, cmd('revoke')).schedules.length, 0)
  assert.throws(() => request(db, create()), /撤销/)
  now += 48 * hour
  db.tick()
  assert.equal(request(db).jobs.length, 1)
})

test('M12 同一时刻试跑和定时各执行一次，重发、重复调度及回填均不增单', async (t) => {
  let now = monday
  const db = open(t, { clock: () => now })
  const manual = cmd('preview', { run: 'sameSlot' })
  request(db, create())
  now += 1000
  request(db, manual)
  db.tick()
  db.tick()
  request(db, manual)
  for (let n = 0; n < 100 && !request(db).jobs.every((r) => r.status === 'done'); n++)
    await wait(10)
  const snap = request(db)
  assert.deepEqual(snap.jobs.map((r) => r.cycle.manual).sort(), [false, true])
  assert.ok(snap.jobs.every((r) => r.status === 'done' && r.cycle.slot === now))
  assert.equal(snap.schedules[0].next, now + 24 * hour)
  const company = makeCompany('同刻执行', true)
  company.id = 'company1'
  company.staff[2].id = 'editor'
  reconcile(company, snap, [])
  reconcile(company, snap, [])
  assert.equal(company.tasks.length, 2)
  assert.ok(company.tasks.some((task) => task.title.startsWith('定时')))
  assert.ok(company.tasks.some((task) => task.title.startsWith('手动')))
})

test('M12 动态值班资料只取本人近 24 小时回执状态，排除其他员工、正文和周期执行本身', async (t) => {
  const db = open(t, { clock: () => Date.now() + 1000 })
  for (const owner of ['editor', 'other']) {
    const id = 'run' + owner
    request(db, {
      action: 'submit',
      ticket: {
        id,
        target: id,
        kind: 'private',
        engine: 'extract',
        name: '本地摘录',
        role: '编辑',
        prompt: '总结',
        source: { id: 'doc', name: 'test', text: '员工个人私密资料。' },
        scope: { company: 'company1', owner, task: id, source: 'doc' },
      },
    })
  }
  await wait(25)
  request(db, create({ mode: 'activity', text: undefined }))
  request(db, cmd('preview', { run: 'brief1' }))
  const snap = await delivered(db)
  const body = snap.jobs.find((r) => r.cycle).result.output.body
  assert.match(body, /共更新 1 次普通值班任务/)
  assert.doesNotMatch(body, /个人私密资料/)
})

test('M12 React 面板经同源网关授权，关页后在数据库执行，重开可验收并撤销', async (t) => {
  const { build } = await import('esbuild')
  const { JSDOM, VirtualConsole } = await import('jsdom')
  const { createHandler } = await import('../backend/dist/http/gateway.js')
  const { outputFiles } = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
        import { createRoot } from 'react-dom/client'
        import { DutyClient } from './frontend/modules/platform/application/duty'
        import M12 from './frontend/modules/employees/views/OperationsPanel'
        import { makeCompany, storeKey } from './shared/domain/office/model'
        let c = makeCompany('晨报测试', true)
        c.id = 'company1'
        c.staff[2].id = 'editor'
        let data = JSON.parse(localStorage.getItem(storeKey)) || {active: c.id, companies:[c]}
        const root = createRoot(document.querySelector('#app'))
        const notify = msg => window.notice = msg
        const save = next => {
          data = next
          localStorage.setItem(storeKey, JSON.stringify(next))
          render()
        }
        const duty = window.hosted ? new DutyClient({read: () => data, save, notify}, notify) : undefined
        function render() {
          root.render(<M12 c={data.companies[0]} duty={duty} notify={notify}
            openTask={id=>window.chosen = id}
            mutate={fn=>{const next = structuredClone(data); fn(next.companies[0]); save(next); return true}} />)
        }
        window.read = () => data.companies[0]
        render()
        duty?.check(true)
      `,
    },
    jsx: 'automatic',
    bundle: true,
    write: false,
    format: 'iife',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const settings = config({}, true)
  let now = monday
  const db = open(t, { settings, clock: () => now })
  const html =
    '<!doctype html><html><head></head><body><div id="app"></div><script>' +
    outputFiles[0].text.replace(/<\/script/gi, '<\\/script') +
    '</script></body></html>'
  const handle = createHandler(settings, html, fetch, db)
  const origin = settings.origin
  const host = new URL(origin).host
  const response = await handle(new Request(origin + '/', { headers: { host } }))
  const page = await response.text()
  const invalid = await handle(
    new Request(origin + '/api/duty', {
      method: 'POST',
      headers: { host, origin, 'content-type': 'application/json', 'x-consors': 'bad' },
      body: JSON.stringify({ client, company: 'company1', ...create() }),
    }),
  )
  assert.equal(invalid.status, 403)
  const errors = []
  t.after(() => assert.deepEqual(errors, []))
  async function waitFor(check) {
    for (let i = 0; i < 100; i++) {
      if (check()) return
      await wait(12)
    }
    assert.fail('面板状态超时 ' + JSON.stringify(errors))
  }
  async function mount(saved, hosted = true) {
    const console = new VirtualConsole()
    console.on('jsdomError', (e) => errors.push(e.message))
    const { window: w } = new JSDOM(hosted ? page : html, {
      url: origin,
      runScripts: 'dangerously',
      virtualConsole: console,
      beforeParse(w) {
        w.hosted = hosted
        w.TextEncoder = TextEncoder
        w.TextDecoder = TextDecoder
        w.structuredClone = structuredClone
        w.localStorage.setItem('consors:duty:v1', client)
        if (saved) w.localStorage.setItem('consors:workspaces:v1', saved)
        w.fetch = (path, init) => {
          assert.equal(path, '/api/duty')
          assert.ok(hosted)
          return handle(
            new Request(origin + path, {
              ...init,
              signal: undefined,
              headers: { ...init.headers, host, origin },
            }),
          )
        }
      },
    })
    t.after(() => w.close())
    const button = (label) =>
      [...w.document.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
    const click = async (label) => {
      await waitFor(() => button(label) && !button(label).disabled)
      button(label).click()
      await wait(12)
    }
    const authorize = async () => {
      await click('新建周期任务')
      assert.equal(button('载入选题会示例'), undefined)
      async function fill(label, value) {
        const el = w.document.querySelector('[aria-label="' + label + '"]')
        assert.ok(el, label)
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
        const kind = el instanceof w.HTMLSelectElement ? 'change' : 'input'
        el.dispatchEvent(new w.Event(kind, { bubbles: true }))
        await wait(12)
      }
      await fill('周期资料范围', 'text')
      await fill('周期任务要求', '列出需要跟进的事项')
      await fill('周期授权文本', '选题会决定周五前提交采访授权清单。')
      assert.ok(button(hosted ? '保存并启用' : '立即执行').disabled)
      w.document.querySelector('.m12 input[type=checkbox]').click()
      await wait(12)
    }
    await waitFor(() => button('新建周期任务'))
    return { w, click, authorize }
  }
  now = new Date(2026, 11, 14, 8, 29, 59).getTime()
  const ui = await mount()
  await ui.authorize()
  await ui.click('保存并启用')
  await waitFor(() => ui.w.read().duty?.ledger.schedules.length === 1)
  const saved = ui.w.localStorage.getItem('consors:workspaces:v1')
  assert.equal(saved.includes('采访授权清单'), false)
  ui.w.close()
  now += 1000
  db.tick()
  await delivered(db)
  const fresh = await mount(saved)
  await waitFor(() => fresh.w.read().tasks.length === 1)
  const task = fresh.w.read().tasks[0]
  assert.equal(task.state, 'review')
  assert.match(task.work.body, /选题会/)
  await fresh.click('查看')
  assert.equal(fresh.w.chosen, task.id)
  await fresh.click('周期任务')
  await fresh.click('暂停计划')
  await fresh.click('恢复计划')
  await fresh.click('撤销授权')
  await fresh.click('确认撤销')
  assert.equal(request(db).schedules.length, 0)
  const single = await mount(null, false)
  await single.authorize()
  await single.click('立即执行')
  await waitFor(() => single.w.read().tasks.length === 1)
  assert.equal(single.w.read().tasks[0].state, 'review')
  assert.equal(single.w.read().duty, undefined)
})
