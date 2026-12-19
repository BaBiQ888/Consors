// Run the first order with an observable, internal example, without a model,
// user workspace, or network. Leave the sample at review for the CEO.
import { strict as assert } from 'node:assert'
import { writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { randomBytes } from 'node:crypto'
import { load } from '../tests/load.mjs'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { config } from '../backend/dist/http/gateway.js'
const { firstSave, backup, restore, uid } = await load('shared/domain/office/model.ts')
const { roles, cases } = await load('shared/domain/collaboration/project.ts')
const { prepare, TeamQueue } = await load('frontend/modules/collaboration/application/team.ts')
const { WorkQueue } = await load('frontend/modules/employees/application/tasks.ts')
const { reconcile } = await load('frontend/modules/platform/application/duty.ts')
const db = openDuty({ path: ':memory:', settings: config({}, true) })
const client = randomBytes(24).toString('hex')
let state = firstSave()
const team = () => state.companies[0]
team().name = '夜班编辑部 · 验收示例'
const request = (data) => db.request({ client, company: team().id, ...data })
const store = {
  read: () => state,
  save: (s) => {
    state = s
  },
  notify: () => {},
  submit(s, ticket) {
    state = s
    const { id, target, kind } = ticket
    team().duty = { pending: [{ id, target, kind, sent: Date.now() }], ack: [] }
    request({ action: 'submit', ticket })
  },
}
async function receive() {
  const pending = team().duty.pending.map((x) => x.id)
  for (let i = 0; i < 200; i++) {
    await delay(10)
    const snapshot = request({ action: 'sync', pending })
    reconcile(team(), snapshot, [])
    if (!team().duty.pending.length) {
      const first = backup(team())
      reconcile(team(), snapshot, [])
      assert.equal(backup(team()), first)
      request({ action: 'sync', ack: pending })
      return
    }
  }
  throw Error('等待回执超时')
}
try {
  const input = '编辑在周五前交初稿。\n设计师收到标题后再排封面。\n客户引语仍待确认，暂不公开。'
  new WorkQueue().start(store, {
    owner: team().staff[0].id,
    engine: 'extract',
    authorized: true,
    prompt: '梳理谁负责交初稿，以及哪些信息还没确认。',
    source: { id: uid(), name: '内部测试记录.txt', text: input },
  })
  await receive()
  const output = team().tasks[0].work.body
  assert.match(output, /编辑在周五前交初稿。 〔第 1 行〕/)
  assert.match(output, /客户引语仍待确认，暂不公开。 〔第 3 行〕/)
  const material = [
    '在这次内部实测案例中，我们把三行测试笔记交给 Consors 的秘书，收到的简报把交稿安排指回了第 1 行，还把不能公开的引语单列出来，标了第 3 行（见工作室私聊交付记录）。',
    '开完会，你可能只记得“周五交稿”，却想不起谁来写、哪句话还不能发。',
    '在办公室点一位员工，打开私聊交付，粘贴会议记录，写下你要核对的问题。',
    '授权后，员工会把相关原句整理成一份 Markdown，分开列出行动项和待确认的内容。',
    '看到拿不准的表述，沿着行号回到原文，先核对再动笔。',
    '如果是团队稿件，你可以直接批注一句话，把它退给编辑，再对照两版看他改了哪里。',
    '选中满意的一版验收，正文和配套封面只在工作室归档。',
  ].join('\n')
  const goal =
    '明早九点之前，为我们的 Agent 平台准备一篇公众号首发文章。要有真实案例，配一张封面。先给我审核，不要发布。'
  const open = await prepare(
    team(),
    {
      ids: Object.fromEntries(roles.map((role, i) => [role, team().staff[i].id])),
      title: '周五交稿，谁来写？',
      goal,
      due: '明早 9 点',
      limit: 1,
      authorized: true,
      source: { id: uid(), name: '工作室实测手记.md', text: material },
    },
    new AbortController().signal,
  )
  const project = open(team())
  await new TeamQueue().launch(store, project.id, {
    route: 'story',
    evidence: cases(project)[0],
    reason: '用本次私聊实测解释原文行号如何帮助核对。',
  })
  await receive()
  const data = backup(team())
  const p = restore(data, []).projects[0]
  assert.equal(p.stage, 'review')
  assert.equal(p.review.versions.length, 1)
  assert.equal(p.tasks.designer.output, '周五交稿，谁来写？ · 一个用户的故事')
  await writeFile('docs/examples/M5-验收示例.json', data + '\n')
  await writeFile('docs/examples/M5-首发稿.md', p.tasks.editor.output)
  console.log('两次本地交付，等待 CEO 验收。')
} finally {
  db.close()
}
