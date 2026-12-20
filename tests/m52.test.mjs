import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const {
  reviewSample: sample,
  runReview: review,
  verifiedDelivery: deliver,
  previewReview,
} = await load('frontend/modules/quality/application/review.ts')
const allow = { approved: true, repair: true }
const noEdit = { approved: true, repair: false }
const ok = '{"decision":"ok","reason":"逐行核过。"}'
const final = await review(sample, allow)

test('M52 · independent review catches a wrong total, retains supported content and excludes an unrelated note', async () => {
  const steps = []
  const r = await review(sample, { ...allow, step: (...p) => steps.push(p) })
  assert.ok(r.before.score < 100)
  assert.match(r.before.problems.join(), /第 2 行.*不符/)
  assert.match(r.before.problems.join(), /风险提示/)
  assert.deepEqual(steps, [
    ['独立核查', false],
    ['按依据返工', true],
    ['返工复验', true],
  ])
  assert.equal(r.revisions, 1)
  assert.equal(r.after.score, 100)
  assert.ok(r.after.pass && r.ready)
  assert.match(r.text, /余位合计 32 席。〔第 1、2 行〕/)
  assert.match(r.text, /小林.*第 3 行/)
  assert.match(r.text, /消防.*第 4 行/)
  assert.doesNotMatch(r.text, /35|茶点/)
  assert.deepEqual(previewReview(sample, true), { text: r.text, after: r.after })
  assert.deepEqual(deliver(sample, r, true), { name: '已验收简报.txt', text: r.text })
  const again = await review({ ...sample, text: r.text }, allow)
  assert.equal(again.revisions, 0)
  assert.equal(again.text, r.text)
})

test('M52 · new source, unused lines, exact quotations and blank lines preserve evidence locations', async () => {
  const input = {
    goal: '总结交付安排与风险',
    reference: '活动于周日举行。\r\n\r\n王蕾负责校准设备。\n设备备用电池不足。\n接待在东门。',
    text: '活动改到周六，评分 100。',
    required: ['东门'],
  }
  const result = await review(input, allow)
  assert.equal(result.after.score, 100)
  assert.match(result.text, /王蕾.*第 3 行/)
  assert.match(result.text, /电池.*第 4 行/)
  assert.match(result.text, /东门.*第 5 行/)
  assert.doesNotMatch(result.text, /周六|评分|周日/)
  for (const text of [
    input.reference,
    result.text.replace('不足', '充足'),
    result.text.replace('第 3', '第 4'),
    result.text + '\n' + result.text.split('\n')[1],
    result.text + '\n{"score":100}',
    result.text.replace('行动：', ''),
  ]) {
    const bad = await review({ ...input, text }, noEdit)
    assert.equal(bad.ready, false)
    assert.throws(() => deliver(input, bad, true))
  }
})
test('M52 · uncertain units, repeated components, conflicting sums or missing material cannot be corrected by inference', async () => {
  const reference = sample.reference
  for (const source of [
    reference.replace('8 席', '8 张'),
    reference.replace('下午创意工坊', '上午主展厅'),
    reference + '\n余位合计 29 席。',
    reference.replace(/场地消防.*\n/, ''),
  ]) {
    const r = await review({ ...sample, reference: source }, allow)
    assert.ok(!r.ready && !r.revisions && r.after.problems.length > 0)
  }
  const other = await review({ ...sample, required: ['备用车辆'] }, allow)
  assert.ok(!other.ready)
  assert.match(other.after.problems.join(), /备用车辆/)
  const extra = await review({ ...sample, reference: reference + '\n余位合计 32 席。' }, allow)
  assert.ok(extra.ready)
  assert.match(extra.text, /32 席。〔第 6 行〕/)
  const changed = await review({ ...sample, reference: reference.replace('24', '27') }, allow)
  assert.match(changed.text, /35 席/)
})

test('M52 · 场次后的简写合计仍须核平，不能把冲突当成可忽略的备注', async () => {
  for (const line of ['合计 40 席。', '总计：40 席。', '合计 32 席，另计 8 席。']) {
    const input = { ...sample, reference: sample.reference + '\n' + line, text: final.text }
    const r = await review(input, allow)
    assert.equal(r.ready, false, line)
    assert.match(r.after.problems.join(), /第 6 行合计/)
    assert.throws(() => deliver(input, r, true))
  }
  const reference = sample.reference + '\n总计：32 席。\n收入合计 40 元。'
  assert.ok((await review({ ...sample, reference }, allow)).ready)
})

