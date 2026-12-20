import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { load } from './load.mjs'

const [meeting, model, { sampleText }, { defaults }] = await Promise.all(
  ['shared/domain/collaboration/meetings.ts', 'shared/domain/office/model.ts', 'shared/domain/platform/work.ts', 'shared/domain/employees/agent.ts'].map((file) => load(file)),
)
function create(options = {}) {
  const c = model.makeCompany('会务测试', true)
  const input = {
    title: '发布评审',
    sourceName: '选题会记录',
    source: sampleText,
    topics: ['首发条件', '交接问题'],
    members: c.staff.map((s) => s.id),
    rounds: 1,
    limit: 2,
    ...options,
  }
  const key = meeting.convene(c, input)
  const m = meeting.findMeeting(c, key)
  const order = { owner: c.staff[0].id, due: '周五中午前', format: '执行清单' }
  return { c, input, key, m, order }
}
function speak(c, key, index = 0) {
  const t = meeting.beginTurn(c, key, index, 'local')
  return meeting.finishTurn(c, t)
}
test('M16 shared excerpts, local proposals, rebuttal and response count distinct turns on every topic', () => {
  const { c, key, m } = create()
  assert.equal(
    m.evidence.some((e) => e.line === 6 && e.group === 'risks'),
    true,
  )
  assert.equal(m.source, undefined)
  speak(c, key)
  meeting.interject(m, 0, '没有授权前禁止发布')
  speak(c, key)
  speak(c, key)
  assert.equal(speak(c, key), false)
  const posts = m.issues[0].posts
  assert.deepEqual(
    posts.map((p) => p.kind),
    ['提案', '插话', '反驳', '回应', '补充'],
  )
  assert.match(posts[2].text, /没有授权前禁止发布.*资料第 6 行/)
  assert.equal(new Set(posts.map((p) => p.by)).size, 5)
  assert.throws(() => speak(c, key), /议题讨论已结束/)
  assert.equal(m.calls, 0)
  assert.equal(c.tasks.length, 0)
  assert.equal(speak(c, key, 1), true)
  assert.equal(meeting.validM16(c.m16, c), true)
})

test('M16 linked action sheet is created exactly once and survives approval and import', () => {
  for (const format of meeting.formats) {
    const { c, key, m, order } = create()
    const conclusion = '等待书面确认，再审发布'
    assert.throws(() => meeting.decide(c, key, 0, conclusion, order), /发言/)
    speak(c, key)
    const id = meeting.decide(c, key, 0, conclusion, { ...order, format })
    const task = c.tasks[0]
    assert.equal(task.id, id)
    assert.equal(task.state, 'review')
    assert.match(task.work.body, /第 6 行/)
    assert.match(task.work.body, new RegExp(format))
    assert.match(task.work.body, new RegExp(conclusion))
    assert.throws(() => meeting.decide(c, key, 0, conclusion, order), /关闭/)
    assert.throws(() => speak(c, key), /关闭/)
    meeting.decide(c, key, 1, '缺少排期')
    assert.equal(c.tasks.length, 1)
    assert.match(meeting.minutes(m), new RegExp(id))
    assert.match(meeting.minutes(m), /缺少排期/)
    model.transition(c, task, 'accept', Date.now())
    const imported = model.restore(model.backup(c), [c])
    assert.equal(imported.tasks[0].state, 'done')
    assert.throws(() => meeting.decide(imported, key, 0, conclusion, order), /关闭/)
  }
})

test('M16 per-meeting model cap, isolation, permissions and stale turns', () => {
  const { c, m, key, order } = create()
  c.staff[0].agent = { ...defaults(), model: null }
  assert.throws(() => meeting.beginTurn(c, key, 0, 'model', order.owner), /仅允许本地/)
  assert.equal(m.calls, 0)
  const first = meeting.beginTurn(c, key, 0, 'model')
  assert.ok(first.prompt.length < 1200 && first.source.length < 30000)
  assert.doesNotMatch(first.source, /交接问题/)
  meeting.interject(m, 0, '不要公开未确认的材料')
  assert.throws(() => meeting.finishTurn(c, first, '迟到的回复'), /已更新/)
  const second = meeting.beginTurn(c, key, 0, 'model')
  assert.match(second.source, /不要公开未确认的材料/)
  assert.throws(() => meeting.finishTurn({ ...c, id: 'wrong' }, second, '无效'), /所属公司/)
  assert.equal(meeting.finishTurn(c, second, '明确的发言'), false)
  assert.throws(() => meeting.beginTurn(c, key, 1, 'model'), /模型预算已用完/)
  assert.equal(m.calls, 2)
  assert.match(meeting.minutes(m), /已申请模型 2 次/)
  assert.doesNotMatch(meeting.minutes(m), /每题最多|已申请模型 [0-9]+ \/|轮次上限/)
  assert.equal(m.issues[0].posts.length, 2)
  assert.equal(meeting.validM16(c.m16, c), true)
  assert.equal(speak(c, key, 1), true)
})

