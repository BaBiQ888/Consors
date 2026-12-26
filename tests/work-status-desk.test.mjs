import { fillPrivate } from './office-inputs.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'

const client = 'a'.repeat(48)
const revision = 'a'.repeat(64)
const item = (owner, extra = {}) => ({
  source: 'duty',
  kind: 'private',
  label: '私聊',
  id: 'work1',
  root: 'work1',
  owner,
  state: 'done',
  step: '本次私聊已处理',
  reason: '',
  next: '回原任务查看交付',
  target: 'task1',
  updated: 1730000000000,
  ...extra,
})
const page = (items, extra = {}) => ({
  version: 1,
  revision,
  items,
  more: false,
  nextCursor: null,
  ...extra,
})
const unchanged = { version: 1, revision, unchanged: true }
const status = (ui) => ui.d.querySelector('.hr-status')?.textContent ?? ''

async function until(check) {
  for (let n = 0; n < 150; n++) {
    if (check()) return
    await wait()
  }
  assert.fail('工作状态未到预期')
}
async function uiFor(t, reply, { entries = false, jobs } = {}) {
  const calls = []
  const ops = []
  const settings = config({}, true)
  const duty = openDuty({ path: ':memory:', settings, transport: assert.fail })
  t.after(() => duty.close())
  const ui = await run(t, undefined, {
    client,
    html: gatewayPage(html, settings, true, false, false, entries),
    async fetch(url, opts) {
      const body = JSON.parse(opts.body)
      if (url === '/api/duty') {
        assert.equal(body.action, 'sync')
        const snapshot = duty.request(body)
        if (jobs && snapshot.jobs) snapshot.jobs = jobs
        return Response.json(snapshot)
      }
      assert.equal(url, '/api/harness')
      ops.push(body.op)
      if (body.op === 'sessions') return Response.json({ sessions: [] })
      if (body.op !== 'workStatus') return Response.json({ sessions: [], tasks: [], employees: [] })
      calls.push({ body, signal: opts.signal })
      const result = await reply(body, calls.length)
      return result instanceof Response ? result : Response.json(result)
    },
  })
  const choose = async (name, value) => {
    const field = ui.d.querySelector('[aria-label="' + name + '"]')
    assert.ok(field)
    field.value = value
    field.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
    await wait()
  }
  const open = async () => {
    await ui.click('经营工作台', 'nav button')
    await ui.click('工作状态', '.ws-menu button')
  }
  return { ...ui, open, choose, calls, ops }
}

test('M76 工作待办重新同步时区分等待、再次失败和成功，失败不能显示为空', async (t) => {
  const failed = () => Response.json({ error: '请核对工作状态筛选、版本和页大小。' }, { status: 400 })
  let respond = failed
  const ui = await uiFor(t, () => respond(), { entries: true })
  await ui.click('经营工作台')
  const overview = () => ui.d.querySelector('.ws-overview').textContent
  await until(() => overview().includes('重新同步') && !ui.btn('重新同步', '.ws-overview button').disabled)
  assert.doesNotMatch(overview(), /暂无待验收/)
  let release
  respond = () => new Promise((resolve) => { release = resolve })
  await ui.click('重新同步', '.ws-overview button')
  await until(() => release)
  assert.match(overview(), /正在同步工作待办/)
  assert.doesNotMatch(overview(), /重启|暂无待验收/)
  assert.equal(ui.btn('重新同步', '.ws-overview button').disabled, true)
  release(failed())
  await until(() => overview().includes('重新同步失败'))
  assert.match(overview(), /筛选/)
  respond = () => page([])
  await ui.click('重新同步', '.ws-overview button')
  await until(() => overview().includes('工作待办已同步'))
  assert.match(overview(), /暂无待验收/)
  assert.doesNotMatch(overview(), /失败|重启/)
  assert.ok(ui.calls.every(({ body }) => body.attention && !body.owner))
  assert.ok(ui.ops.every((op) => op === 'workStatus'))
})

