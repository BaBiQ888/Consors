import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { load } from './load.mjs'
import { management } from './company-fixture.mjs'

const { businessCatalog, runBusiness } = await load('frontend/modules/employees/application/business/index.ts')
const { companyTools, parseCompanyCall } = await load('shared/contracts/company-assistant.ts')
const { researchRoute } = await load('frontend/contracts/navigation.ts')
const { moduleDestinations } = await load('frontend/app/workbench/destinations.ts')

test('M110 逐项比对真实工作台、显示去向和模型可发现的业务执行器', async () => {
  const source = await readFile(new URL('../frontend/app/workbench/registry.ts', import.meta.url), 'utf8')
  const expected = [...source.matchAll(/\{ id: (\d+|researchRoute), name: '([^']+)'/g)]
    .map(([, id, name]) => ({ id: id === 'researchRoute' ? researchRoute : Number(id), name }))
    .sort((a,b) => a.id - b.id)
  assert.equal(expected.length, 59)
  assert.equal(moduleDestinations(expected).size, expected.length)
  const audit = await readFile(new URL('../docs/architecture/business-tools.md', import.meta.url), 'utf8')
  const table = audit.split('\n').filter(line => /^\| (M\d+|独立入口) /.test(line))
  const all = businessCatalog()
  assert.equal(table.length, all.length)
  assert.deepEqual(table.map(line => {
    const [, label,, , actions, native] = line.split('|').map(s => s.trim())
    return [label, actions, native]
  }), all.map(m => [
    (m.module === '-1' ? '独立入口' : 'M' + m.module) + ' ' + m.name,
    m.actions.join('、') || '沿用专用工具', m.native?.join('、') || '—',
  ]))
  assert.deepEqual(all.map(m => ({ id: Number(m.module), name: m.name })), expected)
  for (const { module, native, actions } of all) {
    assert.ok(native?.length || actions.length)
    for (const tool of native ?? []) assert.ok(companyTools.some(t => t.name === tool))
    const detail = businessCatalog(module)
    assert.deepEqual(detail.actions.map(a => a.action), actions)
    for (const spec of detail.actions) {
      assert.ok(spec.description)
      const input = JSON.stringify({ approvedByModel: 'yes' })
      const { args } = parseCompanyCall({ name: 'business_execute', arguments: { module, action: spec.action, input } })
      await assert.rejects(runBusiness({ signal: new AbortController().signal }, args), /必填字段|不接受该字段/)
    }
  }
})
test('未登记动作、越权字段、取消与非文本参数不能修改草稿', async () => {
  const f = management()
  f.hire('小唐')
  const c = f.read()
  const original = structuredClone(c)
  const draft = { company: c, changes: [] }
  const controller = new AbortController()
  const run = (action, input) => runBusiness({ c, draft, signal: controller.signal }, { module: '17', action, input })
  assert.throws(() => businessCatalog('constructor'))
  for (const key of ['constructor','__proto__','toString']) await assert.rejects(run(key), /目录/)
  for (const input of ['[]','{','{"name":1}','{"name":"小唐","__proto__":"yes"}','{"name":"小唐","company":"其他"}'])
    await assert.rejects(run('promote', input))
  controller.abort()
  await assert.rejects(run('promote', '{"name":"小唐"}'), { name: 'AbortError' })
  assert.deepEqual(c, original)
  assert.deepEqual(draft.changes, [])
})
