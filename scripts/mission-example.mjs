// Replay two local assignments without a browser, service, credentials or access to player saves.
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { load } from '../tests/load.mjs'
const { makeCompany, backup, restore, transition, uid } = await load('shared/domain/office/model.ts')
const { career, learn } = await load('shared/domain/office/people.ts')
const { sampleText } = await load('shared/domain/platform/work.ts')
const { infer, missionExample, recommend } = await load('shared/domain/employees/plan.ts')
const { WorkQueue } = await load('frontend/modules/employees/application/tasks.ts')
const initial = makeCompany('松果编辑部 · 成长示例', true)
let data = { active: initial.id, companies: [initial] }
const company = () => data.companies[0]
const store = {
  read: () => data,
  save: (s) => {
    data = s
  },
  notify() {},
}
const queue = new WorkQueue()
async function run(prompt) {
  const plan = recommend(company(), infer(prompt))
  const id = queue.start(store, {
    plan,
    owner: plan.lead.id,
    engine: 'extract',
    prompt,
    authorized: true,
    source: { id: uid(), name: '选题会记录.md', text: sampleText },
  })
  const task = () => company().tasks.find((t) => t.id === id)
  for (let i = 0; i < 100 && task().state === 'doing'; i++) await delay(5)
  assert.equal(task().state, 'review', task().work.message)
  return task()
}
const first = await run(missionExample)
transition(company(), first, 'accept', Date.now())
const editor = company().staff[2]
learn(company(), editor.id, first.id, 'concise')
const second = await run('复盘选题会，整理要点、风险、行动分工和备选标题。')
assert.equal(first.work.parts.find((p) => p.kind === 'facts').count, 5)
assert.equal(second.work.parts.find((p) => p.kind === 'facts').count, 2)
const save = backup(company())
const copy = restore(save, [])
assert.equal(career(copy, editor.id).total, 1)
assert.equal(copy.tasks[0].state, 'review')
await mkdir('docs/examples', { recursive: true })
await writeFile('docs/examples/M7-成长示例.json', save + '\n')
await writeFile('docs/examples/M7-团队简报.md', first.work.body)
await writeFile('docs/examples/M7-经验应用.md', second.work.body)