test('M42 消息中心待办失联时不宣告空列表，重试成功才恢复未读数', async (t) => {
  let failed = false
  const ui = await uiFor(t, () => failed ? new Response(null, { status: 503 }) : page([]), { entries: true })
  await ui.click('经营工作台')
  await until(() => ui.d.querySelector('.ws-overview')?.textContent.includes('暂无待验收'))
  failed = true
  await ui.click('消息中心', '.ws-menu button')
  const panel = () => ui.d.querySelector('.m42')?.textContent ?? ''
  const bell = () => ui.d.querySelector('header .m42-bell').getAttribute('aria-label')
  await until(() => panel().includes('当前显示上次同步的待办'))
  assert.doesNotMatch(panel(), /暂无消息|暂无未读消息|没有符合筛选条件的消息/)
  assert.doesNotMatch(bell(), /0 条未读/)
  await ui.choose('消息来源', 'account')
  assert.match(panel(), /账号消息/)
  await ui.choose('消息来源', 'company')
  assert.doesNotMatch(panel(), /暂无消息/)
  failed = false
  await ui.click('重新同步', '.m42 button')
  await until(() => panel().includes('工作待办已同步'))
  assert.match(panel(), /暂无消息/)
  assert.match(bell(), /0 条未读/)
  assert.ok(ui.ops.every((op) => op === 'workStatus'))
})

test('M76 工作状态区分费用待核对与已核对，零元也算已核对，执行结果仍未知', async (t) => {
  const receipt = {
    owner: 'writer', kind: 'private', target: 'task1', status: 'uncertain',
    called: 1729999999000, updated: 1730000000000, name: 'model', engine: 'model',
  }
  const jobs = [
    { ...receipt, id: 'pending', estimate: 12345 },
    { ...receipt, id: 'zero', actual: 0 },
    { ...receipt, id: 'paid', actual: 98765 },
    { ...receipt, id: 'other', owner: 'another', actual: 0 },
    { ...receipt, id: 'uncalled', called: undefined },
  ]
  const uncertain = (id) => item('writer', {
    id, root: id, state: 'uncertain', step: '待核对回执',
    reason: '外部调用结果或用量不明', next: '先核对服务回执，避免重复执行',
  })
  const ui = await uiFor(t, () => page([
    ...['pending', 'zero', 'paid', 'other', 'uncalled', 'missing'].map(uncertain),
    { ...uncertain('paid'), source: 'harness', kind: 'harness', label: '自主派工' },
  ]), { jobs })
  await ui.open()
  await until(() => ui.all('.hr-status-list li').length === 7)
  const rows = ui.all('.hr-status-list li')
  assert.deepEqual(rows.map((row) => row.querySelector('.hr-tag').textContent), [
    '费用待核对', '费用已核对，执行结果未知', '费用已核对，执行结果未知',
    '待核对', '待核对', '待核对', '待核对',
  ])
  for (const row of rows) assert.match(row.textContent, /避免重复执行/)
  for (const row of rows.slice(1, 3)) assert.doesNotMatch(row.textContent, /待核对|用量不明|已完成/)
  assert.doesNotMatch(status(ui), /12345|98765/)
  assert.deepEqual(ui.company().duty.ledger.jobs, JSON.parse(JSON.stringify(jobs)))
  assert.ok(ui.ops.every((op) => op === 'workStatus'))
})

