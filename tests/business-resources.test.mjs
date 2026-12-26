import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'

const { runBusiness } = await load('frontend/modules/employees/application/business/index.ts')
const { makeCompany } = await load('shared/domain/office/model.ts')
const { pluginStoreKey } = await load('frontend/modules/tools/application/plugins.ts')

function fixture() {
  const c = makeCompany('合成调研社', true)
  const draft = { company: c, shelf: null, changes: [] }
  const storage = new Map()
  const signal = new AbortController().signal
  const ports = {
    read: () => c, current: () => true, write(fn) { fn(c); return true },
    storage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k,v) },
  }
  function run(module, action, input = {}) {
    return runBusiness({ c, draft, ports, signal }, { module: String(module), action, input: JSON.stringify(input) })
  }
  return { c, draft, signal, ports, storage, run }
}
const owner = '林夏'
const title = '新款说明'
const query = '退货'
const body = '退货前必须核对签收日期。\n收到货物后一个工作日内退款。'
const read = (run, id) => run(15,'search',{ owner: id, query })

test('M15 M38 授权后检索只传位置，混合检索限定转交，修订使旧编号失效', async () => {
  const { run, c } = fixture()
  const { id } = (await run(15,'add',{ title, body, scope: 'employee', reader: owner })).observation
  assert.deepEqual((await read(run, '阿禾')).observation, [])
  const { observation } = await read(run,owner)
  assert.equal(observation[0].doc, id)
  assert.doesNotMatch(JSON.stringify(observation), /核对签收日期/)
  const request = { owner, query, ranks: '1', title: '摘引' }
  await assert.rejects(run(38,'extract',request), /全公司/)
  await assert.rejects(run(15,'excerpts',request), /全公司/)
  await run(15,'grant',{ id, scope: 'company' })
  const temp = await run(54,'temporary',{ owner, query, ranks:'1', goal:'签收日期' })
  assert.ok(temp.observation.length)
  assert.doesNotMatch(JSON.stringify(temp.observation), /签收日期/)
  assert.equal((await run(54,'list',{ owner })).observation.total,0)
  await run(38,'extract',request)
  assert.match(c.m18.files[0].versions[0].content.text, /签收日期/)
  const updated = await run(15,'revise',{ id, body: '自签收之日起七天可退货。' })
  assert.notEqual(updated.observation.id,id)
  assert.equal(c.m15.docs.find(row => row.id === id).disabled, true)
  await run(15,'retire',{ id, mode:'forget' })
  assert.equal(c.m15.docs.length,1)
})

test('M34 M46 个人记忆不能转交，撤销后不能读取，规则版本按反馈发布和停用', async () => {
  const { run, c } = fixture()
  const { id } = (await run(34,'save',{ owner, title, body, days: '30', scope:'personal' })).observation
  assert.equal((await run(34,'search',{ owner:'阿禾' })).observation.total,0)
  assert.doesNotMatch(JSON.stringify((await run(34,'search',{ owner })).observation), /新款说明|签收日期/)
  await assert.rejects(run(34,'extract',{ owner, title, ids:id }), /公司记忆/)
  await run(34,'retire',{ owner, id, mode:'disable' })
  await assert.rejects(run(34,'read',{ owner, id }), /不可读取/)
  const feedback = '下次交稿时请补齐负责人和期限。'
  const keys = (await run(46,'evidence',{ feedback })).observation.items[0].key
  const result = await run(46,'compare',{ feedback, keys })
  assert.ok(result.observation.fixture)
  assert.equal(c.m46,undefined)
  await run(46,'publish',{ feedback, keys })
  assert.equal(c.m46.tracks[0].active,1)
  await run(46,'switch',{ version:'0' })
  assert.equal(c.m46.tracks[0].active,0)
})

test('M53 M54 压缩和记忆索引按本人持有，提交前不写入，撤回后不再转交', async () => {
  const { run, storage, signal, c } = fixture()
  const first = await run(54,'index',{ owner, title, body })
  const stale = await run(54,'index',{ owner, title, body })
  assert.equal(storage.size,0)
  await first.execute(signal)
  await assert.rejects(stale.execute(signal), /其他页面更新/)
  assert.equal((await run(54,'list',{ owner:'阿言' })).observation.total,0)
  const result = await run(54,'search',{ owner, query })
  assert.equal(result.observation[0].line,1)
  assert.doesNotMatch(JSON.stringify(result.observation), /签收日期/)
  const selection = await run(54,'extract',{ owner, query, ranks:'1', budget:'80' })
  const revoke = await run(54,'retire',{ owner, id:result.observation[0].doc, mode:'revoke' })
  await revoke.execute(signal)
  await assert.rejects(selection.execute(signal), /召回|依据/)
  const compact = await run(53,'compact',{ owner, title, goal: query, budget:'80', body })
  await compact.verify(signal)
  assert.match(c.m18.files[0].versions[0].content.text, /退货/)
})

