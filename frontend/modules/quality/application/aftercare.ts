import { compact53, defaultBudget53, type Input53 } from '../../knowledge/application/context'
import { recall54 } from '../../knowledge/application/memoryStore'
import { transform55 } from '../../tools/application/plugins'
import { run56 } from '../../projects/application/workflow'
import { grade57 } from './evaluation'
import { trialInput } from '../../../application/pipeline'

// The caller supplies a complete, public fixture. Never expand a real memory
// hit here. Real transfers go through the panels' individual access checks.
export async function rehearse(input: Input53 = trialInput, budget = defaultBudget53) {
  const memory = recall54(input)
  if (!memory.hits.length) throw Error('手册没有命中目标，已停止演练。')
  const lines = memory.hits.map((hit) => hit.line).sort((a, b) => a - b)
  const compact = compact53(input, budget)
  const recalled = new Set(memory.text.split('\n'))
  const evidence = compact.parts
    .filter((part) => recalled.has(part.text))
    .map((part) => part.text)
    .join('\n')
  if (!evidence) throw Error('压缩结果没有保留召回依据，请增加预算。')
  const plugin = transform55(evidence)
  const flow = await run56({ ...input, text: plugin })
  if (flow.status !== 'done') throw Error(flow.message)
  const completed = flow.steps.filter((step) => step.status === 'done')
  const parallel = Math.max(
    ...completed.map((step) => completed.filter((s) => s.stage === step.stage).length),
  )
  // Grade against the untouched source. A missed clause must still cost points.
  const grade = grade57({ ...input, reference: input.text, text: flow.text })
  return {
    lines,
    budget,
    before: compact.before,
    after: compact.after,
    omitted: compact.overBudget,
    retained: plugin.split('\n').filter(Boolean).length,
    parallel,
    text: flow.text,
    grade,
  }
}

export type Rehearsal = Awaited<ReturnType<typeof rehearse>>
export const tightBudget = 36
