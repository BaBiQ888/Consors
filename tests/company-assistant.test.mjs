import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { open72 } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'
import { call } from './work-order-fixture.mjs'
import { load } from './load.mjs'
const { makeCompany } = await load('shared/domain/office/model.ts')
const { planCompanyRequest } = await load('frontend/modules/employees/application/companyAssistant.ts')
const answer = (name, args) => JSON.stringify({ name, arguments: args })
const finish = answer('finish', { message: '请查看实际结果。' })
const create = answer('employee_create', { name: '小岚', role: '质检员' })
function fixture(decide) {
  let c = makeCompany('合成公司', false)
  return {
    storage: { getItem: () => null },
    read: () => c,
    write(edit) {
      const draft = structuredClone(c)
      edit(draft)
      c = draft
      return true
    },
    current: () => true,
    decide, models: ['demo'], dispatch: assert.fail, sync: async () => {},
  }
}
function plan(ports, signal = new AbortController().signal) {
  return planCompanyRequest(ports, '安排一名质检员', [], signal, () => {})
}
test('M101 同一目标按最新观察决定是否招聘，不重复提交', async () => {
  const ports = fixture(async (_, goal, source) => {
    const context = JSON.parse(source)
    if (!context.observations.length) return answer('organization_list', {})
    return !context.observations[0].value.people.length && !context.staged.length ? create : finish
  })
  const proposal = await plan(ports)
  assert.equal(ports.read().staff.length, 0)
  assert.equal((await proposal.submit()).records.length, 1)
  await assert.rejects(proposal.submit(), /已经处理/)
  assert.equal((await (await plan(ports)).submit()).records.length, 0)
  assert.equal(ports.read().staff.length, 1)
})
test('M101 取消、过期、未知工具、多余参数与重复调用不写入', async () => {
  const control = new AbortController()
  const cancelled = fixture(async () => { control.abort(); return create })
  await assert.rejects(plan(cancelled, control.signal), /abort/i)
  const timeout = AbortSignal.abort(new DOMException('超时', 'TimeoutError'))
  await assert.rejects(plan(fixture(assert.fail), timeout), { name: 'TimeoutError' })
  const draft = [create, answer('clarify', { message: '部门名称是什么？' })]
  const clarify = fixture(async () => draft.shift())
  const result = await (await plan(clarify)).submit()
  assert.equal(result.records.length, 0)
  assert.equal(clarify.read().staff.length, 0)
  for (const bad of [answer('unknown', {}), answer('employee_create', { name: '职员', approved: true }), create]) {
    const ports = fixture(async () => bad)
    await assert.rejects(plan(ports), /无效|重复/)
    assert.equal(ports.read().staff.length, 0)
  }
  const calls = [create, finish]
  const ports = fixture(async () => calls.shift())
  const proposal = await plan(ports)
  ports.read().depts.push('新增')
  await assert.rejects(proposal.submit(), /变化/)
  assert.equal(ports.read().staff.length, 0)
})
test('M101 写入后可以再次核对，读操作不能清除写入失败，补齐依赖后可重试', async () => {
  const inspect = answer('capability_inspect', { name: '小岚' })
  const disable = answer('capability_set', { names: ['小岚'], action: 'disable', ids: ['build_brief'] })
  const enable = id => answer('capability_set', { names: ['小岚'], action: 'enable', ids: [id] })
  const calls = [create, inspect, disable, inspect, enable('local:actions'), answer('organization_list', {}), finish]
  const ports = fixture(async () => calls.shift())
  await assert.rejects(plan(ports), /未通过/)
  assert.equal(ports.read().staff.length, 0)
  calls.push(create, disable, enable('local:actions'), enable('build_brief'), enable('local:actions'), finish)
  assert.equal((await (await plan(ports)).submit()).records.length, 4)
})