test('M14 M55 工具和插件按单调用，撤权或停用后阻断，未确认不执行', async () => {
  const { run, draft, c, storage, signal } = fixture()
  const skill = { id:'mask', owner }
  await run(14,'builtin',{ id:'mask' })
  await assert.rejects(run(14,'run',{ ...skill, body }), /授权/)
  await run(14,'grant',{ ...skill, mode:'allow' })
  const accepted = await run(14,'run',{ ...skill, body:'hello@example.org' })
  assert.equal(c.m14.receipts.length,0)
  assert.doesNotMatch(await accepted.execute(signal), /hello@example.org/)
  assert.equal(c.m14.receipts.length,1)
  await run(14,'export',{ ...skill, title:'脱敏结果' })
  assert.doesNotMatch(c.m18.files[0].versions[0].content.text, /hello@example.org/)
  const pending = await run(14,'run',{ ...skill, body })
  await run(14,'grant',{ ...skill, mode:'revoke' })
  await assert.rejects(pending.execute(signal), /授权/)
  await assert.rejects(run(14,'export',skill), /授权/)
  const id = 'sample.aftercare'
  await run(55,'install',{ id })
  assert.equal(storage.size,0)
  storage.set(pluginStoreKey(c.id),draft.shelf)
  const plugin = await run(55,'run',{ id, body })
  assert.match(await plugin.execute(signal), /签收日期/)
  const transfer = await run(56,'run',{ name: title, plugin: id })
  assert.doesNotMatch(JSON.stringify(transfer.observation), /签收日期/)
  assert.match(transfer.preview.join(' '), /签收日期/)
  await run(55,'status',{ id, mode:'disable' })
  storage.set(pluginStoreKey(c.id),draft.shelf)
  await assert.rejects(transfer.execute(signal), /变更|变化/)
  await assert.rejects(run(55,'run',{ id, body }), /状态/)
})

test('M36 调研交付逐站核准，模拟网页原文保留行号，授权后落到原待审任务与办公文件', async t => {
  const { run, c, signal } = fixture()
  const domain = 'https://catalog.example.org'
  let reads = 0
  const original = globalThis.document
  globalThis.document = { querySelector: () => ({ dataset:{ token:'fixture' } }) }
  t.after(() => { if (original) globalThis.document = original; else delete globalThis.document })
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const cmd = JSON.parse(options.body)
    if (cmd.action === 'origins') return Response.json({ origins:[domain] })
    assert.equal(cmd.action,'read')
    assert.equal(cmd.confirmed,true)
    reads++
    return Response.json({ url:cmd.url, kind:'text', body:'团队版每人每月 50 元，按年付费。\n限制：工作区最多 20 人。' })
  })
  await assert.rejects(run(36,'read',{ url:'https://elsewhere.example.org/' }), /公开/)
  const prepared = await run(36,'read',{ url:domain + '/price' })
  assert.equal(reads,0)
  await prepared.execute(signal)
  assert.equal(reads,1)
  const pages = (await run(36,'history')).observation[0].id
  const delivery = await run(-1,'produce',{ pages, title, owner, members:'阿言,阿禾', goal:'核对限制和每人每月价格', seats:'5' })
  assert.equal(c.tasks.length,0)
  await delivery.execute(signal)
  assert.equal(c.tasks[0].state,'review')
  assert.equal(c.m13.runs[0].calls,0)
  assert.equal(c.m18.files.length,2)
  const source = (await run(15,'sources')).observation.items[0]
  assert.doesNotMatch(JSON.stringify(source), /团队版每人/)
  await run(15,'collect',{ rank: String(source.rank), title:'决策依据', scope:'company' })
  assert.equal(c.m15.docs[0].text,c.tasks[0].work.body)
  assert.match(JSON.stringify(c.m18.files), /\[1:1\]/)
})