test('M76 工作状态同号跨来源独立，未变时保留，翻页替换，游标失效只提示重新读取', async (t) => {
  const ui = await uiFor(t, (_, n) => {
    const owner = ui.company().staff[0].id
    if (n === 1)
      return page(
        [
          item(owner, { raw: '绝不可见的正文' }),
          item(owner, {
            source: 'harness',
            kind: 'harness',
            root: 'root1',
            target: undefined,
            label: '自主派工',
            state: 'waiting',
            step: '等待同事反馈',
            reason: '还有一位同事尚未回复',
            next: '收到回信后继续',
            progress: '共用额度 3 / 12',
            origin: { kind: 'revision', id: 'rework1' },
            history: ['敏感观察'],
          }),
        ],
        { more: true, nextCursor: 'next.1' },
      )
    if (n === 2) return unchanged
    if (n === 3)
      return page(
        [
          item(owner, {
            id: 'work2',
            root: 'work2',
            kind: 'reply',
            label: '会议发言',
            step: '本次发言已完成',
            target: undefined,
          }),
        ],
        { more: true, nextCursor: 'next.2' },
      )
    if (n === 4) return Response.json({ error: '过期游标内部信息' }, { status: 400 })
    if (n === 5) return page([item(owner)], { more: true, nextCursor: 'next.3' })
    if (n === 6)
      return page([item(owner, { step: '不应跨版本展示' })], { revision: 'b'.repeat(64) })
    return page([])
  })
  await ui.open()
  await until(() => status(ui).includes('等待同事反馈'))
  assert.equal(ui.all('.hr-status-list > li').length, 2)
  assert.match(status(ui), /私聊已处理/)
  assert.match(
    status(ui),
    /项目返工.*rework1.*还有一位同事尚未回复.*收到回信后继续/,
  )
  assert.doesNotMatch(status(ui), /共用额度|绝不可见|敏感观察/)
  assert.ok(ui.btn('查看原任务', '.hr-status button'))
  assert.ok(ui.btn('查看工作单', '.hr-status button'))
  await ui.click('刷新首屏', '.hr-status button')
  await until(() => ui.calls.length === 2 && !ui.btn('下一页', '.hr-status button').disabled)
  assert.match(status(ui), /等待同事反馈/)
  await ui.click('下一页', '.hr-status button')
  await until(() => status(ui).includes('本次发言已完成'))
  assert.doesNotMatch(status(ui), /等待同事反馈|私聊已处理/)
  assert.ok(ui.btn('查看值班记录', '.hr-status button'))
  await ui.click('下一页', '.hr-status button')
  await until(() => status(ui).includes('重新翻页'))
  assert.ok(ui.btn('下一页', '.hr-status button').disabled)
  assert.ok(ui.btn('查看值班记录', '.hr-status button').disabled)
  assert.doesNotMatch(status(ui), /内部信息/)
  await ui.click('刷新首屏', '.hr-status button')
  await until(() => status(ui).includes('本次私聊已处理'))
  await ui.click('下一页', '.hr-status button')
  await until(() => status(ui).includes('重新翻页'))
  assert.doesNotMatch(status(ui), /不应跨版本展示/)
  await ui.click('刷新首屏', '.hr-status button')
  await until(() => status(ui).includes('暂无服务端工作记录'))
  const base = { op: 'workStatus', client, company: ui.company().id, limit: 20 }
  assert.deepEqual(
    ui.calls.map((c) => c.body),
    [
      base,
      { ...base, ifRevision: revision },
      { ...base, cursor: 'next.1' },
      { ...base, cursor: 'next.2' },
      base,
      { ...base, cursor: 'next.3' },
      base,
    ],
  )
})

test('M77 工作状态区分已补料的原单和历史分项，保留查看入口', async (t) => {
  const ui = await uiFor(t, () => {
    const root = item(ui.company().staff[0].id, {
      source: 'harness',
      kind: 'harness',
      label: '自主派工',
      target: undefined,
      state: 'history',
      step: '已补料续办',
      reason: '原单保留求助记录',
      next: '到员工后台查看续办记录',
    })
    return page([
      root,
      {
        ...root,
        id: 'part',
        owner: ui.company().staff[1].id,
        step: '根单已结束',
        reason: '本项曾求助',
        next: '到员工后台查看处理结果',
      },
    ])
  })
  await ui.open()
  await until(() => status(ui).includes('已补料续办'))
  const [root, part] = ui.all('.hr-status-list > li')
  assert.match(root.textContent, /历史工作单.*已补料续办.*员工后台查看续办记录/)
  assert.match(part.textContent, /历史分项.*根单已结束/)
  assert.match(status(ui), /手动刷新/)
  assert.doesNotMatch(status(ui), /需帮助|已完成/)
  assert.equal(ui.all('.hr-status-list button').length, 2)
  assert.ok(ui.btn('查看工作单', '.hr-status button'))
})

