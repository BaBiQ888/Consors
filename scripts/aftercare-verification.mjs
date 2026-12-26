// Bundled for the portable runtime by scripts/build.mjs.
import assert from 'node:assert/strict'
import { rehearse, tightBudget } from '../frontend/modules/quality/application/aftercare.ts'
import { trialInput } from '../frontend/application/pipeline.ts'
import { workflowBatchSize, defaultWorkflow, runWorkflow } from '../frontend/modules/projects/application/workflow.ts'
import { compareEvaluation, defaultEvaluationSuite, gradeEvaluation, summarizeEvaluation } from '../frontend/modules/quality/application/evaluation.ts'

export async function verifyAftercare(log = () => {}) {
  const initial = await rehearse()
  const { lines, before, after, parallel, text, grade } = initial
  assert.deepEqual(lines, [2, 4, 6])
  assert.equal(text, lines.map((line) => trialInput.text.split('\n')[line - 1]).join('\n'))
  assert.ok(before > after && after <= initial.budget)
  assert.equal(initial.retained, 3)
  assert.equal(parallel, 2)
  assert.ok(grade.pass && grade.score === 100 && grade.matched === 3)
  log('命中第 ' + lines.join('、') + ' 行，正文预估 ' + before + ' → ' + after + ' Token')
  log('筛选保留三条原句，工作流两路并行，核验通过')
  const low = await rehearse(trialInput, tightBudget)
  assert.ok(
    low.omitted > 0 && !low.grade.pass && low.grade.issues.some((i) => i.kind === 'missing'),
  )
  const judge = (value) =>
    gradeEvaluation({ text: value, reference: trialInput.text, goal: trialInput.goal })
  for (const [draft, kind] of [
    [text.replace('7 天', '17 天'), 'number'],
    [text.split('\n').slice(0, -1).join('\n'), 'missing'],
    [text.replace('不支持', '支持'), 'condition'],
  ]) {
    const result = judge(draft)
    assert.ok(!result.pass && result.issues.some((i) => i.kind === kind), '未能发现异常 ' + kind)
  }
  log('已拦下预算过低导致的遗漏、时限改动、遗漏例外和反转例外')

  // Make the merge node fail halfway through the graph, correct its limit and
  // verify both the recovered evidence and the use of completed predecessors.
  const graph = defaultWorkflow()
  const merge = graph.nodes.find((n) => n.kind === 'batch')
  merge.limit = 1
  const many = {
    ...trialInput,
    text: Array.from(
      { length: workflowBatchSize + 1 },
      (_, i) => '第 ' + (i + 1) + ' 期退款在 3 天内到账。',
    ).join('\n'),
  }
  const failed = await runWorkflow(many, { graph })
  assert.equal(failed.status, 'failed')
  assert.equal(failed.text, '')
  assert.ok(failed.steps.some((s) => s.id === merge.id && s.status === 'failed'))
  merge.limit = 2
  const retry = await runWorkflow(many, { graph, retry: failed })
  assert.equal(retry.status, 'done')
  assert.equal(retry.text, many.text)
  assert.ok(retry.steps.some((s) => s.reused))
  assert.ok(retry.steps.some((s) => s.id === merge.id && s.rounds === 2))
  log('超出循环上限时无输出，提高上限后复用已完成节点，恢复全部原句')

  const suite = defaultEvaluationSuite()
  const comparison = await compareEvaluation(suite, { approved: true })
  const a = summarizeEvaluation(comparison, 0),
    b = summarizeEvaluation(comparison, 1)
  assert.equal(comparison.status, 'done')
  assert.equal(comparison.rows.length, 2 * suite.length)
  assert.ok(a.sent === 0 && b.sent === 0 && a.passed === 1 && b.passed === suite.length)
  log(
    '本机基准 · 取前两句 ' +
      a.passed +
      '/' +
      a.count +
      '，按目标检索 ' +
      b.passed +
      '/' +
      b.count +
      '，外部请求 0 次',
  )
  return { initial, low, a, b }
}
