import assert from 'node:assert/strict'
import { test } from 'node:test'
import { management } from './company-fixture.mjs'
import { load } from './load.mjs'
import { restrictedRoots } from '../backend/dist/modules/employees/domain/orders.js'
import { hash } from '../backend/dist/modules/employees/domain/turns.js'
const { backup, restore, makeCompany } = await load('shared/domain/office/model.ts')
const { importedGrants, automaticPairs, orderPerson } = await load('frontend/modules/employees/hooks/harnessClient.ts')
const { entryRoster } = await load('frontend/modules/employees/hooks/entryConsent.ts')
const { openPluginCenter, examplePlugin, pluginMarket } = await load('frontend/modules/tools/application/plugins.ts')
const { planCompanyRequest } = await load('frontend/modules/employees/application/companyAssistant.ts')
const pairs = c => automaticPairs(importedGrants(c))
function order(c, scheduled = false) {
  return entryRoster(c, undefined, c.staff.map(s => s.id), pairs(c), scheduled)
}

test('M104 按部门和岗位批量选用，去重，隔离新旧单、周期、导入和撤权', () => {
  const { tool, set, hire, read } = management()
  tool('department_create', { department: '服务部' })
  tool('department_create', { department: '销售部' })
  hire('甲')
  hire('乙')
  hire('丙', '销售', { department: '销售部' })
  set({ department: '服务部' }, ['local:mask'], 'grant')
  assert.deepEqual(order(read()).grants, [])
  set({ department: '服务部' }, ['local:mask'])
  set({ role: '质检员' }, ['local:mask'])
  const original = order(read())
  const [a, b] = read().staff
  assert.deepEqual(original.grants[0].owners, [a.id, b.id])
  assert.deepEqual(order(read(), true).grants, [])
  assert.deepEqual(order(restore(backup(read()), [])).grants, [])
  const snapshot = read()
  assert.throws(() => set({ names: ['甲', '不在岗'] }, ['local:mask'], 'disable'))
  assert.equal(snapshot, read())
  const state = { employees: read().staff.map(orderPerson),
    tasks: [{ id: 'old', phase: 'queued', team: [a.id,b.id], grants: original.grants }] }
  const restrict = () => restrictedRoots(state, {
    people: read().staff.map(p => ({ id: p.id, hash: hash(orderPerson(p)) })),
    permits: importedGrants(read()).map(g => ({ id: g.id, hash: hash(g.item), owners: g.owners })),
  })
  set({ names: ['丙'] }, ['local:table'])
  assert.equal(original.grants.length, 1)
  assert.deepEqual(restrict(), [])
  set({ names: ['甲'] }, ['local:mask'], 'disable')
  assert.deepEqual(restrict(), ['old'])
  assert.deepEqual(order(read()).grants.find(g => g.id === 'local:mask').owners, [b.id])
  set({ names: ['乙'] }, ['local:mask'], 'revoke')
  assert.equal(order(read()).grants.length, 1)
})

test('M104 插件持续授权保留在当前公司，停用与复职不重新取得旧插件', t => {
  let saved = null
  const c = makeCompany('空公司', false)
  const storage = { getItem: () => saved, setItem: (_, next) => { saved = next } }
  const id = openPluginCenter(c.id, storage).inspect(examplePlugin).confirm(true)
  const { hire, read, plugins, set, tool } = management(c, saved)
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: plugins } })
  t.after(() => { delete globalThis.localStorage })
  hire('甲')
  set({ names: ['甲'] }, ['plugin:' + id])
  assert.equal(order(read()).grants.length, 1)
  const before = read().staff[0].id
  tool('employee_status', { name: '甲', action: 'suspend' })
  tool('employee_status', { name: '甲', action: 'resume' })
  assert.equal(read().staff[0].id, before)
  assert.equal(importedGrants(read()).length, 0)
  set({ names: ['甲'] }, ['plugin:' + id])
  assert.equal(order(read()).grants.length, 1)
})

test('M104 插件全局暂停期间允许收回，拒绝扩大授权', () => {
  const c = makeCompany('合成公司', true)
  let saved = null
  const storage = { getItem: () => saved, setItem: (_, next) => { saved = next } }
  const open = () => openPluginCenter(c.id, storage)
  const id = open().inspect(examplePlugin).confirm(true)
  const ids = c.staff.map(s => s.id)
  open().setOwners(id, [ids[0]], ids)
  open().change(id, 'disable')
  const { plugins, set } = management(c, saved)
  assert.throws(() => set({ names: [c.staff[0].name] }, ['plugin:' + id]), /未启用/)
  set({ names: [c.staff[0].name] }, ['plugin:' + id], 'revoke')
  saved = plugins()
  open().change(id, 'enable')
  assert.deepEqual(open().entries[0].owners, [])
})

test('M104 插件依赖须同人持续开启，仅分配依赖时不自动带入新单', t => {
  let saved = null
  const c = makeCompany('合成公司', false)
  const storage = { getItem: () => saved, setItem: (_, next) => { saved = next } }
  const base = 'plugin:' + openPluginCenter(c.id, storage).inspect(examplePlugin).confirm(true)
  const review = 'plugin:' + openPluginCenter(c.id, storage).inspect(pluginMarket[1].source).confirm(true)
  const { hire, read, plugins, set } = management(c, saved)
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: plugins } })
  t.after(() => { delete globalThis.localStorage })
  hire('甲')
  const target = { names: ['甲'] }
  set(target, [base], 'grant')
  assert.throws(() => set(target, [review]), /依赖/)
  set(target, [base, review])
  assert.equal(order(read()).grants.length, 2)
  set(target, [base], 'grant')
  assert.equal(order(read()).grants.length, 0)
})

test('M104 撤权同步失败显式待核对，不发起新单，写盘失败回滚插件', async () => {
  const c = makeCompany('测试公司', true)
  let shelf = null
  const storage = { getItem: () => shelf, setItem: (_, v) => { shelf = v }, removeItem: () => { shelf = null } }
  const id = openPluginCenter(c.id, storage).inspect(examplePlugin).confirm(true)
  const before = shelf
  const ports = {
    read: () => c, storage, current: () => true, models: ['demo'],
    sync: async () => { throw Error('offline') }, dispatch: assert.fail,
  }
  async function proposal(write) {
    const steps = [
      ['capability_set', { names: ['林夏'], ids: ['plugin:' + id], action: 'enable' }],
      ['work_assign', { name: '林夏', goal: '复核' }],
      ['finish', { message: '核对结果' }],
    ]
    return planCompanyRequest({ ...ports, write, async decide() {
      const [name, args] = steps.shift()
      return JSON.stringify({ name, arguments: args })
    } }, '测试', [], new AbortController().signal, () => {})
  }
  const rejected = await proposal(() => false)
  assert.equal(rejected.review, true)
  await assert.rejects(rejected.submit(), /没有保存/)
  assert.equal(shelf, before)
  const ok = await proposal(edit => { edit(c); return true })
  assert.match((await ok.submit()).warning, /同步未确认/)
})
