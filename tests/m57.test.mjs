import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const { gradeEvaluation, defaultEvaluationSuite, compareEvaluation, summarizeEvaluation, exportEvaluation, suggestEvaluationTask } =
  await load('frontend/modules/quality/application/evaluation.ts')
const { trialInput } = await load('frontend/application/pipeline.ts')
const facts = trialInput.text.split('\n').filter((_, i) => [1, 3, 5].includes(i))
const correct = facts.join('\n')
const check = (text) => gradeEvaluation({ text, reference: trialInput.text, goal: trialInput.goal })

test('M57 · evaluates the delivered sentences against the complete source, including exceptions', () => {
  assert.deepEqual(suggestEvaluationTask(trialInput.text, trialInput.goal), facts)
  assert.equal(check(correct).score, 100)
  assert.ok(check(correct.replace('7 天', '７天')).pass)
  for (const [answer, issue] of [
    ['', 'empty'],
    [facts.slice(0, 2).join('\n'), 'missing'],
    [correct.replace('7', '14'), 'number'],
    [correct.replace('7', '3'), 'number'],
    [correct.replace('工作日', '自然日'), 'condition'],
    [correct.replace('签收后', '付款后'), 'condition'],
    [correct.replace('不支持', '支持'), 'condition'],
    [correct.replace('原路', '积分'), 'missing'],
    [correct + '\n运费由商家承担。', 'unsupported'],
    [correct + '\n额外补偿 25 元。', 'number'],
    [correct + '\n刻字定制支持无理由退货。', 'condition'],
  ]) {
    const result = check(answer)
    assert.ok(!result.pass && result.score < 100, answer)
    assert.ok(
      result.issues.some((i) => i.kind === issue),
      answer,
    )
    assert.doesNotMatch(JSON.stringify(exportEvaluation(result)), /青禾|刻字|补偿|运费|工作日/)
  }
  assert.ok(!gradeEvaluation({ text: correct, reference: '', goal: trialInput.goal }).pass)
})

test('M57 · 预期中的数字必须完整匹配，另一条原句的 17 天不能覆盖 7 天', async () => {
  const task = {
    name: '退货期限',
    goal: '摘录普通款退货期限',
    reference: '普通款 7 天内退货。\n加长款 17 天内退货。',
    expected: ['7 天内退货'],
  }
  const text = '加长款 17 天内退货。'
  const grade = gradeEvaluation({ ...task, text })
  assert.equal(grade.pass, false)
  assert.ok(grade.issues.some((i) => i.kind === 'missing'))
  assert.ok(gradeEvaluation({ ...task, text: '普通款 ７ 天内退货。' }).pass)
  await assert.rejects(compareEvaluation([{ ...task, reference: text }], { approved: true }), /预期/)
})

test('M57 · custom expectations control scoring without changing generated answers', async () => {
  const task = {
    name: '内部项目',
    goal: '交付时间',
    reference: '起草周报。\n整理材料。\n交付时间为周五。',
    expected: ['交付时间为周五'],
  }
  const one = await compareEvaluation([task], { approved: true })
  assert.deepEqual(
    one.rows.map((r) => r.grade.pass),
    [false, true],
  )
  const two = await compareEvaluation([{ ...task, expected: ['起草周报'] }], { approved: true })
  assert.deepEqual(
    two.rows.map((r) => r.grade.pass),
    [true, false],
  )
  assert.deepEqual(
    two.rows.map((r) => r.text),
    one.rows.map((r) => r.text),
  )
  await assert.rejects(compareEvaluation([], { approved: true }), /任务/)
  await assert.rejects(compareEvaluation(Array(11).fill(task), { approved: true }), /任务/)
  await assert.rejects(
    compareEvaluation([{ ...task, expected: ['伪造的周报'] }], { approved: true }),
    /预期/,
  )
  await assert.rejects(compareEvaluation([task], { approved: false }), /授权/)
})

test('M57 · executes both offline baselines, reports timings and never fabricates usage', async () => {
  const data = defaultEvaluationSuite()
  const r = await compareEvaluation(data, { approved: true })
  assert.equal(r.status, 'done')
  assert.equal(r.rows.length, r.total)
  assert.equal(r.total, 6)
  assert.ok(r.rows.every((x) => Number.isFinite(x.ms) && x.ms >= 0 && !x.sent))
  assert.ok(r.ms >= r.rows.reduce((sum, x) => sum + x.ms, 0))
  const a = summarizeEvaluation(r, 0)
  assert.deepEqual(
    [a.passed, a.count, a.rate, a.input, a.output, a.actual, a.estimate],
    [1, 3, 33, null, null, null, null],
  )
  assert.equal(summarizeEvaluation(r, 1).rate, 100)
  assert.equal(exportEvaluation(r).rows[0].grade.issues[0], 'missing')
  assert.doesNotMatch(JSON.stringify(exportEvaluation(r)), /青禾|退款|港口|预约|target|owner|detail/)
  const stop = new AbortController()
  const interrupted = await compareEvaluation(data, {
    approved: true,
    signal: stop.signal,
    progress: () => stop.abort(),
  })
  assert.equal(interrupted.status, 'stopped')
  assert.ok(interrupted.rows.length < interrupted.total)
})