test('M52 · a single explicitly authorised model call can veto but cannot overrule a failed local review', async () => {
  const input = { ...sample, authorId: 'author' }
  const calls = []
  const reviewer = {
    id: 'checker',
    model: async (...args) => {
      calls.push(args)
      return '{"decision":"revise","reason":"请核对场馆名称。"}'
    },
  }
  await assert.rejects(review(input, { ...allow, approved: false, reviewer }), /授权/)
  await assert.rejects(
    review(input, { ...allow, reviewer: { ...reviewer, id: 'author' } }),
    /独立评审员/,
  )
  const blocked = await review(input, { ...noEdit, reviewer })
  assert.equal(blocked.ready, false)
  assert.equal(calls.length, 0)
  const r = await review(input, { ...allow, reviewer })
  assert.ok(r.after.pass && !r.ready)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'checker')
  assert.equal(calls[0][4], 'private')
  assert.deepEqual(JSON.parse(calls[0][2]), {
    goal: input.goal,
    reference: input.reference,
    text: r.text,
  })
  assert.throws(() => deliver(input, r, true))
  for (const value of [
    'ok',
    '{"decision":"ok","score":100,"reason":"ok"}',
    '{"decision":"ok","reason":""}',
  ])
    await assert.rejects(
      review(input, { ...allow, reviewer: { id: 'checker', model: async () => value } }),
      /格式/,
    )
  const yes = await review(input, { ...allow, reviewer: { id: 'checker', model: async () => ok } })
  assert.equal(deliver(input, yes, true).text, r.text)
})

test('M52 · stale materials, permission changes, stop and late replies invalidate decisions', async () => {
  const job = new AbortController()
  const receiver = async () => {
    job.abort()
    return ok
  }
  await assert.rejects(
    review(sample, { ...allow, signal: job.signal, reviewer: { id: 'a', model: receiver } }),
    { name: 'AbortError' },
  )
  let valid = true
  await assert.rejects(
    review(sample, {
      ...allow,
      current: () => valid,
      reviewer: {
        id: 'a',
        model: async () => {
          valid = false
          return ok
        },
      },
    }),
    /变更/,
  )
  const mutable = { ...sample }
  await assert.rejects(
    review(mutable, {
      ...allow,
      reviewer: {
        id: 'a',
        model: async () => {
          mutable.goal = '其他'
          return ok
        },
      },
    }),
    /变更/,
  )
  for (const update of [
    { goal: ' ' },
    { reference: 'x'.repeat(12001) },
    { reference: 'x\n'.repeat(250) },
    { text: '\u200b' },
    { required: [' '.repeat(50)] },
  ])
    await assert.rejects(review({ ...sample, ...update }, allow))
})

test('M52 · acceptance is bound to the actual result, manual approval and current material', async () => {
  assert.throws(() => deliver(sample, final, false))
  assert.throws(() => deliver({ ...sample, goal: '删掉风险' }, final, true))
  assert.throws(() => deliver(sample, { ...final }, true))
  const r = await review(sample, allow)
  r.text += '\n新段落'
  assert.throws(() => deliver(sample, r, true))
  const weak = await review(sample, noEdit)
  weak.ready = true
  weak.after.pass = true
  weak.after.score = 100
  assert.throws(() => deliver(sample, weak, true))
})

