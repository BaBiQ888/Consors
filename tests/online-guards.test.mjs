// Contract checks only. No model request or business action is replayed here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepare } from '../backend/dist/application/generation-policy.js'
import { rejectionHint } from '../backend/dist/providers/response.js'
import { readFile } from 'node:fs/promises'
import { startingCompany, selectRequests, userInput, key } from './online-requests.mjs'
import { load } from './load.mjs'
import { inventory, requests } from './goals-packet.mjs'

const { businessDirectory } = await load('frontend/modules/employees/application/business/index.ts')
const catalog = inventory()

test('M110 线上问题只含用户需求及核验标识，简明目录与执行器逐项相等', () => {
  const keys = rows => new Set(rows.map(x => x.module + '/' + x.action))
  const entries = businessDirectory().flatMap(([module, name, actions]) => {
    assert.ok(name && actions)
    return actions.split(' ').map(action => ({module, action}))
  })
  const prompts = requests()
  assert.equal(entries.length, 329)
  assert.deepEqual(keys(entries), keys(catalog))
  assert.deepEqual(keys(prompts), keys(catalog))
  for (const prompt of prompts) {
    assert.deepEqual(Object.keys(prompt).sort(), ['action','file','goal','module'])
    assert.ok(prompt.goal.length && prompt.goal.length <= 1200)
  }
})

test('M101 根据本次授权与待确认状态缩小实际传给模型的函数声明，不改变其他会话', () => {
  const tools = state => prepare({model:'test',models:['test']},{
    management:true,role:'公司管理助手',prompt:'查询公司状态',source:JSON.stringify(state),
  }).request.tools
  const hasNext = state => Object.hasOwn(tools(state).find(t=>t.name==='finish').parameters.properties,'next')
  assert.ok(hasNext({}))
  const initial={canContinue:false,knowledgeCredential:false}
  assert.ok(!hasNext(initial))
  assert.ok(!tools(initial).some(t=>t.name.startsWith('knowledge_')))
  assert.ok(tools(initial).some(t=>t.name==='business_catalog'))
  assert.ok(hasNext({canContinue:true,knowledgeCredential:false}))
  assert.ok(tools({knowledgeCredential:true}).some(t=>t.name==='knowledge_list'))
  assert.ok(hasNext({}))
})

test('M33 免费额度耗尽与普通权限拒绝分开提示，不传播错误正文、凭据或链接', async () => {
  const hint = (status, payload) =>
    rejectionHint(Response.json(payload,{status}),new AbortController().signal)
  const message = 'Free quota exhausted. Sensitive diagnostic https://test.invalid/secret'
  const quota = await hint(403,{error:{code:'PERMISSION_DENIED',message}})
  assert.match(quota,/免费额度已耗尽/)
  assert.doesNotMatch(quota,/Sensitive|secret|https/)
  assert.equal(await hint(403,{code:'PERMISSION_DENIED',message}),quota)
  assert.equal(await hint(403,{error:{code:'PERMISSION_DENIED',message:'not allowed'}}),'该模型未授权。')
  assert.equal(await hint(403,{message:message.repeat(300)}),'该模型未授权。')
  assert.match(await hint(401,{message}),/密钥/)
  assert.match(await hint(429,{message}),/限流/)
})

test('M110 选择单组需求并保留组内前置描述，拒绝不存在的范围', async () => {
  const group = selectRequests('org:21', '21/tools')
  assert.equal(key(group[0]), '21/add')
  assert.equal(key(group.at(-1)), '21/tools')
  assert.ok(group.every(r => r.module === '21'))
  assert.ok(group.filter(r => r.action === 'visit').length > 1)
  assert.throws(() => selectRequests('org:21', '17/train'))
  assert.throws(() => selectRequests('org:21,101'))
  assert.throws(() => selectRequests('all'))
  for (const {goal} of requests()) {
    const input = userInput(goal)
    assert.ok(input.goal.startsWith(goal) && input.goal.length <= 1200)
    if (input.file) assert.ok(input.file.size > 0)
  }
})

test('M110 线上清单逐项对应可执行目录，各阶段尝试数与进度相符', async () => {
  const md = await readFile('docs/acceptance/M110-online.md', 'utf8')
  const progress = new Map()
  const rows = md.split('\n').filter(line => /^\| \d+ \|/.test(line))
  const count = cell => {
    if (cell === '—') return 0
    assert.match(cell, /^\d+\/\d+$/)
    const [hits,total] = cell.split('/').map(Number)
    assert.ok(total>0 && hits<=total)
    return hits
  }
  for (const line of rows) {
    const [, , , code, links, component, page, status] = line.split('|').map(v=>v.trim())
    const op = code.slice(1,-1)
    assert.ok(!progress.has(op))
    assert.ok(links.includes('../../tests/goals-'))
    const here = count(page), earlier = count(component)
    if (here) assert.equal(status,'页面收到结果')
    else if (earlier) assert.equal(status,'仅组件联调')
    else if (component === '—' && page === '—') assert.equal(status,'待测')
    else assert.ok(['待复验','额度阻断'].includes(status))
    progress.set(op,status)
  }
  assert.deepEqual(new Set(progress.keys()), new Set(catalog.map(key)))
})

test('M110 会议与收支素材可载入，未预填发言、决议和交易', async () => {
  const {restore} = await load('shared/domain/office/model.ts')
  const goals = selectRequests('management:16,19').map(r=>r.goal)
  const company = startingCompany(goals)
  const restored = restore(JSON.stringify({format:'consors-company',version:1,company}), [])
  assert.equal(restored.m16.meetings[0].issues[0].posts.length,0)
  assert.ok(!restored.m16.meetings[0].issues[0].resolution)
  assert.equal(restored.tasks.length,1)
  assert.ok(!restored.tasks[0].work.body)
  assert.equal(restored.m19?.entries.length ?? 0,0)
})
