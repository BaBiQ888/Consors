import { uid, type Company } from '../../../../../shared/domain/office/model'
import { profileOf, validateAccess } from '../../../../../shared/domain/employees/agent'
import { available } from '../../../../../shared/domain/employees/plan'
import { remaining } from '../../../platform/application/duty'
import { previewReview, reviewCandidates, runReview, verifiedDelivery } from '../../../quality/application/review'
import { compareEvaluation, exportEvaluation, gradeEvaluation, suggestEvaluationTask, validateEvaluation, type EvaluationTask, type EvaluationStrategy } from '../../../quality/application/evaluation'
import { trace } from '../../../quality/application/trace'
import { byName } from '../companyTools'
import { gateway } from '../pi'
import { material } from './resourceSupport'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { download, flag, json, list, object, saveText, text } from './projectSupport'

function permissions(c: Company, name: string, review = false) {
  const person = byName(c, name)
  const route = gateway(person, 'draft_markdown')
  const profile = profileOf(person)
  const eligible = review
    ? reviewCandidates(c).some(s => s.id === person.id)
    : !!route && available(c).some(s => s.id === person.id) && !c.m17?.suspended.includes(person.id)
  if (!route || !eligible) throw Error('员工不可用或缺少评测权限。')
  validateAccess(profile, 'private', 'model')
  return {
    id: person.id,
    alias: route.model,
    label: person.name + ' · ' + route.model + ' → ' + route.destination,
    signature: JSON.stringify([c.id, person, profile, route.model, route.destination,
      route.routes.find(r => r.alias === route.model), c.duty?.ledger?.limits['']]),
  }
}
const sources = '原文 reference 或 referenceFile、稿件 body 或 file。两种文件字段均支持本公司办公稿编号或 attachment 附件。'
async function readPair(ctx: BusinessContext, a: Record<string, string>) {
  const reference = await material(ctx, { body: a.reference, file: a.referenceFile })
  const text = await material(ctx, a)
  return { reference, text, goal: a.goal }
}

