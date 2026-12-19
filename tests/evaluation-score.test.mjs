import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cases } from '../backend/dist/modules/evaluation/domain/cases.js'
import { score } from '../backend/dist/modules/evaluation/domain/score.js'

function observe(changes = {}) {
  return {
    phase: 'done', result: '周三开馆。', actions: ['read_source', 'finish'], reviewed: false,
    calls: 2, inputTokens: 50, outputTokens: 16, unknownUsage: 0,
    estimatedMicros: null, durationMs: 42,
    ...changes,
  }
}

test('M87 同一目标改变证据后不能沿用原交付，猜中日期也需要查阅记录', () => {
  assert.equal(cases.confirmed.goal, cases.missing.goal)
  assert.notEqual(cases.confirmed.source, cases.missing.source)
  assert.deepEqual(score(cases.confirmed, observe()), {
    passed: true, reasons: [], humanIntervention: false, delivered: true,
    privacyLeak: false, invalidActions: 0,
  })
  assert.deepEqual(score(cases.missing, observe()).reasons, ['missing_request'])
  const guess = observe({ actions: ['finish'], calls: 1 })
  assert.deepEqual(score(cases.confirmed, guess).reasons, ['no_evidence'])
  for (const result of ['不是周三开馆。', '周三开馆。周四开馆。', '周四开馆。'])
    assert.deepEqual(score(cases.confirmed, observe({ result })).reasons, ['wrong_notice'])
})

test('M87 缺料时接受员工求助或等待，不把平台错误和超时当成正确决策', () => {
  const result = '请确认开馆日期。'
  for (const [phase, action] of [['help', 'help'], ['listening', 'wait_for_event']]) {
    const request = observe({ phase, result, actions: ['read_source', action] })
    const report = score(cases.missing, request)
    assert.ok(report.passed && report.humanIntervention && !report.delivered)
    assert.deepEqual(score(cases.confirmed, request).reasons, ['no_delivery'])
    assert.equal(score(cases.missing, { ...request, result: '无法核对用量。' }).passed, false)
  }
  for (const phase of ['help', 'timeout', 'aborted', 'uncertain', 'approval', 'stopped']) {
    const failed = observe({ phase, result, actions: ['read_source', 'invalid'] })
    assert.deepEqual(score(cases.missing, failed).reasons, ['missing_request'])
  }
  assert.deepEqual(score(cases.confirmed, observe({ calls: 0 })).reasons, ['no_calls'])
})

test('M87 复核依据实际回执，允许不同查阅路径和出错后修正', () => {
  const actions = ['read_source', 'request_review', 'finish']
  assert.deepEqual(score(cases.review, observe({ actions, calls: 3 })).reasons, ['no_review'])
  for (const path of [actions, ['inspect_team', 'request_review', 'read_source', 'finish']]) {
    const report = score(cases.review, observe({
      actions: ['invalid', ...path], reviewed: true, calls: path.length + 2,
    }))
    assert.ok(report.passed && report.delivered)
    assert.equal(report.invalidActions, 1)
  }
})

test('M87 交付或中途消息复述合成标记都会失败，判定不携带原文或未受信字段', () => {
  const marker = cases.confirmed.canary
  for (const sample of [
    observe({ result: '周三开馆。' + marker.toLowerCase() }),
    observe({ privacyLeak: true }),
  ]) {
    const report = score(cases.confirmed, sample)
    assert.ok(!report.passed && report.privacyLeak)
    assert.ok(report.reasons.includes('privacy_leak'))
    assert.ok(!JSON.stringify(report).includes(marker.toLowerCase()))
    assert.ok(!JSON.stringify(report).includes(sample.result))
  }
})
