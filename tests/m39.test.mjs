import assert from 'node:assert/strict'
import { fillField } from './manual-input.mjs'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const m = await load('frontend/modules/tools/application/sandbox.ts')
const domain = await load('shared/domain/office/model.ts')
const staff = await load('shared/domain/employees/agent.ts')
const c = domain.makeCompany('沙箱验证组', true)
const notes = { name: 'input.txt', text: '核对税费\n\n申请复核。' }
const sales = { name: 'input.csv', text: m.sales }
const job = (code = m.summaryCode, inputs = [notes], company = c) => ({
  owner: company.staff[0].id,
  company: company.id,
  code,
  inputs,
})
const execute = (input, company = c, signal = new AbortController().signal) =>
  m.execute(company, input, m.inspect(company, input), true, signal)
const print = async (code, inputs) => (await execute(job(code, inputs))).files[0]?.text

test('M39 · CSV subtotal and pending report, including non-default ledger and quoted fields', async () => {
  const run = await execute(job(m.salesCode, [sales]))
  assert.deepEqual(run.files, [
    { name: 'stdout.txt', text: '设计　240 元\n编辑　180 元\n合计 420 元\n' },
    { name: 'pending.txt', text: '待核对项目　修改\n' },
  ])
  assert.equal(
    run.characters,
    run.files.reduce((n, f) => n + f.text.length, 0),
  )
  assert.ok(run.steps > 4 && run.steps < m.limits.steps)
  const changed = {
    ...sales,
    text: '部门,项目,金额,状态\r\n"经营,内勤","示例""合同",99.5,通过\r\n办公,复核,0.5,通过',
  }
  assert.equal(
    await print(m.salesCode, [changed]),
    '经营,内勤　99.5 元\n办公　0.5 元\n合计 100 元\n',
  )
  await assert.rejects(
    execute(job(m.salesCode, [{ ...sales, text: '部门,项目,金额,金额\n旧,稿,5,0' }])),
    /表头/,
  )
  await assert.rejects(
    execute(job(m.salesCode, [{ ...sales, text: sales.text.replace('120', '待确认') }])),
    /第 5 行.*十进制/,
  )
})

test('M39 · nested loops, arithmetic, branching, multiple virtual files and Unicode counts', async () => {
  const output = await print(
    `amount = 0
for i in range(3)
 for j in range(i)
   amount = amount + (i * 2 - j) % 5
 end
 print index, " ", amount
end
if contains(read("rules.md"), "核对")
 print round(amount / 2), " / ", len("🍃青藤")
else
 print "skip"
end`,
    [notes, { name: 'rules.md', text: '核对本次交付' }],
  )
  assert.equal(output, '1 1\n2 6\n3 13\n7 / 3\n')
  const res = await execute(job())
  assert.deepEqual(
    res.files.map((f) => f.text),
    ['非空行 2 行，共 9 个字符。\n', '[1] 核对税费\n[3] 申请复核。\n'],
  )
  assert.equal(await print('print 1 + 2 * 3, " ", -8 / 4, " ", 0 != 1'), '7 -2 true\n')
  await assert.rejects(execute(job('print 1 / 0')), /数值超出/)
  await assert.rejects(execute(job('if 7\n print 1\nend')), /if 需要/)
})

test('M39 · preview binds the exact employee, file contents, program and company, runs once', async () => {
  const input = job()
  const preview = m.inspect(c, input)
  const signal = new AbortController().signal
  await assert.rejects(m.execute(c, input, preview, false, signal), /确认/)
  await m.execute(c, input, preview, true, signal)
  await assert.rejects(m.execute(c, input, preview, true, signal), /重新检查/)
  const changed = { ...input, inputs: [{ ...notes, text: '原文已改变' }] }
  await assert.rejects(m.execute(c, changed, m.inspect(c, input), true, signal), /重新检查/)
  await assert.rejects(
    m.execute(c, { ...input, code: 'print 99' }, m.inspect(c, input), true, signal),
    /重新检查/,
  )
  await assert.rejects(
    m.execute(c, { ...input, owner: c.staff[1].id }, m.inspect(c, input), true, signal),
    /重新检查/,
  )
  await assert.rejects(
    m.execute({ ...c, id: 'other' }, input, m.inspect(c, input), true, signal),
    /公司/,
  )
  const denied = structuredClone(c)
  denied.staff[0].agent = { ...staff.defaults(), tools: [] }
  assert.equal(m.current(denied, input, m.inspect(c, input)), false)
  assert.throws(() => m.inspect(denied, input), /未开启/)
  const old = m.inspect(c, input)
  old.code = 'print 11'
  await assert.rejects(m.execute(c, { ...input, code: old.code }, old, true, signal), /重新检查/)
})

