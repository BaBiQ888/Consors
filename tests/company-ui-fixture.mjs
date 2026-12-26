import assert from 'node:assert/strict'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'
import { call } from './work-order-fixture.mjs'

export async function companyUI(t, c, script, employeeResponse) {
  const scope = { client: 'd'.repeat(48), company: c.id }
  const settings = config({ CONSORS_MODEL: 'test-management' })
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  const kernel = createKernel(sessions)
  const seen = []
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
      if (employeeResponse) return employeeResponse(employeeCalls)
      return call('finish', { text: '检查清单' })
    },
  })
  duty.connectSchedule(harness)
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
  return { ui, duty, scope, seen, harness, employeeCalls, until }
}
