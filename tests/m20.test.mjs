import { pendingWork } from './office-work.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'
const [m, life, hr, team, work] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/office/social.ts', 'shared/domain/office/talent.ts', 'shared/domain/collaboration/teamwork.ts', 'shared/domain/platform/work.ts'].map((id) => load(id)),
)
const company = () => m.makeCompany('小满工作室', true)
const copy = (c) => m.restore(m.backup(c), [])
const day = '2026-12-18'
const now = new Date(2026, 11, 18, 0, 1).getTime()
const pair = (c, a, b) => life.bonds(c, a.id).find((row) => row.s.id === b.id)

test('M20 本地节日、闰日生日、日常卡各自独立，换日使旧卡失效', () => {
  const c = company(),
    [a, b] = c.staff
  assert.equal(life.birthdayOn('02-29', '2028-02-28'), false)
  assert.equal(life.birthdayOn('02-29', '2028-02-29'), true)
  assert.equal(life.birthdayOn('02-29', '2100-02-28'), true)
  assert.equal(life.festival('2026-10-01'), '国庆节')
  if (life.hasLunarCalendar) {
    assert.equal(life.festival('2026-02-17'), '春节')
    assert.equal(life.festival('2026-09-25'), '中秋节')
  }
  life.saveLife(c, { ...life.preferences(c, a), birthday: '01-01' })
  const deck = life.cards(c, a, '2027-01-01')
  assert.equal(deck.length, 3)
  assert.equal(deck[0].scene, 'birthday')
  assert.equal(deck[1].holiday, '元旦')
  assert.deepEqual(life.cards(copy(c), a, '2027-01-01'), deck)
  assert.throws(
    () => life.interact(c, deck[2], b.id, 'note', new Date(2026, 11, 31, 23, 59).getTime()),
    /变化/,
  )
  for (const card of deck)
    life.interact(c, card, b.id, 'note', new Date(2027, 0, 1, 0, 1).getTime())
  assert.deepEqual(copy(c).m20, c.m20)
  assert.equal(c.m20.memories.length, 3)
})

test('M20 性格、饮品、地点影响即时反馈，回忆稳定且不写业务记录', () => {
  const c = company(),
    before = structuredClone(c),
    [a, b] = c.staff
  const basic = life.preferences(c, a)
  assert.equal(life.temperament(a, basic), 'sunny')
  life.saveLife(c, {
    ...basic,
    style: 'calm',
    drink: '热可可',
    corner: '宠物区',
    birthday: '12-18',
  })
  const [card, daily] = life.cards(c, a, day)
  assert.throws(() => life.interact(c, card, a.id, 'note', now), /在职/)
  assert.throws(() => life.interact(c, card, b.id, 'other', now), /变化/)
  const first = life.interact(c, card, b.id, 'note', now)
  assert.equal(life.officeLife(c, now).text, life.reward(first).result)
  assert.notEqual(life.officeLife(c, now + 90000).text, life.reward(first).result)
  assert.deepEqual([first.style, first.drink, first.corner], ['calm', '热可可', '宠物区'])
  assert.equal(life.reward(first).points, 3)
  assert.equal(pair(c, a, b).points, 3)
  assert.equal(pair(c, b, a).points, 3)
  life.saveLife(c, { ...basic, birthday: '12-18' })
  assert.equal(life.reward(first).points, 3)
  assert.throws(() => life.interact(c, card, c.staff[2].id, 'together', now), /保存/)
  life.interact(c, daily, '', 'together', now)
  assert.equal(pair(c, a, b).visits, 1)
  assert.equal(copy(c).m20.memories.length, 2)
  const { m20, ...business } = c
  assert.deepEqual(business, before)
})

