import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { api } from '../shared/dist/contracts/api.js'
import { renderPage } from '../shared/dist/contracts/session.js'
import { load } from './load.mjs'

const bundle = await build({
  stdin: {
    contents: `
      import {createRoot} from 'react-dom/client'
      import {EntryConsent} from './frontend/modules/employees/views/EntryConsent'
      const root = createRoot(document.querySelector('main'))
      window.show = () => root.render(window.props ? <EntryConsent {...window.props} /> : null)
      window.closeRoot = () => root.unmount()
    `,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  format: 'iife',
  minify: true,
})

async function until(read) {
  for (let n = 0; n < 100; n++) {
    if (read()) return
    await pause(10)
  }
  assert.fail('等待自主授权面板超时')
}

const company = () => ({
  id: 'studio',
  staff: [
    { id: 'a', name: '林', role: '编辑' },
    { id: 'b', name: '何', role: '复核' },
    { id: 'c', name: '姚', role: '运营' },
  ],
  m14: {
    installed: [
      {
        issuer: 'studio',
        owners: ['a'],
        item: { id: 'dates', type: 'skill', name: '核对日期', about: '查日期' },
      },
      { issuer: 'other', owners: ['a'], item: { id: 'other', type: 'mcp', name: '外部工具' } },
    ],
  },
  duty: { ledger: { limits: { '': { calls: 8 } }, totals: { used: 0, held: 0 }, jobs: [] } },
})

async function screen(t, options = {}) {
  const errors = []
  const page = renderPage('<head></head><main></main>', {
    duty: true,
    entryWork: 1,
    agentRuntime: ['harness'],
    token: 'page',
    model: 'writer',
    models: ['writer'],
    destination: 'https://model.invalid',
    routes: [{ alias: 'writer', model: 'real-writer', destination: 'https://model.invalid' }],
  })
  const dom = new JSDOM(page, {
    url: 'https://local.invalid/',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window
  const d = w.document
  const requests = []
  const submitted = []
  w.localStorage.setItem('consors:duty:v1', 'e'.repeat(48))
  assert.equal(d.querySelector('meta[name=consors-duty]').dataset.entryWork, '1')
  w.structuredClone = structuredClone
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.Blob = Blob
  Object.defineProperty(w.crypto, 'subtle', { value: globalThis.crypto.subtle })
  w.AbortSignal = AbortSignal
  w.AbortController = AbortController
  w.fetch = async (path, opts) => {
    assert.equal(path, api.agentRuntime)
    const { source, command } = JSON.parse(opts.body)
    requests.push(command)
    const receipt =
      command.op === 'sessions'
        ? {
            sessions: command.owners.map((owner) => ({
              owner,
              id: 's' + owner,
              preference: '偏好' + owner,
            })),
          }
        : await (options.respond?.(command) ?? { accepted: true, id: command.id })
    return Response.json({ version: 1, action: command.op, source, receipt })
  }
  w.eval(bundle.outputFiles[0].text)
  t.after(() => {
    w.closeRoot()
    w.close()
    assert.deepEqual(errors, [])
  })
  const props = {
    c: company(),
    owner: 'a',
    members: ['a', 'b'],
    origin: { kind: 'meeting', id: 'meeting', version: 'a'.repeat(64), topic: 1 },
    material: '本次资料',
    goal: '核对日期',
    onSubmitted: (id) => submitted.push(id),
    ...options.props,
  }
  const find = (label) => d.querySelector('[aria-label="' + label + '"]')
  const button = (name) => [...d.querySelectorAll('button')].find((e) => e.textContent === name)
  async function click(el) {
    assert.ok(el && !el.disabled, '缺少控件或不可用 ' + d.body.textContent.slice(0, 100))
    el.click()
    await pause(15)
  }
  // One button authorizes the order (M118). A card appears only when the
  // owner must decide; this fixture has a small allowance and no prices.
  const main = (name = '派工') => button(name)
  const card = () => d.querySelector('.office-confirm')
  const ready = (name) => until(() => main(name) && !main(name).disabled)
  const confirm = () => ready()
  const ask = async (name) => {
    await ready(name)
    await click(main(name))
    await until(card)
  }
  const submit = async (name) => {
    await click(main(name))
    if (button('确认派工')) await click(button('确认派工'))
  }
  async function render(value) {
    w.props = value
    w.show()
    await pause(15)
  }
  await render(props)
  await until(() => find('本次自主授权'))
  return {
    w,
    d,
    find,
    click,
    confirm,
    submit,
    button,
    main,
    card,
    ask,
    ready,
    props,
    render,
    requests,
    submitted,
  }
}

test('M81 M118 原入口只授权负责人，资料默认附上可取消，不带记忆、工具和其他公司资料，需拍板时说明原因', async (t) => {
  const u = await screen(t)
  await u.ready()
  assert.equal(u.find('自主决策上限'), null)
  assert.doesNotMatch(u.d.body.textContent, /决策上限|轮次|每轮/)
  assert.equal(u.find('附带本次资料').checked, true)
  assert.equal(u.find('允许何参与本单').checked, false)
  assert.equal(u.find('允许姚参与本单'), null)
  assert.doesNotMatch(u.d.body.textContent, /外部工具/)
  assert.equal(u.find('授权本次自主工作'), null)
  await u.click(u.find('附带本次资料'))
  await u.ask()
  assert.match(u.card().textContent, /额度只剩 8 次/)
  assert.match(u.card().textContent, /第一次需要你同意/)
  assert.match(u.card().textContent, /没有配置单价/)
  assert.equal(u.requests.filter((r) => r.op === 'submit').length, 0)
  await u.click(u.button('先不派'))
  assert.equal(u.card(), null)
  await u.submit()
  const [read, cmd] = u.requests
  assert.deepEqual(read.owners, ['a'])
  assert.equal(cmd.op, 'submit')
  assert.equal(cmd.engine, 'model')
  assert.equal(cmd.limit, 24)
  assert.deepEqual(cmd.origin, u.props.origin)
  assert.deepEqual(
    cmd.employees.map((p) => p.id),
    ['a'],
  )
  assert.deepEqual(cmd.routes, [
    { owner: 'a', alias: 'writer', model: 'real-writer', destination: 'https://model.invalid' },
  ])
  assert.deepEqual(cmd.preferences, [{ owner: 'a', text: '偏好a' }])
  assert.equal(cmd.source, '')
  assert.equal(cmd.memories, undefined)
  assert.equal(cmd.experience, undefined)
  assert.deepEqual(cmd.grants, [])
  assert.equal(cmd.approved, true)
  assert.deepEqual(u.submitted, [cmd.id])
  assert.equal(u.w.sessionStorage.length, 0)
  assert.equal(u.w.localStorage.getItem('consors:harness:v1:studio'), '1')
})

test('M81 内置文字工具按员工勾选，撤权清空本单选择，网页工具和其他公司权限不带入', async (t) => {
  const { localCatalog } = await load('shared/domain/tools/skills.ts')
  const c = company()
  c.m14.installed = localCatalog.map((item) => ({
    item, issuer: item.id === 'mask' ? 'other' : c.id, owners: ['a', 'b'],
  }))
  c.staff[1].agent = { model: '', system: '', tools: ['draft_markdown'] }
  const u = await screen(t, { props: { c } })
  await u.ready()
  const actions = () => u.find('会议行动清单授权给林')
  assert.ok(actions().closest('details').open)
  assert.equal(actions().checked, false)
  assert.equal(u.find('网页正文授权给林'), null)
  assert.equal(u.find('文档脱敏授权给林'), null)
  await u.click(u.find('允许何参与本单'))
  await u.ready()
  assert.equal(u.find('会议行动清单授权给何'), null)
  assert.ok(u.find('表格排版授权给何'))
  await u.click(actions())
  await u.ask()
  const revoked = structuredClone(c)
  revoked.m14.installed.find((v) => v.item.id === 'actions').owners = []
  await u.render({ ...u.props, c: revoked })
  assert.equal(actions(), null)
  assert.equal(u.card(), null)
  await u.render(u.props)
  assert.equal(actions().checked, false)
  await u.click(actions())
  await u.confirm()
  await u.submit()
  const { grants } = u.requests.find((r) => r.op === 'submit')
  assert.deepEqual(grants, [{
    kind: 'local', id: 'local:actions', item: localCatalog.find((item) => item.id === 'actions'), owners: ['a'],
  }])
})

test('M81 明确选择参与人、资料和每位员工的工具，变更内容或工作版本撤下待确认卡', async (t) => {
  const u = await screen(t)
  await u.ask()
  await u.click(u.find('附带本次资料'))
  assert.equal(u.card(), null)
  await u.click(u.find('允许何参与本单'))
  await u.ready()
  await u.click(u.d.querySelector('details input[type=checkbox]'))
  await u.ask()
  await u.render({ ...u.props, origin: { ...u.props.origin, version: 'b'.repeat(64) } })
  await u.ready()
  assert.equal(u.card(), null)
  assert.equal(u.find('允许何参与本单').checked, false)
  assert.equal(u.find('附带本次资料').checked, true)
  await u.click(u.find('允许何参与本单'))
  await u.ready()
  await u.click(u.d.querySelector('details input[type=checkbox]'))
  await u.confirm()
  await u.submit()
  const cmd = u.requests.find((r) => r.op === 'submit')
  assert.deepEqual(
    cmd.employees.map((p) => p.id),
    ['a', 'b'],
  )
  assert.equal(cmd.source, u.props.material)
  assert.deepEqual(
    cmd.grants.map((g) => [g.id, g.owners]),
    [['skill:dates', ['a']]],
  )
  assert.equal(cmd.origin.version, 'b'.repeat(64))
  assert.equal(u.find('允许何参与本单').checked, false)
})

test('M81 断线或不匹配回执只读核对，重开仍保留原单号，空结果后手工重试同号', async (t) => {
  let attempts = 0
  const u = await screen(t, {
    respond(cmd) {
      if (cmd.op === 'entry')
        return { version: 1, revision: 'b'.repeat(64), items: [], more: false }
      if (!attempts++) throw Error('模拟中断')
      return { accepted: true, id: 'wrong' }
    },
  })
  await u.confirm()
  await u.submit()
  const original = u.requests.at(-1).id
  assert.match(u.d.body.textContent, /接单结果未知/)
  assert.equal(u.button('派工'), undefined)
  assert.doesNotMatch(JSON.stringify(u.w.sessionStorage), /本次资料|偏好|核对日期/)
  await u.render(null)
  await u.render(u.props)
  assert.equal(u.requests.filter((r) => r.op === 'submit').length, 1)
  await u.click(u.button('核对接单'))
  const query = u.requests.find((r) => r.op === 'entry')
  assert.equal(query.id, original)
  assert.deepEqual(query.origin, { kind: 'meeting', id: 'meeting', topic: 1 })
  await u.confirm()
  await u.submit()
  assert.deepEqual(
    u.requests.filter((r) => r.op === 'submit').map((r) => r.id),
    [original, original],
  )
  assert.deepEqual(u.submitted, [])
  assert.match(u.d.body.textContent, /接单结果未知/)
})

test('M81 出现权限、页面令牌和项目预算变化时不发单', async (t) => {
  let writable = true
  const u = await screen(t, { props: { canWrite: () => writable } })
  await u.confirm()
  writable = false
  await u.submit()
  writable = true
  await u.confirm()
  u.d.querySelector('meta[name=consors-duty]').dataset.token = 'rotated'
  await u.submit()
  u.props.c.duty.ledger.limits.meeting = { calls: 0 }
  await u.render(u.props)
  assert.ok(u.main().disabled)
  assert.equal(u.requests.filter((r) => r.op === 'submit').length, 0)
})

test('M81 周期计划只核对单人和固定材料，不会同时创建即时工作单', async (t) => {
  const orders = []
  const u = await screen(t, {
    props: {
      origin: { kind: 'schedule', id: 'daily' },
      schedule: { summary: '每天一次，最多两次', submit: async (order) => orders.push(order) },
    },
  })
  await u.ready('创建自主计划')
  u.props.c.duty.ledger.limits.daily = { calls: 0 }
  await u.render(u.props)
  assert.ok(u.main('创建自主计划').disabled, '计划尚未生成版本时也要检查本计划额度')
  delete u.props.c.duty.ledger.limits.daily
  await u.render(u.props)
  await u.ready('创建自主计划')
  assert.equal(u.find('自主工作目标').readOnly, true)
  assert.equal(u.find('本次自主资料').readOnly, true)
  assert.equal(u.find('允许何参与本单'), null)
  // A schedule repeats its calls, so it is always confirmed once.
  await u.ask('创建自主计划')
  assert.match(u.card().textContent, /按周期反复调用模型/)
  await u.click(u.button('确认派工'))
  assert.deepEqual(u.submitted, ['daily'])
  assert.equal(orders[0].source, u.props.material)
  assert.equal(orders[0].limit, 24)
  assert.equal(u.find('自主决策上限'), null)
  assert.doesNotMatch(u.d.body.textContent, /决策上限|轮次|每轮/)
  assert.equal(orders[0].employees.length, 1)
  assert.equal(orders[0].grants.length, 0)
  assert.equal(u.requests.filter((r) => r.op !== 'sessions').length, 0)
})

test('M81 已接单但回执丢失，按原单号核对后恢复状态，不再提交', async (t) => {
  let order
  const u = await screen(t, {
    respond(cmd) {
      if (cmd.op === 'submit') {
        order = cmd
        throw Error('响应丢失')
      }
      return {
        version: 1,
        revision: 'c'.repeat(64),
        more: false,
        items: [
          {
            id: order.id,
            owner: order.owner,
            origin: order.origin,
            goal: order.goal,
            phase: 'waiting',
            result: '',
            created: 1,
            updated: 2,
            open: true,
            used: 2,
            limit: order.limit,
            next: '等待同事回复',
            usage: { input: 7, output: 3, unknown: 0 },
          },
        ],
      }
    },
  })
  await u.confirm()
  await u.submit()
  await u.click(u.button('核对接单'))
  await u.ready()
  assert.deepEqual(u.submitted, [order.id])
  assert.equal(u.w.sessionStorage.length, 0)
  assert.equal(u.requests.filter((r) => r.op === 'submit').length, 1)
  assert.equal(u.card(), null)
})

test('M83 原入口同一标识换定义和跨页停用插件时清空勾选与许可', async (t) => {
  const u = await screen(t)
  const choice = () => u.d.querySelector('details input[type=checkbox]')
  await u.ready()
  await u.click(choice())
  await u.ask()
  assert.ok(choice().checked && u.card())
  const c = company()
  c.m14.installed[0].item.body = '核对更新后的日期。'
  await u.render({ ...u.props, c })
  await u.ready()
  assert.equal(u.card(), null)
  assert.equal(choice().checked, false)
  await u.click(choice())
  await u.ask()
  u.w.dispatchEvent(new u.w.StorageEvent('storage', { key: 'consors:plugins:v1:studio' }))
  await until(() => !u.card() && !choice().checked)
  assert.equal(u.requests.filter((r) => r.op === 'submit').length, 0)
})

test('M81 本单手动选择长期记忆和个人经验，刷新及换人撤销选择，仅提交本人引用', async (t) => {
  const revision = 'e'.repeat(32)
  const u = await screen(t, {
    respond(cmd) {
      if (cmd.op === 'memoryIndex') return {
        items: cmd.members.map((member) => ({ ...member, revision, titles: ['仅本人可用的标题'] })),
      }
      if (cmd.op === 'experience') return { entries: [{
        owner: cmd.owner, session: cmd.session, id: 'method', source: 'prior',
        kind: 'manual', created: 1, text: '先查验签字时间',
      }] }
    },
  })
  await u.ready()
  const panel = () => u.find('选择本单记忆和经验')
  assert.equal(u.requests.some((r) => r.op === 'memoryIndex'), false)
  await u.click(panel())
  const allow = () => u.find('允许林查阅长期记忆')
  await until(allow)
  assert.equal(allow().checked, false)
  await u.click(allow())
  await u.ask()
  await u.click(u.button('刷新记忆目录'))
  await until(allow)
  assert.equal(u.card(), null)
  assert.equal(allow().checked, false)
  await u.click(allow())
  await u.click(u.find('允许何参与本单'))
  await u.ready()
  assert.equal(panel().checked, false)
  await u.click(panel())
  await until(allow)
  assert.equal(allow().checked, false)
  await u.click(allow())
  await u.click(u.button('查看何的经验'))
  const select = u.find('给何授权工作经验')
  select.value = 'method'
  select.dispatchEvent(new u.w.Event('change', { bubbles: true }))
  await u.confirm()
  await u.submit()
  const order = u.requests.find((r) => r.op === 'submit')
  assert.deepEqual(order.memories, [{ owner: 'a', session: 'sa', revision }])
  assert.deepEqual(order.experience, [{ owner: 'b', session: 'sb', id: 'method' }])
  assert.doesNotMatch(JSON.stringify(order), /签字时间|仅本人可用/)
  await u.ready()
  assert.equal(panel().checked, false)
})

test('M118 额度足够、服务商已同意、模型按免费处理时一键派工，不出确认卡', async (t) => {
  const c = company()
  c.duty.ledger.limits[''] = { calls: 100 }
  c.autonomy = { providers: ['https://model.invalid'], free: ['writer'] }
  const u = await screen(t, { props: { c } })
  await u.ready()
  assert.equal(u.requests.filter((r) => r.op === 'submit').length, 0)
  await u.click(u.main())
  assert.equal(u.card(), null)
  const cmd = u.requests.find((r) => r.op === 'submit')
  assert.ok(cmd)
  assert.equal(cmd.approved, true)
  assert.deepEqual(u.submitted, [cmd.id])
})