test('M101 空公司原生工具连续建组、配置、接单和计费，管理工具不下放', async t => {
  const c = makeCompany('合成公司', false)
  const scope = { client: 'd'.repeat(48), company: c.id }
  const settings = config({ CONSORS_MODEL: 'test-management' })
  const store = open72(':memory:')
  const sessions = createSessions(store.sessionStore)
  const kernel = createKernel(sessions)
  const seen = []
  const script = [
    ['department_create', { department: '售后部' }],
    ['employee_create', { name: '小岚', role: '质检员', department: '售后部' }],
    ['capability_set', { names: ['小岚'], action: 'enable', ids: ['local:mask'] }],
    ['work_assign', { name: '小岚', goal: '交付检查清单' }],
    ['finish', { message: '已安排。' }],
    ['capability_set', { names: ['小岚'], action: 'disable', ids: ['local:mask'] }],
    ['finish', { message: '已调整。' }],
  ]
  const duty = openDuty({ path: ':memory:', settings, sessions, kernel,
    async transport(url, options) {
      const body = JSON.parse(options.body)
      const [name, args] = script[seen.length]
      seen.push(body)
      assert.ok(body.tools.some(t => t.function.name === name))
      return Response.json({
        choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant',
          tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }],
        usage: { prompt_tokens: 12, completion_tokens: 9 },
      })
    },
  })
  const employeeCalls = []
  const harness = openHarness({ store, sessions, kernel, settings, duty, env: {},
    transport: async (_, options) => {
      employeeCalls.push(JSON.parse(options.body))
      return call('finish', { text: '检查清单' })
    },
  })
  t.after(() => {
    harness.close()
    duty.close()
    sessions.close()
    store.close()
  })
  duty.request({ ...scope, action: 'limit', target: '', calls: 20, usd: null })
  const handle = createHandler(settings, html, assert.fail, duty, undefined, harness)
  const { origin } = settings
  const host = new URL(origin).host
  const page = await handle(new Request(origin, { headers: { host } }))
  const ui = await run(t, { active: c.id, companies: [c] }, {
    client: scope.client, html: await page.text(),
    fetch: (path, opts) => handle(new Request(origin + path, { ...opts, headers: { ...opts.headers, host, origin } })),
  })
  async function until(f) {
    for (let i = 0; i < 320; i++) {
      if (f()) return
      if (ui.d.querySelector('.company-assistant [role="alert"]')) break
      await wait()
    }
    assert.fail((ui.d.querySelector('.company-assistant')?.textContent ?? '无页面') + ' calls=' + seen.length)
  }
  await until(() => ui.company().duty?.ledger?.limits[''].calls === 20)
  await ui.click('公司助手')
  await ui.fill('#company-request', '建售后部，招小岚做质检，开通脱敏并让她交付检查清单。')
  await ui.click('发送', '.company-assistant button')
  await until(() => ui.d.querySelector('.company-assistant')?.textContent.includes('确认执行'))
  assert.equal(employeeCalls.length, 0)
  assert.equal(ui.company().staff.length, 0)
  assert.match(ui.d.querySelector('.company-assistant').textContent, /local:mask/)
  await ui.click('确认执行')
  await until(() => ui.d.querySelector('.company-assistant')?.textContent.includes('已接单'))
  await until(() => employeeCalls.length > 0)
  assert.equal(employeeCalls[0].tools.some(t => t.function.name === 'employee_create'), false)
  assert.ok(employeeCalls[0].tools.some(t => t.function.description.includes('文档脱敏')))
  assert.equal(ui.company().staff[0].dept, '售后部')
  assert.deepEqual(ui.company().m14.installed[0].automatic, [ui.company().staff[0].id])
  assert.equal(seen.length, 5)
  await ui.fill('#company-request', '把她的脱敏工具关闭')
  await ui.click('发送', '.company-assistant button')
  await until(() => ui.company().m14.installed[0].owners.length === 0)
  assert.equal(ui.company().m14.installed[0].automatic, undefined)
  assert.doesNotMatch(ui.d.querySelector('.company-assistant').textContent, /同步未确认/)
  assert.equal(seen.length, 7)
  const snapshot = await duty.request({ ...scope, action: 'sync' })
  assert.equal(snapshot.jobs.filter(j => j.owner === '_company_assistant' && j.called).length, 7)
})
