import assert from 'node:assert/strict'
import { test } from 'node:test'
import { call, fixture, key, people, settings } from './work-order-fixture.mjs'
import {
  readMemory, resolveMemorySelection, visibleMemoryTools,
} from '../backend/dist/modules/employees/application/memory-tools.js'

const name = 'recall_memory'
const order = {
  op: 'submit', approved: true, owner: 'lin', engine: 'model', employees: people.slice(0, 1),
  grants: [], limit: 8, goal: '核实活动时间', source: '以本次确认函为准。',
  routes: [{
    owner: 'lin', alias: settings.model, model: settings.model,
    destination: new URL(settings.endpoint).origin,
  }],
}
const grant = ({ owner, session, revision }) => ({ owner, session, revision })
const save = (page, data) => ({ op: 'saveMemory', approved: true, ...grant(page), ...data })

async function setup(t, decide) {
  const turns = []
  const f = fixture(t, async (_, { body }) => {
    const payload = JSON.parse(body)
    const input = JSON.parse(payload.messages.at(-1).content)
    const tool = payload.tools.find((tool) => tool.function.name === name)?.function
    turns.push({ input, body, tool })
    return decide(input)
  })
  f.ledger({ action: 'limit', target: '', calls: 24, usd: null })
  async function seed(owner, entries) {
    const { session } = await f.request({ op: 'record', owner, kind: 'reply', id: 'seed-' + owner })
    let page = await f.request({ op: 'memory', owner, session: session.id })
    for (const data of entries) page = await f.request(save(page, data))
    return page
  }
  async function submit(id, page) {
    const start = turns.length
    await f.request({ ...order, id, ...(page ? { memories: [grant(page)] } : {}) })
    const active = (task) => task.id === id && task.phase === 'done'
    const board = await f.read((tasks) => tasks.some(active))
    return { task: board.tasks.find(active), seen: turns.slice(start) }
  }
  return { ...f, seed, submit }
}

test('M90 分类和关键词只选中本人未读项，查正文后按原槽授权，切单不携带标题或分类', async (t) => {
  const f = await setup(t, ({ history, memoryIndex }) => {
    if (memoryIndex && history.length === 0) return call(name, { query: 'ＶＩＰ', layer: 'organization' })
    if (memoryIndex && history.length === 1) return call(name, { layer: 'preference' })
    return call('finish', { text: '已核实。' })
  })
  await f.seed('he', [{ title: '同事的规则', layer: 'organization', text: 'VIP 走同事的专用通道。' }])
  const page = await f.seed('lin', [
    { title: 'VIP', text: '个人备用通道。' },
    { title: '场馆规则', layer: 'organization', text: 'vip 参观须预约。' },
    { title: '写作约定', layer: 'preference', text: '优先说明时间。' },
  ])
  const { task, seen } = await f.submit('check', page)
  assert.equal(seen.length, 3)
  assert.deepEqual(seen[0].input.memoryLayers, page.entries.map((e) => e.layer ?? 'personal'))
  assert.deepEqual(seen[0].input.memoryIndex, page.entries.map((e) => e.title))
  assert.equal(seen[0].tool.parameters.properties.query.maxLength, 32)
  assert.doesNotMatch(seen[0].body, /参观须预约|优先说明时间/)
  assert.equal(seen[1].input.history[0].text, 'vip 参观须预约。')
  assert.equal(seen[2].input.history[1].text, '优先说明时间。')
  assert.equal(seen[2].tool, undefined)
  const slots = ['场馆规则', '写作约定'].map((title) => page.entries.findIndex((e) => e.title === title) + 1)
  assert.deepEqual(task.history.filter((e) => e.name === name).map((e) => e.args), slots.map((slot) => ({ slot })))
  assert.doesNotMatch(JSON.stringify(task), /ＶＩＰ|参观须预约|写作约定|memoryLayers/)
  assert.doesNotMatch(JSON.stringify(seen), /个人备用通道|同事的规则|同事的专用通道|ＶＩＰ/)
  const other = await f.submit('without')
  assert.equal(other.task.session, task.session)
  assert.equal(other.seen[0].tool, undefined)
  assert.equal(other.seen[0].input.memoryLayers, undefined)
  assert.doesNotMatch(other.seen[0].body, /场馆规则|参观须预约|写作约定/)
})