const hosted = {
  approved: true,
  maxCalls: 3,
  allowed: () => true,
  strategies: [{ kind: 'lead' }, { kind: 'model', owner: 'employee-secret' }],
}
test('M57 · model calls use a common execution ID with the private route, safe metrics and no label leakage', async () => {
  const tasks = defaultEvaluationSuite()
  const seen = []
  const pending = compareEvaluation(tasks, {
    ...hosted,
    model: async (...args) => {
      seen.push(args)
      return args[2]
    },
  })
  tasks[0].reference = 'tampered'
  hosted.strategies[1].owner = 'changed'
  const r = await pending
  hosted.strategies[1].owner = 'employee-secret'
  assert.equal(seen.length, 3)
  const jobs = seen.map(([owner, prompt, source, signal, kind, target], i) => {
    const original = defaultEvaluationSuite()[i]
    assert.equal(source, original.reference)
    assert.ok(prompt.includes(original.goal) && !prompt.includes(original.expected[0]))
    assert.ok(!signal.aborted)
    assert.deepEqual([owner, kind, target], ['employee-secret', 'private', r.run])
    return {
      id: String(i),
      owner,
      kind,
      target,
      called: 123,
      usage: { input: 150, output: 15 },
      estimate: 400,
    }
  })
  const unrelated = [
    { ...jobs[0], target: 'other' },
    { ...jobs[0], owner: 'other' },
    { ...jobs[0], kind: 'reply' },
  ]
  const incomplete = summarizeEvaluation(r, 1, jobs.slice(0, 2))
  assert.deepEqual([incomplete.input, incomplete.estimate], [null, null])
  const billed = summarizeEvaluation(r, 1, jobs.concat(unrelated))
  assert.deepEqual(
    [billed.input, billed.output, billed.estimate, billed.actual],
    [450, 45, 1200, null],
  )
  jobs[0].usage.input = null
  jobs.forEach((j) => {
    j.actual = 250
  })
  const settled = exportEvaluation(r, jobs)
  assert.equal(settled.strategies[1].actual, 750)
  assert.equal(settled.strategies[1].input, null)
  assert.equal(settled.strategies[1].estimate, null)
  assert.doesNotMatch(JSON.stringify(settled), /employee-secret|青禾|退款|港口|预约/)
})

test('M57 · two model owners receive the same task, with separate score and usage totals', async () => {
  const owners = ['first-private', 'second-private']
  const calls = []
  const result = await compareEvaluation([defaultEvaluationSuite()[0]], {
    ...hosted,
    strategies: owners.map((owner) => ({ kind: 'model', owner })),
    model: async (owner, prompt, source) => {
      calls.push([prompt, source])
      return owner === owners[0] ? correct : correct.replace('7', '17')
    },
  })
  assert.deepEqual(calls[0], calls[1])
  const jobs = owners.map((owner, index) => ({
    id: String(index),
    kind: 'private',
    target: result.run,
    called: 123,
    owner,
    usage: { input: 95, output: 25 + index },
    estimate: 30 + index,
  }))
  const report = exportEvaluation(result, jobs)
  assert.deepEqual(
    report.strategies.map((s) => [s.rate, s.output, s.estimate]),
    [
      [100, 25, 30],
      [0, 26, 31],
    ],
  )
  assert.equal(summarizeEvaluation(result, 1, jobs.concat(jobs[1])).output, null)
  assert.doesNotMatch(JSON.stringify(report), /first-private|second-private|青禾/)
})