test('M20 只统计已验收的实际共事，重复角色、版本与候选人不会多记', async () => {
  const c = company(),
    [secretary, a, b] = c.staff
  const result = await team.collaborate(
    c,
    {
      lead: a.id,
      pool: [b.id],
      goal: team.exampleGoal,
      authorized: true,
      engine: 'extract',
      allowSkills: false,
      source: { id: 'input', name: '笔记', text: work.sampleText },
    },
    new AbortController().signal,
  )
  team.saveRun(c, result)
  assert.ok(c.tasks[0].work.plan.parts.length > 1)
  assert.equal(pair(c, a, b).work, 0)
  m.transition(c, c.tasks[0], 'accept', now)
  assert.equal(pair(c, a, b).work, 1)
  assert.equal(pair(c, a, b).points, 2)
  assert.equal(pair(c, a, secretary).points, 0)
  const card = life.cards(c, b, day).at(-1)
  life.interact(c, card, a.id, 'note', now)
  assert.equal(pair(copy(c), a, b).points, 4)
  c.projects = [
    { stage: 'review', review: { approvals: [{}, {}] }, members: { lead: a, editor: b } },
  ]
  assert.equal(pair(c, b, a).work, 2)
  assert.equal(life.bondTitle(pair(c, b, a).points), '老朋友')
  c.tasks.push(
    { state: 'done', owner: a.id },
    { state: 'done', owner: a.id, work: { body: '复核', collaboration: { workers: [b.id] } } },
  )
  assert.equal(pair(c, a, b).work, 3)
})

test('M20 调岗、停用、离职和复职按编号保存历史，拒绝新邀请', () => {
  const c = company(),
    [a, b] = c.staff
  life.saveLife(c, { ...life.preferences(c, b), birthday: '02-29' })
  life.interact(c, life.cards(c, b, day).at(-1), a.id, 'together', now)
  hr.transfer(c, b.id, { role: '策划', dept: '设计部', boss: '' })
  assert.equal(pair(c, a, b).visits, 1)
  hr.depart(c, b.id, 'suspend', a.id)
  const after = copy(c)
  assert.equal(after.m20.memories.length, 1)
  assert.equal(pair(after, a, b), undefined)
  assert.notEqual(life.officeLife(after, now)?.staff, b.id)
  assert.throws(() => life.interact(after, life.cards(c, a, day).at(-1), b.id, 'note', now), /在职/)
  hr.reactivate(after, b.id, b.seat)
  assert.equal(life.preferences(after, b).birthday, '02-29')
  assert.equal(pair(after, a, b).visits, 1)
  hr.depart(after, b.id, 'resign', '')
  assert.equal(copy(after).m20.memories[0].staff, b.id)
})

test('M20 无员工或全员忙碌时不冒泡，空闲提示只读', () => {
  assert.equal(life.officeLife(m.makeCompany('空公司', false), now), undefined)
  const c = company(),
    [a] = c.staff
  life.saveLife(c, { ...life.preferences(c, a), birthday: '12-18' })
  const before = structuredClone(c)
  const cue = life.officeLife(c, now)
  assert.equal(cue.staff, a.id)
  assert.match(cue.text, /愿望/)
  assert.deepEqual(c, before)
  m.addTask(c, a.id, '写稿', now)
  pendingWork(c.tasks[0])
  assert.notEqual(life.officeLife(c, now).staff, a.id)
  for (const s of c.staff.slice(1)) {
    m.addTask(c, s.id, '写稿', now)
    pendingWork(c.tasks[0])
  }
  assert.equal(life.officeLife(c, now), undefined)
})