test('M90 更正、遗忘和重新派工后不再检出旧内容，无匹配不生成成功回执', async (t) => {
  const f = await setup(t, ({ history }) => {
    if (!history.length) return call(name, { query: '周四' })
    if (history.length === 1 && history[0].type === 'error') return call(name, { query: '周五' })
    return call('finish', { text: '复查完毕。' })
  })
  const old = await f.seed('lin', [
    { title: '核验结果', text: '原计划周四。', layer: 'organization' },
    { title: '备用', text: '旧版也要复核。' },
  ])
  const id = old.entries.find((e) => e.title === '核验结果').id
  const first = await f.submit('initial', old)
  assert.equal(first.seen.at(-1).input.history[0].text, '原计划周四。')
  const current = await f.request(save(old, { id, title: '核验结果', text: '更正为周五。' }))
  await assert.rejects(f.request({ ...order, id: 'stale', memories: [grant(old)] }))
  const second = await f.submit('revised', current)
  assert.deepEqual(second.seen.at(-1).input.history.map((e) => e.type), ['error', 'tool'])
  assert.equal(second.seen.at(-1).input.history[1].text, '更正为周五。')
  assert.doesNotMatch(JSON.stringify(second), /周四/)
  const forgotten = await f.request({ op: 'forgetMemory', ...grant(current), id, approved: true })
  f.close()
  f.open()
  const third = await f.submit('forgotten', forgotten)
  assert.equal(third.task.history.filter((e) => e.type === 'error').length, 2)
  assert.doesNotMatch(JSON.stringify(third), /周四|周五|核验结果/)
})

test('M90 标题精确优先且不扫描正文，非法查询、缺失授权和扫描期间换版不产生槽位', () => {
  const ref = { owner: 'lin', session: 'session', revision: 'a'.repeat(32) }
  const task = {
    ...order, id: 'task', root: 'task', team: ['lin'], session: ref.session,
    history: [], phase: 'thinking', memories: [ref],
  }
  const state = { tasks: [task], sessions: [{ id: ref.session, owner: 'lin' }], employees: order.employees }
  const titles = ['出行规则补充', '出行规则']
  let revision = ref.revision
  let scans = 0
  const repo = {
    index: () => ({ ...ref, revision, titles }),
    list: () => {
      scans++
      revision = 'b'.repeat(32)
      return {
        ...ref,
        entries: titles.map((title, i) => ({
          id: String(i).repeat(32), title, text: '周四', updated: 0,
        })),
      }
    },
  }
  const { input } = readMemory(repo, { key, state, task })
  const tools = visibleMemoryTools([{ name, parameters: { properties: { slot: { enum: [1, 2] } } } }], input)
  const usage = { input: 7, output: 4 }
  function search(args, memory = input) {
    const choice = resolveMemorySelection({ action: 'tool', name, args, usage }, tools, memory)
    assert.equal(choice.usage, usage)
    return choice.args
  }
  assert.deepEqual(search({ query: '出行规则' }), { slot: 2 })
  assert.deepEqual(search({ query: '补充', layer: 'personal' }), { slot: 1 })
  for (const args of [
    {}, { query: '' }, { query: ' ' }, { query: 'a'.repeat(33) }, { query: '周四', slot: 2 },
    { query: '周四', owner: 'he' }, { layer: 'unknown' }, { query: '周四', layer: 'organization' },
  ]) assert.deepEqual(search(args), {})
  assert.equal(scans, 0)
  assert.deepEqual(search({ query: '周四' }), {})
  assert.equal(scans, 1)
  assert.deepEqual(search({ query: '周四' }), {})
  assert.equal(scans, 1)
  task.memories = undefined
  assert.equal(readMemory(repo, { key, state, task }), undefined)
})