test('M16 prevents unauthorised dispatch and refuses invalid or duplicated records', () => {
  const { c, m, key, input, order } = create()
  assert.throws(() => meeting.convene(c, { ...input, topics: ['A', 'A'] }), /议题/)
  assert.throws(() => meeting.convene(c, { ...input, members: ['x', 'y'] }), /离职/)
  assert.throws(() => meeting.convene(c, { ...input, source: '' }), /为空/)
  speak(c, key)
  c.staff[0].agent = { ...defaults(), tools: ['meeting'] }
  assert.throws(() => meeting.decide(c, key, 0, '记录决定', order), /私聊摘录/)
  assert.equal(c.tasks.length, 0)
  delete c.staff[0].agent
  model.addTask(c, order.owner, '忙碌的员工', Date.now())
  assert.throws(() => meeting.decide(c, key, 0, '记录决定', order), /正在忙/)
  assert.equal(m.issues[0].resolution, undefined)
  for (const corrupt of [
    (x) => x.issues[0].posts.push(x.issues[0].posts[0]),
    (x) => {
      x.calls = 3
    },
    (x) => {
      x.evidence = [null]
    },
    (x) => {
      x.issues[0].resolution = { task: 'fake', note: '不存在', at: Date.now(), ...order }
    },
  ]) {
    const other = structuredClone(c.m16)
    corrupt(other.meetings[0])
    assert.equal(meeting.validM16(other, c), false)
    assert.throws(() => model.restore(model.backup({ ...c, m16: other }), []), /存档/)
  }
})

test('M16 panel supports attending, interjecting, dispatch, opening a receipt and sharing minutes', async (t) => {
  const output = await build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client'
        import { useState } from 'react'
        import M16 from './frontend/modules/collaboration/views/MeetingsPanel'
        import { makeCompany } from './shared/domain/office/model'
        let company = makeCompany('UI',true)
        function View(){
          const [c, set] = useState(company)
          return <M16 c={c} notify={() => {}} openTask={(id) => window.opened=id}
            share={(id,name,text)=> window.shared={id,name,text}}
            mutate={fn=>{const next=structuredClone(company);fn(next);window.state=company=next;set(next);return true}}/>
        }
        createRoot(document.getElementById('app')).render(<View />)`,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    write: false,
    bundle: true,
    jsx: 'automatic',
    format: 'iife',
    minify: true,
  })
  const errors = []
  const dom = new JSDOM('<div id="app"></div>', {
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  t.after(() => dom.window.close())
  const w = dom.window
  w.structuredClone = structuredClone
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.eval(output.outputFiles[0].text)
  const d = w.document
  const wait = () => new Promise((resolve) => setTimeout(resolve, 25))
  async function click(selector) {
    const el =
      typeof selector === 'string'
        ? [...d.querySelectorAll('button')].find((b) => b.textContent === selector)
        : selector
    assert.ok(el && !el.disabled, 'missing or disabled control ' + selector + ' ' + errors)
    el.click()
    await wait()
  }
  async function fill(selector, value) {
    const el = d.querySelector(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait()
  }
  await wait()
  await fill('[aria-label="会议名称"]', '首发文章评审会')
  await fill('[aria-label="议题"]', '哪些材料可以用于首发？\n封面和初稿如何交接？')
  await fill('[aria-label="会前资料"]', sampleText)
  assert.doesNotMatch(d.body.textContent, /载入评审示例|轮次上限|全场模型发言上限/)
  await click(d.querySelector('input[type=checkbox]'))
  await click('召开会议')
  assert.equal(w.state.m16.meetings[0].rounds, 3)
  assert.doesNotMatch(d.body.textContent, /第 \d+ \/ \d+ 轮|还可发言/)
  const who = d.querySelector('[aria-label="点名发言"]')
  const speaker = who.options[2].value
  who.value = speaker
  who.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait()
  const timer = w.setTimeout
  let resume
  w.setTimeout = (fn, delay, ...args) => {
    if (delay === 1050) resume = fn
    else return timer.call(w, fn, delay, ...args)
  }
  await click('自动讨论本题')
  await click('暂停讨论')
  w.setTimeout = timer
  resume()
  await wait()
  assert.deepEqual(w.state.m16.meetings[0].issues[0].posts.map((p) => p.by), [speaker])
  await fill('.m16-comment input', '先核实依据')
  await click('插话')
  await click('发言一次')
  await fill('.m16-discussion textarea', '待授权后启动')
  await click('拍板并派工')
  await click('查看交付任务')
  assert.equal(w.opened, w.state.tasks[0].id)
  await click('送到专业办公')
  assert.equal(w.shared.id, 18)
  assert.match(w.shared.text, /先核实依据/)
  assert.match(w.shared.text, /待授权后启动/)
  assert.deepEqual(errors, [])
})