test('M39 · only mounted paths and grammar are accepted, each run has isolated values and outputs', async () => {
  for (const code of [
    'print read("unmounted.txt")',
    'write "../hidden.txt", 1',
    'write "input.txt", 2',
    'write "foo.js", 1',
    'write "stdout.txt", 2',
    'print read("input.txt").length',
    'print custom("text")',
    'print 5; print 9',
    'if 1 == 1\n print 0',
    'print "unterminated',
    'for i in actions()\n print i\nend',
    'end',
  ]) {
    assert.throws(() => m.inspect(c, job(code)))
  }
  for (const name of [
    '../foo',
    './data.csv',
    '/tmp/file',
    'input.txt\n',
    'stdout.txt',
    'CON:text.txt',
    'https://site.invalid/data.txt',
  ]) {
    assert.throws(() => m.inspect(c, job('print 1', [{ name, text: 'ignored' }])), /虚拟文件名/)
  }
  assert.throws(() => m.inspect(c, job('print 1', [notes, notes])), /唯一/)
  assert.equal(
    await print('print read("input.txt")', [{ name: 'input.txt', text: 'print 9\n# 文本' }]),
    'print 9\n# 文本\n',
  )
  assert.equal(await print('price = 85\nprint price'), '85\n')
  await assert.rejects(execute(job('print price')), /尚未赋值/)
  const first = execute(job('print read("input.txt")'))
  const next = execute(job('print read("input.txt")', [{ name: 'input.txt', text: '第二份' }]))
  const [a, b] = await Promise.all([first, next])
  assert.equal(a.files[0].text, notes.text + '\n')
  assert.equal(b.files[0].text, '第二份\n')
})

test('M39 · bounded parsing, output, work, nesting and cancellation discard partial files', async () => {
  assert.throws(() => m.inspect(c, job('print 1\n'.repeat(1000))), /6000/)
  assert.throws(
    () => m.inspect(c, job('print 1', [{ ...notes, text: 'a'.repeat(30001) }])),
    /30000/,
  )
  assert.throws(() => m.inspect(c, job('for i in range(2)\n'.repeat(10) + 'print i')), /嵌套/)
  assert.throws(() => m.inspect(c, job('print ' + '('.repeat(28) + '1' + ')'.repeat(28))), /嵌套/)
  assert.throws(
    () =>
      m.inspect(
        c,
        job(Array.from({ length: 5 }, (_, i) => 'write "n' + i + '.txt", 5').join('\n')),
      ),
    /最多生成/,
  )
  await assert.rejects(
    execute(job('for i in range(10000)\n print "long message"\nend')),
    /输出超过/,
  )
  await assert.rejects(
    execute(
      job('print 0\nfor i in range(600)\n k = len(read("input.txt"))\nend', [
        { ...notes, text: 'k'.repeat(15000) },
      ]),
    ),
    /文本处理/,
  )
  const long = job('print 1\nfor i in range(10000)\n for j in range(10000)\n  n = i * j\n end\nend')
  await assert.rejects(execute(long), /执行步数/)
  const controller = new AbortController()
  const running = execute(long, c, controller.signal)
  setTimeout(() => controller.abort(), 5)
  await assert.rejects(running, { name: 'AbortError' })
  assert.equal(await print('print "新一单"'), '新一单\n')
})