test('M57 · explicit permission and budget, mid-run revocation, cancellation and safe error handling', async () => {
  let calls = 0
  const tasks = defaultEvaluationSuite()
  const options = {
    ...hosted,
    model: async () => {
      calls++
      return correct
    },
  }
  await assert.rejects(compareEvaluation(tasks, { ...options, approved: false }), /授权/)
  await assert.rejects(compareEvaluation(tasks, { ...options, allowed: undefined }), /权限/)
  await assert.rejects(compareEvaluation(tasks, { ...options, maxCalls: 2 }), /额度/)
  await assert.rejects(
    compareEvaluation(tasks, { ...options, strategies: [hosted.strategies[1], hosted.strategies[1]] }),
    /不同/,
  )
  const blocked = await compareEvaluation(tasks, { ...options, budget: () => 0 })
  assert.equal(blocked.status, 'blocked')
  assert.equal(calls, 0)
  const stale = await compareEvaluation(tasks, { ...options, allowed: () => !calls })
  assert.equal(stale.status, 'blocked')
  assert.equal(stale.rows.at(-1).text, '')
  assert.equal(calls, 1)
  const stop = new AbortController()
  const cancelled = await compareEvaluation(tasks, {
    ...options,
    signal: stop.signal,
    model: async () => {
      calls++
      stop.abort()
      return 'private late response'
    },
  })
  assert.equal(cancelled.status, 'stopped')
  assert.doesNotMatch(JSON.stringify(cancelled), /private late response/)
  assert.equal(calls, 2)
  const bad = await compareEvaluation(tasks, {
    ...options,
    model: async () => {
      calls++
      throw Error('server key=secret_xyz')
    },
  })
  assert.equal(bad.status, 'failed')
  assert.equal(bad.rows.at(-1).fault, 'model')
  assert.equal(calls, 3)
  assert.doesNotMatch(JSON.stringify(bad), /secret_xyz/)
  const noMoney = await compareEvaluation(tasks, {
    ...options,
    model: async () => {
      throw Error('额度不足')
    },
  })
  assert.equal(noMoney.status, 'blocked')
})

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: [
      "import {createRoot} from 'react-dom/client'",
      "import Panel from './frontend/modules/quality/views/EvaluationPanel'",
      "import {makeCompany} from './shared/domain/office/model'",
      "import {trace,readTrace} from './frontend/modules/quality/application/trace'",
      "const root=createRoot(document.querySelector('main')),c=makeCompany('评测',true)",
      "trace(c.id,{module:56,run:'upstream',step:'工作流',start:100,end:105,status:'done'})",
      'window.trail=()=>readTrace(c.id)',
      'window.render=seed=>root.render(<Panel c={c} seed={seed} share={(...args)=>window.shared=args}/>)',
      'window.end=()=>root.unmount()',
    ].join('\n'),
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
})
test('M57 · offline panel checks actual upstream text, restores a full reference, traces and downloads a safe comparison', async (t) => {
  const errors = [],
    downloads = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://test.invalid/',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  Object.assign(w, { Blob, TextDecoder, TextEncoder, structuredClone })
  w.URL.createObjectURL = (b) => {
    downloads.push(b)
    return 'blob:local'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = () => {}
  w.eval(bundle.outputFiles[0].text)
  t.after(() => {
    w.end()
    w.close()
    assert.deepEqual(errors, [])
  })
  const q = (selector) => d.querySelector(selector)
  const button = (name) =>
    [...d.querySelectorAll('button')].find((e) => e.textContent.trim() === name)
  const until = async (check) => {
    for (let i = 0; i < 120; i++) {
      if (check()) return
      await wait(8)
    }
    assert.fail(d.body.textContent)
  }
  const click = async (name) => {
    const b = button(name)
    assert.ok(b && !b.disabled, name)
    b.click()
    await wait(10)
  }
  async function fill(label, value) {
    const el = q('[aria-label="' + label + '"]')
    assert.ok(el, label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait(10)
  }
  const short = facts.slice(0, 2).join('\n')
  w.render({ ...trialInput, text: short, reference: short, parentRun: 'upstream' })
  await until(() => button('核验交付稿'))
  assert.equal(button('对照演练全文'), undefined)
  assert.equal(button('载入售后基准'), undefined)
  await fill('原始输入', trialInput.text)
  await click('重新提取预期')
  assert.equal(q('[aria-label="原始输入"]').value, trialInput.text)
  assert.equal(q('[aria-label="交付稿"]').value, short)
  await click('核验交付稿')
  assert.match(q('.m57-grade[data-pass=false]').textContent, /刻字/)
  assert.equal(w.trail().at(-1).parent, 'upstream')
  assert.doesNotMatch(JSON.stringify(w.trail()), /青禾|退款|刻字/)
  await click('查看执行链路')
  assert.equal(w.shared[2], w.trail().at(-1).run)
  await click('批量评测')
  assert.ok(q('[aria-label="授权本次评测"]').disabled)
  assert.equal(q('[aria-label="任务原文"]').value, '')
  for (const [i, task] of defaultEvaluationSuite().entries()) {
    if (i) await click('添加任务')
    await fill('任务名', task.name)
    await fill('任务目标', task.goal)
    await fill('任务原文', task.reference)
    await fill('预期原文', task.expected.join('\n'))
  }
  const approve = () => q('[aria-label="授权本次评测"]')
  assert.ok(button('开始对比').disabled)
  approve().click()
  await wait(10)
  await click('添加任务')
  assert.ok(!approve().checked && approve().disabled)
  await click('移除所选')
  assert.ok(!approve().disabled && !approve().checked)
  approve().click()
  await wait(10)
  await click('开始对比')
  await until(() => button('导出脱敏报告'))
  assert.match(d.body.textContent, /33%/)
  assert.match(d.body.textContent, /100%/)
  await click('导出脱敏报告')
  const contents = await downloads[0].text()
  assert.equal(JSON.parse(contents).rows.length, 6)
  assert.doesNotMatch(contents, /青禾|刻字|接驳|预约/)
})