test('M20 老存档兼容，拒绝伪造编号、无效日期、重复活动和额外字段', () => {
  const c = company(),
    [a, b] = c.staff
  assert.equal(copy(c).m20, undefined)
  life.saveLife(c, life.preferences(c, a))
  const r = life.interact(c, life.cards(c, a, day).at(-1), b.id, 'note', now)
  const p = c.m20.profiles[0]
  for (const bad of [
    null,
    {},
    { profiles: [p, p], memories: [] },
    { profiles: [p], memories: [r, r] },
    { profiles: [p], memories: Array(513).fill(r) },
    ...[
      { birthday: '02-30' },
      { birthday: '2-1' },
      { drink: '茶' },
      { style: '__proto__' },
      { staff: 'unknown' },
    ].map((change) => ({ profiles: [{ ...p, ...change }], memories: [] })),
    ...[
      { staff: 'unknown' },
      { peer: a.id },
      { style: 'auto' },
      { choice: 'other' },
      { scene: 'festival', holiday: '元旦' },
      { day: '2026-01-32' },
      { at: 0 },
      { points: 50 },
    ].map((change) => ({ profiles: [p], memories: [{ ...r, ...change }] })),
  ]) {
    assert.equal(life.validM20(bad, c), false)
    assert.throws(() => copy({ ...c, m20: bad }), /存档/)
  }
})

test('M20 限制回忆册大小，保留近期事件，恢复后同一日不能再次领取', () => {
  const c = company(),
    [a, b] = c.staff
  const start = Date.UTC(2025, 0, 1)
  let last, at
  for (let i = 0; i <= life.historyLimit; i++) {
    const key = new Date(start + i * 86400000).toISOString().slice(0, 10)
    at = new Date(key + 'T12:00:00').getTime()
    last = life.cards(c, a, key).at(-1)
    life.interact(c, last, b.id, 'together', at)
  }
  const restored = copy(c)
  assert.equal(restored.m20.memories.length, life.historyLimit)
  assert.equal(restored.m20.memories.at(-1).day, '2025-01-02')
  assert.equal(life.bondTitle(pair(restored, a, b).points), '默契搭档')
  assert.throws(() => life.interact(restored, last, b.id, 'note', at), /保存/)
})

test('M20 面板可设置生日、邀请同事、回看日历和回忆册，双击只记一次', async (t) => {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  t.after(() => dom.window.close())
  const w = dom.window,
    d = w.document
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone })
  w.Date.now = () => now
  const js = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import {useState} from 'react'
      import Panel from './frontend/modules/office/views/SocialPanel'
      import {makeCompany} from './shared/domain/office/model'
      let current=makeCompany('回忆',true)
      function Host(){
        const [c, save]=useState(current)
        window.team=c
        return <Panel c={c} mutate={fn=>{
          const updated=structuredClone(current)
          try{fn(updated)}catch{return false}
          current=updated
          save(updated)
          return true
        }}/>
      }
      createRoot(document.querySelector('main')).render(<Host/>)`,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  w.eval(js.outputFiles[0].text)
  const btn = (name) =>
    [...d.querySelectorAll('button')].find(
      (b) => b.textContent === name || b.getAttribute('aria-label') === name,
    )
  const wait = () => new Promise((resolve) => setTimeout(resolve, 20))
  const click = async (name) => {
    const b = btn(name)
    assert.ok(b, name + ' ' + d.body.textContent)
    b.click()
    await wait()
  }
  for (let i = 0; i < 40 && !btn('记为今天'); i++) await wait()
  await click('记为今天')
  await click('保存生活档案')
  assert.equal(w.team.m20.profiles[0].birthday, '12-18')
  const party = btn('一起庆祝')
  party.click()
  party.click()
  await wait()
  assert.equal(w.team.m20.memories.length, 1)
  assert.match(d.body.textContent, /默契 \+3/)
  await click('生活日历')
  assert.match(
    d.querySelector('[aria-current=date]').getAttribute('aria-label'),
    /小满生日 1段回忆/,
  )
  await click('下月')
  assert.match(d.body.textContent, /2027 年 1 月/)
  assert.match(d.body.textContent, /元旦/)
  await click('今天')
  await click('回忆册')
  assert.match(d.body.textContent, /小满 和 林夏/)
  assert.match(d.body.textContent, /一起庆祝/)
  assert.deepEqual(errors, [])
})
