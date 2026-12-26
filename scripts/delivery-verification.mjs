// Exercise production paths only in an isolated, fictional company. No user
// storage, live provider, network, or filesystem export is needed.
import { strict as assert } from 'node:assert'
import { unzipSync } from 'fflate/browser'
import { backup, makeCompany, restore } from '../shared/domain/office/model'
import {
  activeProject,
  savePlan,
  record,
  editProject,
  latest,
  approved,
} from '../shared/domain/projects/deliveryProject'
import { exampleSchedulePlan, scheduleSteps } from '../frontend/modules/projects/application/scheduling'
import { runExecution } from '../frontend/modules/projects/application/execution'
import { approveStep, returnStep, nextApproval } from '../frontend/modules/projects/application/approval'
import { packProject, verifyPackage } from '../frontend/modules/projects/application/packaging'
import { replayProject, playbackReport } from '../frontend/modules/quality/application/playback'

export async function verifyDelivery(log = () => {}) {
  let c = makeCompany('读书会验收', true)
  const project = () => activeProject(c)
  const plan = exampleSchedulePlan(c)
  const { minutes, effort, peak } = scheduleSteps(plan.steps)
  assert.deepEqual([minutes, effort, peak], [30, 55, 3])
  const cyclic = structuredClone(plan)
  cyclic.steps[0].deps = ['summary']
  assert.throws(() => savePlan(c, cyclic))
  assert.equal(project(), undefined)
  savePlan(c, plan)
  log('排期 30 分钟，共 55 人分钟。循环依赖未写入公司。')
  await assert.rejects(runExecution(c, { approved: false }))
  const first = await runExecution(c, { approved: true })
  assert.deepEqual([first.completed, first.peak, first.calls, first.status], [4, 3, 0, 'done'])
  const original = latest(project(), 'summary').body
  for (const line of [1, 2, 3, 4]) assert.ok(original.includes('〔第 ' + line + ' 行〕'))
  assert.match(original, /36 个预约名额/)
  log('三人并行整理事实、行动和风险，简报保留第 1 至 4 行的出处。')
  const decide = (fn) => editProject(c, project(), fn)
  await assert.rejects(packProject(project()))
  assert.throws(() => decide((p) => approveStep(p, 'summary', 1, true)))
  for (const id of ['actions', 'risks']) decide((p) => approveStep(p, id, 1, true))
  decide((p) => returnStep(p, 'facts', 1, '仅保留第 1 行', true))
  assert.equal(project().states.summary.phase, 'stale')
  assert.equal(project().states.risks.phase, 'approved')
  assert.equal(project().states.actions.phase, 'approved')
  c = restore(backup(c), [c])
  const second = await runExecution(c, { approved: true })
  assert.equal(second.completed, 2)
  const p = project()
  assert.deepEqual(
    p.steps.map((s) => latest(p, s.id).number),
    [2, 1, 1, 2],
  )
  assert.doesNotMatch(latest(p, 'summary').body, /每位读者可带一本旧书/)
  assert.match(latest(p, 'summary').body, /36 个预约名额/)
  assert.throws(() => decide((item) => approveStep(item, 'facts', 1, true)))
  for (let i = 0; i < 2; i++) {
    const item = nextApproval(project())
    assert.ok(item)
    decide((p) => approveStep(p, item.id, 2, true))
  }
  assert.ok(approved(project()))
  log('退回事实稿并恢复存档，只重做事实稿和汇总简报。旧版本审批被拒绝。')
  const pack = await packProject(project())
  assert.equal(pack.manifest.source, false)
  const checked = await verifyPackage(pack.bytes, project())
  assert.equal(checked.sha256, pack.sha256)
  const entries = unzipSync(pack.bytes)
  assert.equal(Object.keys(entries).length, 10)
  assert.ok(!entries['source.txt'])
  for (const item of pack.manifest.tasks) {
    const version = latest(project(), item.id)
    assert.equal(new TextDecoder().decode(entries[item.markdown]), version.body)
    const word = unzipSync(entries[item.word])
    const xml = new TextDecoder().decode(word['word/document.xml'])
    assert.ok(xml.includes('〔第 '))
  }
  const broken = pack.bytes.slice()
  broken[Math.floor(broken.length / 2)] ^= 1
  await assert.rejects(verifyPackage(broken, project()))
  decide((p) => record(p, { type: 'export', note: '验收包 · ' + pack.sha256, at: Date.now() }))
  log('交付包中 4 份 Markdown、4 份 Word、清单与摘要均已读回。损坏包未通过核验。')
  const { summary } = replayProject(project())
  assert.deepEqual(
    [
      summary.attempts,
      summary.peakParallel,
      summary.approved,
      summary.returns,
      summary.invalidations,
      summary.exports,
    ],
    [6, 3, 4, 1, 1, 1],
  )
  const report = playbackReport(project())
  for (const secret of [
    project().id,
    plan.title,
    '36 个预约名额',
    '仅保留第 1 行',
    pack.sha256,
    ...c.staff.map((s) => s.name),
  ])
    assert.ok(!report.includes(secret))
  assert.equal(JSON.parse(report).summary.returns, 1)
  const archived = activeProject(restore(backup(c), []))
  assert.deepEqual(archived, project())
  log('回放 6 次执行、1 次退回和 1 次打包。脱敏报告不含原文、姓名或项目编号。')
  return { summary, files: Object.keys(entries).length }
}
