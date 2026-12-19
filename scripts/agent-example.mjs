// Produce a portable, local-only walkthrough without touching a saved company.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { load } from '../tests/load.mjs'
const { makeCompany, backup, restore, uid, transition } = await load('shared/domain/office/model.ts')
const { WorkQueue } = await load('frontend/modules/employees/application/tasks.ts')
const { sampleText } = await load('shared/domain/platform/work.ts')
const { auditPrompt } = await load('shared/domain/knowledge/audit.ts')
const initial = makeCompany('青柠编辑部 · AI 示例', true)
const editor = initial.staff[2],
  lead = initial.staff[1]
editor.agent = {
  model: null,
  system: '请先核对原文行号，区分确定分工和待确认事项。',
  tools: ['cite_lines', 'build_brief'],
}
lead.agent = {
  model: null,
  system: '请列出各项工作，待 CEO 确认人选。',
  tools: ['plan_team', 'build_brief'],
}
let data = { active: initial.id, companies: [initial] }
const company = () => data.companies[0]
const queue = new WorkQueue()
const store = {
  read: () => data,
  save: (s) => {
    data = s
  },
  notify() {},
}
async function order(owner, prompt) {
  const id = queue.start(store, {
    owner: owner.id,
    source: { id: uid(), name: '选题会记录.md', text: sampleText },
    engine: 'extract',
    auto: true,
    authorized: true,
    prompt,
  })
  const task = () => company().tasks.find((t) => t.id === id)
  for (let i = 0; i < 150 && task().state === 'doing'; i++) await delay(5)
  assert.equal(task().state, 'review', task().work.message)
  return task()
}
const audit = await order(editor, auditPrompt)
assert.deepEqual(audit.work.citations.map((c) => c.line).sort(), [4, 5])
transition(company(), audit, 'accept', Date.now())
const plan = await order(lead, '请拆分任务，建议团队分工，整理要点、行动、风险和标题。')
assert.equal(plan.work.auto.decision.parts.length, 4)
const save = backup(company())
const copy = restore(save, [])
assert.equal(copy.tasks[0].state, 'review')
assert.equal(copy.tasks[1].state, 'done')
await writeFile('docs/examples/M8-AI员工示例.json', save + '\n')
await writeFile('docs/examples/M8-核查回执.md', audit.work.body)
await writeFile('docs/examples/M8-分工建议.md', plan.work.body)