test('M78 工作状态只展示服务记录的验收结论，返工根单与同事分项各自保留查看入口', async (t) => {
  const ui = await uiFor(t, () => {
    const original = item(ui.company().staff[0].id, {
      source: 'harness',
      kind: 'harness',
      label: '自主派工',
      target: undefined,
      step: '已退回返工',
      next: '到员工后台查看退回记录和返工情况',
      review: { successor: '不显示关联编号' },
    })
    return page([
      original,
      {
        ...original,
        id: 'second',
        root: 'second',
        label: '自主派工 · 返工单',
        step: '已交稿，待验收',
        next: '到员工后台查看交稿，验收或退回返工',
        progress: '整单 4 / 10 轮',
        feedback: '不显示反馈',
        result: '不显示正文',
      },
      {
        ...original,
        id: 'third',
        root: 'third',
        step: '已验收',
        next: '到员工后台查看交稿和验收记录',
      },
      {
        ...original,
        id: 'part',
        owner: ui.company().staff[1].id,
        label: '自主派工 · 分项',
        step: '已交稿',
        next: '到员工后台查看交付',
      },
    ])
  })
  await ui.open()
  await until(() => status(ui).includes('已交稿，待验收'))
  const rows = ui.all('.hr-status-list > li')
  assert.deepEqual(
    rows.map((row) => row.querySelector('.hr-tag').textContent),
    ['已退回返工', '已交稿，待验收', '已验收', '已完成'],
  )
  assert.match(rows[1].textContent, /返工单.*查看交稿.*验收或退回/)
  assert.doesNotMatch(rows[1].textContent, /整单|4 \/ 10 轮/)
  assert.doesNotMatch(rows[3].textContent, /验收|退回|返工单/)
  assert.match(status(ui), /手动刷新/)
  assert.doesNotMatch(status(ui), /不显示|自动刷新/)
  assert.equal(ui.all('.hr-status-list button').length, 4)
  assert.ok(ui.ops.every((op) => op === 'workStatus' || op === 'sessions'))
})

test('M76 私聊会话另行展开才查本人状态，切换员工和收起取消请求，不提交表单', async (t) => {
  const delayed = Promise.withResolvers()
  const ui = await uiFor(t, (body, n) => {
    if (n === 1) return delayed.promise
    if (n === 2) return page([item(body.owner, { step: '仅本人可见' })])
    return new Promise(() => {})
  })
  await ui.click('查看阿言')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await fillPrivate(ui)
  ui.d.querySelector('.hr-session-note summary').click()
  await until(() => ui.ops.includes('sessions'))
  assert.equal(ui.calls.length, 0)
  assert.equal(ui.btn('查看工作状态', '.hr-session-note button').type, 'button')
  await ui.click('查看工作状态', '.hr-session-note button')
  await until(() => ui.calls.length === 1)
  const [first] = ui.calls
  const staff = ui.company().staff
  assert.equal(first.body.owner, staff.find((s) => s.name === '阿言').id)
  await ui.choose('私聊员工', staff[1].id)
  await until(() => first.signal.aborted)
  assert.equal(ui.calls.length, 1)
  await ui.click('查看工作状态', '.hr-session-note button')
  await until(() => status(ui).includes('仅本人可见'))
  assert.equal(ui.calls[1].body.owner, staff[1].id)
  delayed.resolve(page([item(first.body.owner, { step: '旧请求迟到' })]))
  await wait()
  assert.doesNotMatch(status(ui), /旧请求迟到/)
  await ui.click('刷新首屏', '.hr-status button')
  await until(() => ui.calls.length === 3)
  ui.d.querySelector('.hr-session-note summary').click()
  await until(() => ui.calls[2].signal.aborted)
  assert.equal(ui.d.querySelector('.grant input').checked, false)
  assert.ok(ui.ops.every((op) => op === 'sessions' || op === 'workStatus'))
})