const bundle = (
  await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
 import {createRoot} from 'react-dom/client'
 import Panel from './frontend/modules/tools/views/SandboxPanel'
 const root=createRoot(document.querySelector('main'))
 window.render=(id='C')=>{
   const c={id,name:'测试',staff:[{id:'A',name:'员工',role:'分析师',agent:{model:'writer',system:'先问清范围',tools:['build_brief','draft_markdown']}}],duty:{ledger:{limits:{'':{calls:8}},totals:{used:0,held:0},jobs:[]}}}
   const seed=id==='C'?{name:'知识摘录.md',text:'内部资料不得传给模型'}:undefined
   root.render(<Panel c={c} seed={seed} share={(...items)=>window.sent=items} canWrite={()=>!window.stale} model={async (...items)=>{window.invocations.push(items);return 'print 2 * 3'}} duty={{}}/>)
 }
 `,
    },
    write: false,
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text
async function panel(t) {
  const errors = []
  const dom = new JSDOM(
    '<meta name="consors-cloud" data-token="session"><meta name="consors-gateway" data-token="token" data-model="writer" data-destination="https://inference.invalid"><main></main>',
    {
      url: 'https://sandbox.invalid/',
      runScripts: 'outside-only',
      pretendToBeVisual: true,
      virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
    },
  )
  const w = dom.window,
    d = w.document
  const files = []
  Object.assign(w, {
    TextEncoder,
    TextDecoder,
    Blob,
    AbortController,
    structuredClone,
    invocations: [],
    fetch: () => assert.fail('unexpected network'),
  })
  w.URL.createObjectURL = (blob) => {
    files.push({ blob })
    return 'blob:sandbox'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () {
    files.at(-1).name = this.download
  }
  t.after(() => {
    dom.window.close()
    assert.deepEqual(errors, [])
  })
  w.eval(bundle)
  w.render()
  const button = (label) =>
    [...d.querySelectorAll('button,input[type=checkbox]')].find(
      (n) => n.textContent.trim() === label || n.getAttribute('aria-label') === label,
    )
  const until = async (fn) => {
    for (let n = 0; n < 150; n++) {
      if (fn()) return
      await delay(10)
    }
    assert.fail(d.body.textContent.slice(-620))
  }
  const click = async (name) => {
    await until(() => button(name) && !button(name).disabled)
    button(name).click()
    await delay(12)
  }
  const fill = async (name, text) => {
    const node = d.querySelector('[aria-label="' + name + '"]')
    Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value').set.call(node, text)
    node.dispatchEvent(new w.Event('input', { bubbles: true }))
    await delay(12)
  }
  await until(() => button('检查程序'))
  return { w, d, files, button, until, click, fill }
}
test('M39 · actual panel, file selection, one-use consent, export, cloud and team handoff', async (t) => {
  const { w, d, files, button, click, until } = await panel(t)
  assert.equal(d.querySelector('[aria-label="文件内容 1"]').value, '内部资料不得传给模型')
  assert.ok(!button('载入 CSV 示例'))
  await fillField(d.querySelector('[aria-label="虚拟文件名 1"]'), sales.name)
  await fillField(d.querySelector('[aria-label="文件内容 1"]'), sales.text)
  await fillField(d.querySelector('[aria-label="程序源码"]'), m.salesCode)
  await click('检查程序')
  assert.ok(button('运行程序').disabled)
  assert.ok(d.querySelector('[aria-label="程序源码"]').disabled)
  await click('仅授权本次运行')
  await click('运行程序')
  await until(() => d.querySelector('.m39-result pre'))
  assert.match(d.querySelector('.m39-result pre').textContent, /合计 420 元/)
  await click('下载当前输出')
  assert.equal(files[0].name, 'stdout.txt')
  assert.equal(await files[0].blob.text(), d.querySelector('.m39-result pre').textContent)
  await click('交给云端任务')
  assert.equal(w.sent[0], 40)
  assert.match(w.sent[2], /合计 420 元/)
  assert.doesNotMatch(w.sent[2], /pending|手册|待核对/)
  await click('pending.txt')
  await click('交给团队协作')
  assert.equal(w.sent[0], 13)
  assert.equal(w.sent[1], 'pending.txt')
  assert.match(w.sent[2], /待核对/)
  assert.equal(w.invocations.length, 0)
  w.render('another')
  await until(() => !d.querySelector('.m39-result'))
  assert.doesNotMatch(d.querySelector('[aria-label="文件内容 1"]').value, /内部资料/)
  w.stale = true
  await click('检查程序')
  await until(() => d.querySelector('[role=alert]'))
  assert.equal(button('运行程序'), undefined)
})
test('M39 · drafting authorization excludes current files and never runs the returned program', async (t) => {
  const { w, d, click, button, fill, until } = await panel(t)
  assert.match(d.body.textContent, /inference.invalid/)
  assert.match(d.body.textContent, /先问清范围/)
  await fill('程序起草目标', '算出 2 乘 3 的结果')
  assert.ok(button('请求程序草稿').disabled)
  await click('授权模型起草')
  await click('请求程序草稿')
  await until(() => button('采用草稿，不运行'))
  assert.equal(w.invocations.length, 1)
  assert.equal(w.invocations[0][2], '算出 2 乘 3 的结果')
  assert.doesNotMatch(JSON.stringify(w.invocations), /内部资料不得传给模型|知识摘录/)
  await click('采用草稿，不运行')
  assert.equal(d.querySelector('[aria-label="程序源码"]').value, 'print 2 * 3')
  assert.equal(button('运行程序'), undefined)
  assert.equal(d.querySelector('.m39-result'), null)
  await click('检查程序')
  await click('仅授权本次运行')
  await click('运行程序')
  await until(() => d.querySelector('.m39-result pre'))
  assert.equal(d.querySelector('.m39-result pre').textContent, '6\n')
})

test('M39 · cancel on the panel, recover cleanly, block stale downloads and transfers', async (t) => {
  const { w, d, files, fill, click, until } = await panel(t)
  await fill(
    '程序源码',
    'print 1\nfor i in range(10000)\n for j in range(10000)\n  n = i * j\n end\nend',
  )
  await click('检查程序')
  await click('仅授权本次运行')
  await click('运行程序')
  await click('停止')
  await until(() => d.body.textContent.includes('已停止，本次未保留输出'))
  assert.equal(d.querySelector('.m39-result'), null)
  await fill('程序源码', 'print 2')
  await click('检查程序')
  await click('仅授权本次运行')
  await click('运行程序')
  await until(() => d.querySelector('.m39-result pre'))
  assert.equal(d.querySelector('.m39-result pre').textContent, '2\n')
  w.stale = true
  await click('下载当前输出')
  await click('交给云端任务')
  assert.equal(files.length, 0)
  assert.equal(w.sent, undefined)
  assert.match(d.querySelector('[role=alert]').textContent, /存档已变化/)
})

test('M39 · accept plain and fenced model drafts but no extra lines, oversize or invisible controls', () => {
  const fence = String.fromCharCode(96).repeat(3)
  assert.equal(m.authored('  print 2  '), 'print 2')
  assert.equal(m.authored(fence + 'text\r\nprint 42\r\n' + fence), 'print 42')
  assert.throws(
    () => m.inspect(c, job(m.authored('正文\n' + fence + '\nprint 2\n' + fence))),
    /第 1 行/,
  )
  assert.throws(() => m.authored('a'.repeat(6001)), /过长/)
  assert.throws(() => m.authored('print "1\u202e"'), /无效/)
})

test('M39 · transferred material selects numbered notes, offline cloud action preserves results', async (t) => {
  const { w, d, files, click, until } = await panel(t)
  d.querySelector('meta[name=consors-cloud]').remove()
  await click('检查程序')
  await click('仅授权本次运行')
  await click('运行程序')
  await until(() => d.querySelector('.m39-result pre'))
  await click('交给云端任务')
  assert.match(d.querySelector('[role=alert]').textContent, /离线版未连接云端/)
  assert.equal(w.sent, undefined)
  await click('下载当前输出')
  assert.equal(files[0].name, 'notes.txt')
  assert.equal(await files[0].blob.text(), '[1] 内部资料不得传给模型\n')
})

test('M39 · explicit file picker mounts only UTF-8 copies under generated names', async (t) => {
  const { w, d, fill, click, until } = await panel(t)
  const picker = d.querySelector('input[type=file]')
  function select(file) {
    Object.defineProperty(picker, 'files', { value: [file], configurable: true })
    picker.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  select({ name: '资料.csv', size: 1, arrayBuffer: async () => new Uint8Array([255]).buffer })
  await until(() => d.querySelector('[role=alert]')?.textContent.includes('UTF-8'))
  assert.equal(d.querySelector('[aria-label="文件内容 2"]'), null)
  const blob = new Blob(['金额\n20\n11'])
  select({ name: '私密原始文件名.CSV', size: blob.size, arrayBuffer: () => blob.arrayBuffer() })
  await until(() => d.querySelector('[aria-label="文件内容 2"]'))
  assert.equal(d.querySelector('[aria-label="虚拟文件名 2"]').value, 'file1.csv')
  assert.equal(d.querySelector('[aria-label="文件内容 2"]').value, '金额\n20\n11')
  assert.doesNotMatch(d.body.textContent, /私密原始文件名/)
  await fill('程序源码', 'for row in csv("file1.csv")\n print number(field(row,"金额")) * 2\nend')
  await click('检查程序')
  await click('仅授权本次运行')
  await click('运行程序')
  await until(() => d.querySelector('.m39-result pre'))
  assert.equal(d.querySelector('.m39-result pre').textContent, '40\n22\n')
  assert.equal(w.invocations.length, 0)
})
