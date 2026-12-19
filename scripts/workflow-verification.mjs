// Exercise production algorithms together with new in-memory company data.
// Only public, fictional records are used. No model or browser session is configured here.
import assert from 'node:assert/strict'
import { makeCompany } from '../shared/domain/office/model.ts'
import { runDecision, sample } from '../frontend/modules/employees/application/decisions.ts'
import { demo49 } from '../frontend/modules/tools/application/dynamicBrowser.ts'
import { sampleNote, sampleGoal, summarize } from '../shared/domain/platform/persistentWorkspace-store.ts'
import { runTeam51, delivery51, close51 } from '../frontend/modules/collaboration/application/negotiation.ts'
import { runReview, verifiedDelivery, reviewSample } from '../frontend/modules/quality/application/review.ts'

export async function verifyWorkflow({ csv, persist, log = () => {} } = {}) {
  const company = makeCompany('山雀活动社', true)
  const file = demo49()
  if (csv !== undefined) assert.equal(csv, file.text)
  assert.match(file.text, /主展厅,24/)
  assert.match(file.text, /创意工坊,8/)
  log(
    'M49 · ' +
      (csv === undefined ? '内置演练数据' : 'Playwright 采集结果') +
      '含两场活动，余位分别为 24 和 8',
  )
  const summary = summarize(csv ?? file.text)
  const saved = persist ? await persist({ name: 'seats.csv', text: csv ?? file.text }) : summary
  assert.equal(saved, summary)
  assert.match(saved, /余位合计 32。/)
  log('M50 · ' + (persist ? '独立数据库保存并重新读取报告，' : '') + '合计 32 席')
  const draft = { name: 'report.md', text: saved + '\n' + sampleNote, goal: sampleGoal }
  const decision = await runDecision(draft, { approved: true })
  assert.equal(decision.status, 'done')
  assert.match(decision.text, /32/)
  assert.match(decision.text, /小林/)
  assert.match(decision.text, /延期风险/)
  const adjustment = await runDecision(sample, { approved: true })
  assert.equal(adjustment.status, 'done')
  assert.ok(adjustment.steps.some((s) => s.changed))
  assert.ok(adjustment.steps.some((s) => s.tool === 'sum'))
  log('M48 · 本地决策核对数字和行动，另一份分场材料触发计划调整并重新求和')
  const team = runTeam51(company, { ...draft, text: decision.text, reference: draft.text }, true)
  try {
    assert.equal(team.status, 'done')
    for (const action of [
      'offer',
      'decline',
      'counter',
      'redirect',
      'help',
      'verify',
      'submit',
      'finish',
    ])
      assert.ok(
        team.messages.some((m) => m.action === action),
        action,
      )
    const proposed = delivery51(company, team)
    assert.equal(proposed.reference, draft.text)
    log('M51 · ' + team.messages.length + ' 条团队消息，已验证拒绝、协商、改派、求助和复核')
    const input = { ...proposed, goal: team.goal }
    const result = await runReview(input, { approved: true, repair: true })
    assert.equal(result.ready, true)
    assert.equal(result.after.score, 100)
    assert.throws(() => verifiedDelivery(input, result, false))
    assert.throws(() => verifiedDelivery({ ...input, reference: '已替换' }, result, true))
    const delivery = verifiedDelivery(input, result, true)
    assert.match(delivery.text, /余位合计 32/)
    assert.match(delivery.text, /小林/)
    assert.match(delivery.text, /延期风险/)
    const flawed = await runReview(reviewSample, { approved: true, repair: true })
    assert.ok(flawed.before.score < flawed.after.score)
    assert.equal(flawed.revisions, 1)
    assert.ok(flawed.ready)
    log(
      'M52 · 简报通过逐行验收。另一份有误的稿件返工一次，评分从 ' +
        flawed.before.score +
        ' 提高到 ' +
        flawed.after.score +
        '。缺少确认或替换依据时禁止交付',
    )
    return { name: delivery.name, text: delivery.text, score: result.after.score }
  } finally {
    close51(team)
  }
}