const quality: BusinessModule = {
  id: 52, name: '质量评估', scope: '简报质量核查和修复用 review，需目标 goal、原文 reference 和待核稿 body，保留原始行和引文。修复后复核填 repair=yes，不用新建文档', actions: {
    review: action('核对本轮提供的原文和稿件。' + sources + 'required 每行一个必核项，repair=yes 按原句尝试一次修复。可指定作者 author 和独立复审员 reviewer，download=yes 本人核准且通过后下载。',
      'goal reference? referenceFile? body? file? required? author? repair? reviewer? download?', async (ctx, a) => {
        const { c, ports } = ctx
        const input = { ...await readPair(ctx, a),
          authorId: a.author ? byName(c, a.author).id : undefined,
          required: a.required?.split('\n').map(s => s.trim()).filter(Boolean) }
        const repair = flag(a.repair)
        const file = flag(a.download)
        const result = previewReview(input, repair)
        const repaired = result.text !== input.text
        const observation = a.file || a.referenceFile
          ? { repaired, pass: result.after.pass, score: result.after.score, issues: result.after.problems.length }
          : { ...result.after, repaired, text: result.text }
        if (!result.after.pass || (!a.reviewer && !file)) return { observation }
        const reviewer = a.reviewer ? permissions(c, a.reviewer, true) : undefined
        if (reviewer && (!input.authorId || reviewer.id === input.authorId || !remaining(c)))
          throw Error('复审时请核对原作者、独立评审员和预算。')
        // Downloading produces an "accepted" brief that requires the owner's own
        // acceptance. A review alone makes at most one reviewer call; a local
        // check calls no model.
        return {
          observation: { ...observation, staged: true },
          preview: ['质量评估 · ' + a.goal, reviewer ? '复审最多调用一次 · ' + reviewer.label : '本机核查',
            input.reference, result.text, ...(file ? ['本人确认此稿，通过后下载。'] : [])],
          effect: file ? 'approval' : reviewer ? 'spend' : 'local',
          spend: reviewer ? { route: reviewer.alias, turns: 1 } : undefined,
          execute: async signal => {
            const current = () => ports.current() && (!reviewer ||
              permissions(ports.read(), a.reviewer, true).signature === reviewer.signature)
            const run = uid()
            const value = await runReview(input, { approved: true, repair, signal, current, run,
              reviewer: reviewer ? { id: reviewer.id, model: ports.decide } : undefined,
              step: (step, ok) => trace(c.id, { run, module: 52, step, status: ok ? 'done' : 'failed', start: Date.now() }) })
            signal.throwIfAborted()
            if (!current() || value.text !== result.text) throw Error('评审授权或稿件已变化。')
            const summary = (value.ready ? '通过' : '未通过') + ' · ' + value.after.score + ' 分 ' + (value.opinion?.reason ?? '')
            if (!file || !value.ready) return summary
            const out = verifiedDelivery(input, value, true)
            return summary + ' · ' + download(out.name, out.text)
          },
        }
      }),
  },
}
function parseTasks(input: string) {
  const tasks: EvaluationTask[] = list(json(input)).map(t => {
    object(t, 'name goal reference expected')
    const goal = text(t.goal)
    const reference = text(t.reference)
    return { name: text(t.name), goal, reference,
      expected: t.expected === undefined ? suggestEvaluationTask(reference, goal) : list(t.expected).map(text) }
  })
  const issue = validateEvaluation(tasks)
  if (issue) throw Error(issue)
  return tasks
}
const evaluation: BusinessModule = {
  id: 57, name: 'Agent 评测', scope: '按原句评分 grade，需目标 goal、原文 reference、待评稿 body，必保留原句填 expected。compare 比较检索或摘录策略，需 left、right 和 tasks，先查目录核对格式', actions: {
    grade: action('按原文逐句评分。' + sources + 'expected 可填每行一条预期，download=yes 导出脱敏报告。', 'goal reference? referenceFile? body? file? expected? download?', async (ctx, a) => {
      const grade = gradeEvaluation({ ...await readPair(ctx, a), expected: a.expected?.split('\n') })
      const report = exportEvaluation(grade)
      return flag(a.download) ? saveText('consors-evaluation.json', JSON.stringify(report, null, 2),
        ['脱敏评测报告 · ' + grade.score + ' 分'], report) : { observation: a.file || a.referenceFile ? report : grade }
    }),
    compare: action('比较两种策略或模型员工。left/right 分别填 lead 首两句、match 目标检索或员工姓名。tasks 为 JSON 数组 [{name,goal,reference,expected?:原句数组}]。download=yes 导出脱敏报告。',
      'left right tasks download?', async ({ c, ports, signal }, a) => {
        const file = flag(a.download)
        const tasks = parseTasks(a.tasks)
        const models = new Map<string, ReturnType<typeof permissions>>()
        function strategy(name: string): EvaluationStrategy {
          if (name === 'match' || name === 'lead') return { kind: name }
          const route = permissions(c, name)
          models.set(name, route)
          return { kind: 'model', owner: route.id }
        }
        if (a.left === a.right) throw Error('请指定两种不同策略。')
        const strategies: [EvaluationStrategy, EvaluationStrategy] = [strategy(a.left), strategy(a.right)]
        const calls = tasks.length * models.size
        if (!calls) {
          const result = await compareEvaluation(tasks, { approved: true, strategies, signal })
          signal.throwIfAborted()
          const report = exportEvaluation(result)
          return file ? saveText('consors-evaluation.json', JSON.stringify(report, null, 2), ['本机双策略脱敏报告'], report)
            : { observation: report }
        }
        if (remaining(c) < calls) throw Error('预算不足以完成评测。')
        const allowed = () => ports.current() && [...models.entries()].every(([name, route]) =>
          permissions(ports.read(), name).signature === route.signature)
        // One spend bound holds one route. Two model employees on different
        // routes cannot be expressed, so that case asks.
        const aliases = new Set([...models.values()].map(r => r.alias))
        const [alias] = aliases
        return {
          observation: { staged: true, calls },
          preview: ['评测 · ' + a.left + ' / ' + a.right + ' · 最多调用 ' + calls + ' 次',
            ...[...models.values()].map(r => r.label), ...tasks.map(t => t.goal + '\n' + t.reference),
            ...(file ? ['下载脱敏评测报告'] : [])],
          effect: aliases.size === 1 ? 'spend' : undefined,
          spend: aliases.size === 1 ? { route: alias, turns: calls } : undefined,
          execute: async active => {
            const start = Date.now()
            const result = await compareEvaluation(tasks, { approved: true, strategies, allowed, signal: active, model: ports.decide,
              maxCalls: calls, budget: () => remaining(ports.read()) })
            trace(c.id, { module: 57, run: result.run, step: '策略评测', status: result.status, start, end: Date.now() })
            active.throwIfAborted()
            if (!allowed()) throw Error('请核对最新授权和调用回执。')
            const report = exportEvaluation(result, ports.read().duty?.ledger?.jobs)
            const summary = JSON.stringify(report)
            if (!file || result.status !== 'done') return summary
            return download('consors-evaluation.json', JSON.stringify(report, null, 2)) + ' · ' + summary
          },
        }
      }),
  },
}
export const projectQuality = [quality, evaluation]