test('M76 工作状态拒绝错人、异常版本、越界列表及错用未变回执，不能推测交付', async (t) => {
  const ui = await uiFor(t, ({ owner }, n) => {
    if (n === 1) return page([])
    if (n === 2) return page([item('stranger', { step: '他人私聊' })])
    if (n === 3) return unchanged
    if (n === 4) return page([item(owner)], { version: 2 })
    if (n === 5) return page(Array.from({ length: 21 }, (_, i) => item(owner, { id: 'job' + i })))
    if (n === 6) return page([item(owner, { state: 'invented' })])
    if (n === 7) return page([item(owner, { target: 'untrusted/path' })])
    return page([
      item(owner, {
        state: 'uncertain',
        step: '等待核账',
        reason: '模型结果不明',
        next: '核对回执后处理',
      }),
    ])
  })
  await ui.open()
  await until(() => status(ui).includes('暂无服务端工作记录'))
  const person = ui.company().staff[1]
  await ui.choose('按员工查看工作状态', person.id)
  for (let i = 2; i <= 7; i++) {
    await until(
      () =>
        ui.calls.length === i &&
        status(ui).includes('响应不匹配') &&
        !ui.btn('刷新首屏', '.hr-status button').disabled,
    )
    assert.equal(ui.calls.at(-1).body.owner, person.id)
    assert.doesNotMatch(status(ui), /暂无服务端工作记录|他人私聊|已完成/)
    await ui.click('刷新首屏', '.hr-status button')
  }
  await until(() => status(ui).includes('模型结果不明'))
  assert.match(status(ui), /待核对.*核对回执后处理/)
})

test('M76 只在首屏串行轮询，隐藏时停表，超时后拒收迟到回执并允许手动恢复', async (t) => {
  const slow = Promise.withResolvers()
  const ui = await uiFor(t, (_, n) => {
    if (n === 1) return page([item('owner', { state: 'running', step: '正在核对' })])
    if (n === 2) return unchanged
    if (n === 3) return slow.promise
    return page([item('owner', { step: '新回执' })])
  })
  const { w, d } = ui
  const timers = new Map()
  let handle = 500000
  const later = w.setTimeout.bind(w)
  const clear = w.clearTimeout.bind(w)
  w.setTimeout = (fn, ms, ...args) => {
    if (![5000, 10000].includes(ms)) return later(fn, ms, ...args)
    timers.set(++handle, { fn, ms })
    return handle
  }
  w.clearTimeout = (id) => {
    if (!timers.delete(id)) clear(id)
  }
  const fire = (ms) => {
    const matches = Array.from(timers).filter(([, timer]) => timer.ms === ms)
    assert.equal(matches.length, 1)
    const [[id, timer]] = matches
    timers.delete(id)
    void timer.fn()
  }
  const visibility = (hidden) => {
    Object.defineProperty(d, 'hidden', { value: hidden, configurable: true })
    d.dispatchEvent(new w.Event('visibilitychange'))
  }
  await ui.open()
  await until(() => status(ui).includes('正在核对'))
  visibility(true)
  assert.equal(timers.size, 0)
  visibility(false)
  fire(5000)
  // The stub counts a request before awaiting its response. React may still
  // show the enabled button until the unchanged response has been applied.
  await until(() => [...timers.values()].some((timer) => timer.ms === 5000))
  assert.equal(ui.calls.length, 2)
  assert.equal(timers.size, 1)
  assert.equal(ui.calls[1].body.ifRevision, revision)
  fire(5000)
  await until(() => ui.calls.length === 3 && ui.btn('刷新首屏', '.hr-status button').disabled)
  assert.equal(timers.size, 1)
  fire(10000)
  await until(() => status(ui).includes('读取工作状态超时'))
  assert.ok(ui.calls[2].signal.aborted)
  assert.equal(timers.size, 0)
  slow.resolve(page([item('owner', { step: '旧的超时回执' })]))
  await wait()
  assert.doesNotMatch(status(ui), /旧的超时回执/)
  await ui.click('刷新首屏', '.hr-status button')
  await until(() => status(ui).includes('新回执'))
  assert.equal(timers.size, 0)
  assert.equal(ui.calls.length, 4)
})

test('M93 诊断编号可与日志对照，拒绝夹带无效字段的定位码', async (t) => {
  const trace = 'e'.repeat(32)
  const ui = await uiFor(t, (_, n) => page([item('writer', { trace: n === 1 ? trace : '敏感正文' })]))
  await ui.open()
  await until(() => status(ui).includes(trace))
  await ui.click('刷新首屏', '.hr-status button')
  await until(() => status(ui).includes('未能更新工作状态'))
  assert.doesNotMatch(status(ui), /敏感正文/)
})
