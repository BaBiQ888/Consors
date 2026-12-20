import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { renderPage } from '../shared/dist/contracts/session.js'
import { api } from '../shared/dist/contracts/api.js'

const bundle = await build({
  stdin: {
    contents: `
      import {createRoot} from 'react-dom/client'
      import {EntryWork} from './frontend/modules/employees/views/EntryWork'
      import {EntryContext} from './frontend/modules/employees/hooks/entryClient'
      const root = createRoot(document.querySelector('main'))
      window.show = () => root.render(<EntryContext.Provider value={{canWrite: () => window.allowed}}>
        <EntryWork {...window.props} />
      </EntryContext.Provider>)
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

async function until(condition) {
  for (let n = 0; n < 100; n++) {
    if (condition()) return
    await pause(10)
  }
  assert.fail('等待原入口补证面板超时')
}

const version = 'a'.repeat(64)
const origin = { kind: 'schedule', id: 'weekly', version }

async function screen(t, options = {}) {
  const errors = []
  const page = renderPage('<head></head><main></main>', {
    duty: true, entryWork: 1, entryFeedback: options.legacy ? undefined : 1,
    agentRuntime: ['harness'], token: 'page', model: 'writer', models: ['writer'],
    destination: 'https://model.invalid',
    routes: [{ alias: 'writer', model: 'editor', destination: 'https://model.invalid' }],
  })
  const dom = new JSDOM(page, {
    url: 'https://local.invalid/',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window
  const d = w.document
  const requests = []
  const expires = Date.now() + 50000
  const item = {
    id: 'root', owner: 'lin', origin, goal: '核对开放日', result: '',
    phase: 'listening', open: true, created: 10, updated: 11, used: 1, limit: 4,
    next: '等待证据', usage: { input: 20, output: 4, unknown: 0 },
    wake: { owner: 'lin', kind: 'evidence', quiet: true, received: false, pending: 1, expires },
    ...options.item,
  }
  const wait = {
    id: item.id, owner: item.owner, version: 'subscription', revision: 3,
    reason: '请核实周五开馆。', expires, quiet: true,
  }
  w.localStorage.setItem('consors:duty:v1', 'e'.repeat(48))
  w.AbortSignal = AbortSignal
  w.AbortController = AbortController
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.Blob = Blob
  w.structuredClone = structuredClone
  w.allowed = true
  w.fetch = async (path, init) => {
    assert.equal(path, api.agentRuntime)
    const { source, command } = JSON.parse(init.body)
    requests.push(command)
    let receipt
    if (command.op === 'entry') {
      receipt = { version: 1, revision: 'b'.repeat(64), items: [item], more: false }
    } else if (options.action) {
      receipt = options.action(command)
    } else if (command.op === 'entryWait') {
      receipt = await (options.question?.(wait, init.signal) ?? wait)
    } else {
      const reply = {
        id: item.id, mode: 'evidence', accepted: true, version: wait.version,
        revision: wait.revision + 1, duplicate: false,
      }
      receipt = await (options.send?.(reply) ?? reply)
    }
    return Response.json({ version: 1, action: command.op, source, receipt })
  }
  w.eval(bundle.outputFiles[0].text)
  t.after(() => {
    w.closeRoot()
    w.close()
    assert.deepEqual(errors, [])
  })
  w.props = {
    c: { id: 'library', staff: [{ id: 'lin', name: '小林', role: '编辑' }] },
    origin, owner: item.owner, goal: item.goal, versionKey: version, readOnly: true,
  }
  const get = (selector) => d.querySelector(selector)
  const button = name => [...d.querySelectorAll('button')].find(el => el.textContent === name)
  const ask = () => button('查看问题并补证')
  const send = () => button('提交证据')
  const check = () => get('[aria-label="确认本单补证"]')
  async function edit(text) {
    const node = get('textarea')
    Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value').set.call(node, text)
    node.dispatchEvent(new w.Event('input', { bubbles: true }))
    await pause(15)
  }
  async function confirm(text) {
    await edit(text)
    check().click()
    await until(() => !send().disabled)
  }
  w.show()
  await until(() => get('details.entry-work'))
  assert.equal(requests.length, 0)
  get('.entry-work > summary').click()
  await until(() => get('[data-entry-order]'))
  assert.deepEqual(requests.map(c => c.op), ['entry'])
  assert.ok(!d.body.textContent.includes(wait.reason))
  assert.doesNotMatch(d.querySelector('[data-entry-order]').textContent, /已用\s*1\s*\/\s*4\s*轮|决策上限/)
  return { w, d, get, ask, send, check, edit, confirm, button, requests, item }
}

test('M88 计划原单按需补证，修改材料需重新确认，连续点击只发送一次且保留静默', async (t) => {
  const u = await screen(t)
  u.ask().click()
  await until(u.check)
  assert.match(u.d.body.textContent, /请核实周五开馆/)
  assert.match(u.d.body.textContent, /当前已静默/)
  assert.ok(u.send().disabled)
  await u.confirm('旧答复')
  await u.edit('新答复')
  assert.ok(u.send().disabled && !u.check().checked)
  u.button('取消填写').click()
  await until(u.ask)
  assert.equal(u.requests.length, 2)
  u.ask().click()
  await until(u.check)
  assert.equal(u.get('textarea').value, '')
  await u.confirm(' 周五开馆 ')
  u.send().click()
  u.send().click()
  await until(() => u.d.body.textContent.includes('已收证据'))
  const writes = u.requests.filter(c => c.op === 'entryEvidence')
  assert.equal(writes.length, 1)
  assert.match(writes[0].eventId, /^[\w-]{1,64}$/)
  assert.deepEqual(writes[0], {
    op: 'entryEvidence', company: 'library', client: 'e'.repeat(48), origin, id: 'root',
    version: 'subscription', revision: 3, approved: true, eventId: writes[0].eventId, text: '周五开馆',
  })
  assert.doesNotMatch(JSON.stringify(u.requests.slice(0, 3)), /旧答复|新答复|周五开馆/)
})

test('M88 旧服务、分项、版本变化、暂停计划都不能读取等待原因', async (t) => {
  const legacy = await screen(t, { legacy: true })
  assert.equal(legacy.ask(), undefined)
  const u = await screen(t)
  u.w.props.blocked = '计划已暂停'
  u.w.show()
  await until(() => !u.ask())
  u.w.props.blocked = undefined
  u.w.props.origin = { ...origin, version: 'c'.repeat(64) }
  u.w.show()
  await pause(15)
  assert.equal(u.ask(), undefined)
  u.item.wake.owner = 'other'
  u.w.props.origin = origin
  u.w.show()
  u.button('刷新进度').click()
  await until(() => u.d.body.textContent.includes('other'))
  assert.equal(u.ask(), undefined)
  assert.ok(u.requests.every(c => c.op === 'entry'))
})

test('M88 切换时撤销在途查询，迟到回信与失效存档不能授权补证', async (t) => {
  const pending = Promise.withResolvers()
  let lifetime
  const u = await screen(t, { question: (wait, signal) => {
    lifetime = signal
    return pending.promise.then(() => wait)
  } })
  u.ask().click()
  await until(() => lifetime)
  u.get('.entry-work > summary').click()
  await until(() => lifetime.aborted)
  pending.resolve()
  u.get('.entry-work > summary').click()
  await until(u.ask)
  assert.equal(u.check(), null)
  u.ask().click()
  await until(u.check)
  await u.confirm('周五')
  u.w.allowed = false
  u.send().click()
  await until(() => u.d.body.textContent.includes('授权已变化'))
  assert.ok(u.requests.every(c => c.op !== 'entryEvidence'))
})

test('M88 单号不符不展示问题，回执不明禁止自动重发，用户复核原稿沿用事件号', async (t) => {
  let attempts = 0
  const u = await screen(t, {
    question: (wait) => ++attempts === 1 ? { ...wait, id: 'other' } : wait,
    send: (reply) => attempts === 2 ? (++attempts, { ...reply, revision: 33 }) : { ...reply, duplicate: true },
  })
  u.ask().click()
  await until(() => u.get('[role=alert]'))
  assert.doesNotMatch(u.d.body.textContent, /请核实周五/)
  u.ask().click()
  await until(u.check)
  await u.confirm('周五')
  u.send().click()
  await until(() => u.d.body.textContent.includes('补证结果待核对'))
  assert.ok(u.send().disabled && !u.check().checked)
  assert.equal(u.requests.filter(c => c.op === 'entryEvidence').length, 1)
  u.check().click()
  await until(() => !u.send().disabled)
  u.send().click()
  await until(() => u.d.body.textContent.includes('没有重复提交'))
  const writes = u.requests.filter(c => c.op === 'entryEvidence')
  assert.equal(writes.length, 2)
  assert.equal(writes[0].eventId, writes[1].eventId)
})

test('M81 原入口按需核对工具审批和异常回执，必须选择本次操作，禁止连点重发', async (t) => {
  const attention = { id: 'child', owner: 'lin', phase: 'approval' }
  const pending = { id: 'one', name: 'read', args: { query: '开馆日期' },
    destination: { origin: 'https://example.invalid', label: '日程', tool: 'read' } }
  const u = await screen(t, {
    item: { wake: undefined, phase: 'waiting', attention },
    action(cmd) {
      if (cmd.op === 'entryPending') return { root: 'root', ...attention, pending }
      return { accepted: true, id: cmd.id, call: cmd.call }
    },
  })
  assert.doesNotMatch(u.d.body.textContent, /开馆日期/)
  u.button('核对工具审批').click()
  await until(() => u.button('确认执行一次'))
  assert.match(u.d.body.textContent, /开馆日期/)
  const confirm = u.button('确认执行一次')
  assert.equal(confirm.disabled, true)
  u.get('.hr-warn input').click()
  await until(() => !confirm.disabled)
  confirm.click()
  confirm.click()
  await until(() => u.requests.some((cmd) => cmd.op === 'confirm'))
  const calls = u.requests.filter((cmd) => cmd.op === 'confirm')
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].origin, origin)
  assert.equal(calls[0].call, 'one')
  assert.equal(calls[0].root, 'root')
  attention.phase = 'uncertain'
  u.button('刷新进度').click()
  await until(() => u.button('核对异常回执'))
  u.button('核对异常回执').click()
  await until(() => u.button('核对并结束'))
  assert.equal(u.button('核对并结束').disabled, true)
  u.get('.hr-warn input').click()
  u.button('核对并结束').click()
  await until(() => u.requests.some((cmd) => cmd.op === 'resolve'))
  assert.equal(u.requests.filter((cmd) => cmd.op === 'resolve').length, 1)
})
