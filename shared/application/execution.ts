export {
  checkModel,
  report as m30Report,
  cases as m30Cases,
  steps as m30Steps,
} from '../domain/quality/modelCheck'
export { prepareTeam, runTeam } from '../domain/platform/backgroundTeams'
export { allowsTextTool, staffTextCatalog, transformText } from '../domain/tools/skills'
import { runDelegation } from './runDelegation'
export { assignmentTool, plannerInput } from '../domain/employees/supervision'
import { validateAccess } from '../domain/employees/agent'
export { validAgent, validateAccess, toolNames } from '../domain/employees/agent'
export { permittedTools, numberedDocument } from '../domain/employees/decide'
export { validDelegation, validPlan, validStyle, participants } from '../domain/office/people'
import { runMission } from '../domain/employees/runMission'
import { brief } from '../domain/platform/brief'
export { auditTools, numberedSource } from '../domain/knowledge/audit'
import { runPi, type Generator } from '../domain/employees/pi'
import { grant, type Material, type Output, type Work } from '../domain/platform/work'
import { excerpts, type Decision } from '../domain/collaboration/project'
import { headline, reviseLocally, withOpening } from '../domain/projects/review'

import type { Ticket, Delivery, Checkpoint } from '../contracts/runtime/contracts'
export type { Ticket, Delivery, Checkpoint } from '../contracts/runtime/contracts'

function draft(doc: Material, title: string, decision: Decision) {
  const line = (s: string) => Number(s.match(/〔第 (\d+) 行〕$/)?.[1] || 0)
  const parts = excerpts(doc.text).sort((a, b) => line(a) - line(b))
  if (!parts.length) throw Error('没有可用的摘录')
  const evidence = decision.evidence
  const caseLines = new Set(parts.filter((x) => /案例|虚构演示/.test(x)).map(line))
  const facts = parts.filter((x) => x !== evidence && !caseLines.has(line(x)))
  const story = decision.route === 'story'
  if (!facts.length && !story) throw Error('资料里缺少功能介绍。请取消后补充产品说明。')
  const heading = title + (story ? ' · 一个用户的故事' : ' · 上手指南')
  const intro = story ? evidence : facts.shift()
  return (
    [
      '# ' + heading,
      intro,
      facts.length ? (story ? '## 从这个场景出发' : '## 关键步骤') : '',
      ...facts.map((x, i) => i + 1 + '. ' + x),
      '## 资料出处',
      doc.name +
        '。行号对应原始资料。' +
        (story ? '案例由 CEO 选定或补充，演示案例不能作为真实背书。' : ''),
      '> 本地摘编稿。审批记录保存在项目中。',
    ]
      .filter(Boolean)
      .join('\n\n') + '\n'
  )
}

// The same granted Pi run executes in the standalone page and the Node worker.
// A durable handoff lets the worker restart the free cover step on its own.
export async function execute(
  job: Ticket,
  signal: AbortSignal,
  options: {
    turn?: (owner: string, kind: Ticket['kind'], run: () => Promise<Output>) => Promise<Output>
    generate?: Generator
    step?: (phase: Work['step']) => void
    written?: Checkpoint
    checkpoint?: (output: Checkpoint) => void
  } = {},
): Promise<Delivery> {
  signal.throwIfAborted()
  if (options.written && job.kind !== 'article') throw Error('交接记录与任务不一致')
  if (job.kind === 'article') {
    // Check both the initial path and a restart from an approved text checkpoint.
    const { scope, designer } = job
    if (
      !scope?.company ||
      !scope.task ||
      !scope.owner ||
      scope.source !== job.source?.id ||
      job.target !== scope.source ||
      designer?.company !== scope.company ||
      !designer.owner ||
      designer.owner === scope.owner ||
      !designer.task ||
      designer.task === scope.task
    )
      throw Error('正文交接的公司、任务或接收人不一致')
  }
  if (job.kind === 'agent' && !job.profile) throw Error('缺少员工工具权限')
  if (job.profile) validateAccess(job.profile, job.staffing ? 'delegate' : job.chatOnly ? 'chat' : job.kind, job.engine)
  const { scope, name, role, source, prompt, engine } = job
  const turn = options.turn ?? ((_owner, _kind, run) => run())
  if (job.kind === 'delegate' || job.kind === 'mission') {
    const runStep = (owner: string, run: () => Promise<Output>) => turn(owner, job.kind, run)
    const output =
      job.kind === 'mission'
        ? await runMission(job, signal, runStep)
        : await runDelegation(job, signal, options.generate, runStep)
    return { output }
  }
  const step = options.step || (() => {})
  let written = options.written
  if (!written) {
    const output = await turn(scope.owner, job.kind, async () => {
      if (engine === 'model' && prompt.length > 1200)
        throw Error('模型指令超过 1200 字，请改用本地摘编')
      const output = await runPi({
        scope,
        name,
        role,
        prompt,
        engine,
        signal,
        step,
        grant: grant(scope, source),
        generate: options.generate,
        staffing: job.staffing,
        chatOnly: job.chatOnly,
        audit: job.kind === 'audit',
        auto: job.kind === 'agent',
        profile: job.profile,
        style: job.kind === 'agent' ? job.style : undefined,
        reply: job.kind === 'reply' ? true : undefined,
        appendSource: job.kind !== 'revision',
        compose:
          job.kind === 'private' && job.style
            ? (doc) => brief(prompt, doc, job.style)
            : job.kind === 'article'
              ? (doc) => {
                  const body = draft(doc, job.title, job.decision)
                  return job.style ? withOpening(body, job.style) : body
                }
              : job.kind === 'revision'
                ? (doc) => reviseLocally(doc.text, job.feedback)
                : job.kind === 'cover'
                  ? (doc) => headline(doc.text)
                  : undefined,
      })
      signal.throwIfAborted()
      if (job.kind !== 'article') {
        if (job.kind === 'revision') {
          headline(output.body)
          if (output.body.trim() === source.text.trim()) throw Error('正文没有变化，请调整修改内容')
          if (output.body.length > 30000) throw Error('修改稿超过 30,000 字，请缩短正文')
        }
        return output
      }
      headline(output.body)
      if (output.body.length > 30000)
        throw Error('正文超过 30,000 字，不能交给设计师。请改用本地摘编。')
      written = { ...output, at: Date.now() }
      options.checkpoint?.(written)
      return output
    })
    if (job.kind !== 'article') return { output }
  }
  if (job.kind !== 'article' || !written) throw Error('交接记录与任务不一致')
  // The editor's authorized result is durable even if the designer received
  // a stale input pointer. Recheck that pointer before exposing the text.
  if (job.designer.source !== scope.task) throw Error('正文交接的输入任务不一致')
  const manuscript = written
  const cover = await turn(job.designer.owner, 'cover', () =>
    runPi({
      scope: job.designer,
      grant: grant(job.designer, { id: scope.task, name: '正文.md', text: manuscript.body }),
      role: '视觉设计师',
      engine: 'extract',
      name: '本地排版',
      prompt: '提取已提交的正文标题，制作封面。',
      signal,
      step,
      compose: (doc) => headline(doc.text),
    }),
  )
  return { output: cover, written }
}