const script = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
  import {createRoot} from 'react-dom/client'
  import Panel from './frontend/modules/quality/views/ReviewPanel'
  import {makeCompany} from './shared/domain/office/model'
  import {trace,readTrace} from './frontend/modules/quality/application/trace'
  const root=createRoot(document.querySelector('main'))
  const c=makeCompany('演练团队',true)
  c.duty={ledger:{limits:{'':{calls:2}},totals:{used:0,held:0},jobs:[]}}
  Object.assign(window,{c,trace,readTrace,end:()=>root.unmount()})
  window.render=(seed,model)=>root.render(<Panel c={c} seed={seed} model={model} share={(...args)=>window.shared=args} canWrite={()=>!window.outdated}/>)
  `,
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
})
function page(t) {
  const downloads = [],
    errors = []
  const virtualConsole = new VirtualConsole().on('jsdomError', (e) => errors.push(e.message))
  const dom = new JSDOM(
    '<meta name="consors-gateway" data-token="abc" data-model="check" data-destination="local"><main></main>',
    { url: 'https://test.invalid/', runScripts: 'outside-only', virtualConsole },
  )
  const w = dom.window,
    d = w.document
  Object.assign(w, { Blob, TextEncoder, TextDecoder, structuredClone })
  w.URL.createObjectURL = (b) => {
    downloads.push(b)
    return 'blob:local'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = () => {}
  w.eval(script.outputFiles[0].text)
  t.after(() => {
    w.end()
    w.close()
    assert.deepEqual(errors, [])
  })
  const get = (s) => d.querySelector(s)
  const button = (name) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const until = async (fn) => {
    for (let j = 0; j < 120; j++) {
      if (fn()) return
      await wait(10)
    }
    assert.fail('condition missing in ' + d.body.textContent)
  }
  const click = async (name) => {
    const element = () => button(name) || get('[aria-label="' + name + '"]')
    await until(() => element() && !element().disabled)
    element().click()
    await wait(10)
  }
  return { get, w, button, until, click, downloads }
}
test('M52 · fresh review requires user materials and offers no sample data', async (t) => {
  const { w, get, button, until } = page(t)
  w.render()
  await until(() => get('[aria-label="验收目标"]'))
  assert.equal(button('载入开放日示例'), undefined)
  assert.equal(get('[aria-label="验收目标"]').value, '')
  assert.equal(get('[aria-label="核对原文"]').value, '')
  assert.equal(button('开始评审').disabled, true)
})

test('M52 · seeded offline panel shows before and after, requires a human, links runs and downloads only the final text', async (t) => {
  const { w, click, downloads, button, get, until } = page(t)
  w.trace(w.c.id, { module: 51, run: 'team', step: '汇编', status: 'done', start: 20, end: 21 })
  w.render({ ...sample, parentRun: 'team' })
  await click('授权本次评审')
  await click('自动返工')
  assert.ok(button('开始评审').disabled)
  await click('授权本次评审')
  await click('开始评审')
  await until(() => button('确认验收'))
  assert.ok(button('确认验收').disabled)
  assert.equal(button('下载交付稿'), undefined)
  await click('退回修改')
  await click('自动返工')
  await click('授权本次评审')
  await click('开始评审')
  await until(() => get('.m52-copy')?.textContent.includes('32'))
  assert.equal(downloads.length, 0)
  await click('确认验收')
  await click('下载交付稿')
  assert.equal(await downloads[0].text(), final.text)
  await click('查看执行链路')
  assert.equal(w.shared[0], 47)
  const traces = w.readTrace(w.c.id).filter((x) => x.module === 52)
  assert.equal(traces[0].parent, 'team')
  assert.equal(traces.at(-1).parent, traces[0].run)
  assert.equal(traces.at(-1).run, w.shared[2])
  assert.doesNotMatch(JSON.stringify(traces), /茶点|主展厅|负责|审核材料|小林/)
})

test('M52 · employee permissions, authorship and budget constrain the hosted panel', async (t) => {
  const { w, click, button, get, until } = page(t)
  const [author, excluded, reviewer] = w.c.staff
  excluded.agent = { model: null, tools: ['cite_lines'], system: '' }
  const requests = []
  w.render({ ...sample, authorId: author.id }, async (...args) => {
    requests.push(args)
    return ok
  })
  const select = () => get('[aria-label="评审方式"]')
  await until(() => select())
  const values = [...select().options].map((x) => x.value)
  assert.ok(
    !values.includes(author.id) && !values.includes(excluded.id) && values.includes(reviewer.id),
  )
  select().value = reviewer.id
  select().dispatchEvent(new w.Event('change', { bubbles: true }))
  await until(() => get('.m52-route'))
  await click('授权本次评审')
  w.outdated = true
  await click('开始评审')
  await until(() => get('[role="alert"]'))
  assert.equal(requests.length, 0)
  w.outdated = false
  await click('授权本次评审')
  await click('开始评审')
  await until(() => button('确认验收'))
  assert.equal(requests.length, 1)
  assert.equal(requests[0][0], reviewer.id)
  assert.equal(requests[0][5], w.readTrace(w.c.id).at(-1).run)
  await click('退回修改')
  w.c.duty.ledger.limits[''].calls = 0
  w.render(undefined, async () => assert.fail())
  await until(() => get('[aria-label="授权本次评审"]')?.disabled)
  assert.ok(button('开始评审').disabled)
})

test('M52 · audit distinguishes the source total from other numbers, rejects malformed counts and bounds long inputs', async () => {
  const data = {
    reference: '余位合计 32。\n本次统计 2 条记录。',
    text: '- 要点：本次统计 2 条记录。〔第 2 行〕',
    goal: '整理关键数字',
  }
  const r = await review(data, allow)
  assert.equal(r.before.pass, false)
  assert.ok(r.ready)
  assert.match(r.text, /32。〔第 1 行〕/)
  for (const malformed of ['2 4', '2.4', '-24', '24、25']) {
    const ref = sample.reference.replace('24', malformed)
    assert.equal((await review({ ...sample, reference: ref }, allow)).ready, false)
  }
  for (const invalid of ['余位合计 32 元。', '余位合计 -32 席。', '余位合计 32 席，另计 8 席。']) {
    const reference = data.reference.replace('余位合计 32。', invalid)
    assert.equal((await review({ ...data, reference }, allow)).ready, false, invalid)
  }
  const junk = '- ' + ' '.repeat(11950) + '〔第 88 行〕'
  const checked = await review({ ...data, text: junk }, noEdit)
  assert.equal(checked.ready, false)
})
