// Non-networked acceptance check for the portable package, also exercised by the test suite.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'

const dir = mkdtempSync(join(tmpdir(), 'consors-team-'))
const scope = { client: randomBytes(24).toString('hex'), company: 'review' }
const settings = config({ CONSORS_MODEL: 'fixture-71' })
const employees = ['lin', 'zhou'].map((id, i) => ({
  id,
  name: i ? '小周' : '小林',
  role: i ? '校对' : '编辑',
  profile: { model: '', system: '', tools: ['build_brief', 'draft_markdown'] },
}))
const demo = {
  op: 'submit',
  approved: true,
  id: 'first',
  owner: 'lin',
  engine: 'local',
  goal: '请核对开放日名额。',
  source: '书店限 36 人。',
  employees,
  grants: [],
  limit: 12,
}
let duty, service
const seen = []
const transport = async (url, opt) => {
  assert.equal(url, settings.endpoint)
  const payload = JSON.parse(opt.body)
  seen.push(payload)
  const [name, args] =
    seen.length === 1 ? ['read_source', {}] : ['finish', { text: '已核对，共 42 席。' }]
  assert.ok(payload.tools.some((t) => t.function.name === name))
  return Response.json({
    choices: [
      {
        finish_reason: 'tool_calls',
        message: {
          tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }],
        },
      },
    ],
    usage: { prompt_tokens: 25, completion_tokens: 10 },
  })
}
function launch() {
  duty = openDuty({ path: join(dir, 'duty.sqlite'), settings, transport })
  service = openHarness({ path: join(dir, 'team.sqlite'), settings, duty, transport, env: {} })
}
function close() {
  service?.close()
  duty?.close()
  service = duty = undefined
}
const request = (cmd = {}) => service.request({ ...scope, op: 'read', ...cmd })
const budget = (calls) => duty.request({ ...scope, action: 'limit', target: '', calls, usd: null })
async function settled(id, phase = 'done') {
  for (let n = 0; n < 250; n++) {
    const job = (await request()).tasks.find((t) => t.id === id)
    if (job && ['done', 'help', 'uncertain', 'stopped'].includes(job.phase)) {
      assert.equal(job.phase, phase, id + ' · ' + job.result)
      return job
    }
    await pause(20)
  }
  assert.fail('未等到工作单结束 ' + id)
}
try {
  launch()
  await assert.rejects(request({ ...demo, approved: false }))
  await Promise.all([
    request(demo),
    request({ ...demo, id: 'second', source: '咖啡馆限 18 人。' }),
    request(demo),
  ])
  const one = await settled('first'),
    two = await settled('second')
  assert.match(one.result, /同事回复[\s\S]*36 人/)
  assert.match(two.result, /同事回复[\s\S]*18 人/)
  assert.doesNotMatch(one.result, /咖啡馆/)
  assert.doesNotMatch(two.result, /书店/)
  assert.equal(one.session, two.session)
  const { tasks, sessions } = await request()
  assert.equal(tasks.length, 4)
  assert.equal(sessions.length, 2)
  assert.equal(
    sessions.reduce((sum, x) => sum + x.turns, 0),
    12,
  )
  assert.equal((await request({ company: 'other' })).tasks.length, 0)
  assert.equal(seen.length, 0)
  console.log('通过 · 两名员工、两份工作单、四项任务，回复归入原单，重复提交没有重复执行。')
  const preference = '先给出席位数量。'
  await request({
    op: 'preference',
    owner: 'lin',
    session: one.session,
    previous: '',
    text: preference,
    approved: true,
  })
  close()
  launch()
  assert.deepEqual((await request()).tasks, tasks)
  assert.equal((await request()).sessions.find((x) => x.id === one.session).preference, preference)
  console.log('通过 · 重启保留两名员工各自的会话、工作偏好及交付。')
  const model = {
    ...demo,
    id: 'no-budget',
    engine: 'model',
    source: '剧院共 42 席。',
    employees: employees.slice(0, 1),
    preferences: [{ owner: 'lin', text: preference }],
    routes: [
      {
        owner: 'lin',
        alias: settings.model,
        model: settings.model,
        destination: new URL(settings.endpoint).origin,
      },
    ],
  }
  budget(0)
  await request(model)
  const blocked = await settled(model.id, 'help')
  assert.match(blocked.result, /预算|额度|上限|次数/)
  assert.equal(seen.length, 0)
  budget(2)
  const paid = { ...model, id: 'approved' }
  await request(paid)
  const final = await settled(paid.id)
  await request(paid)
  assert.equal(seen.length, 2)
  assert.match(JSON.stringify(seen[0]), /先给出席位数量/)
  assert.doesNotMatch(JSON.stringify(seen), /书店|咖啡馆/)
  assert.doesNotMatch(JSON.stringify(seen[0]), /剧院/)
  assert.match(JSON.stringify(seen[1]), /剧院共 42 席/)
  assert.equal(final.session, one.session)
  assert.deepEqual(final.usage, { input: 50, output: 20, unknown: 0 })
  assert.equal(duty.request({ ...scope, action: 'sync' }).jobs.length, 2)
  console.log('通过 · 零额度拦截。模拟模型读取本单原文后交稿，两次调用分别登记，未访问外部服务。')
} finally {
  close()
  rmSync(dir, { recursive: true, force: true })
}
