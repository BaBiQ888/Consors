import { validAutonomy, type Decision, type Autonomy } from '../employees/agent'
import type { Delegation, AssignmentPlan, PartResult, Style } from '../office/people'
// Persistent work receipts contain the deliverable, never the input buffer or a live grant.
export type Scope = { company: string; task: string; owner: string; source: string }
export type Material = { id: string; name: string; text: string }
export type Engine = 'extract' | 'model'
export type Usage = { input: number | null; output: number | null }
export type Citation = { file: number; name: string; line: number; text: string }
export type Work = {
  auto?: Autonomy
  delegation?: Delegation
  // Keep contributor attribution after the detailed collaboration log expires.
  collaboration?: { workers: string[]; revisions: number }
  plan?: AssignmentPlan
  parts?: PartResult[]
  style?: Style
  citations?: Citation[]
  audit?: boolean
  engine: Engine
  name: string
  sourceName: string
  sourceSize: number
  prompt: string
  attempt: string
  step:
    | '授权检查'
    | '读取资料'
    | '整理要点'
    | '检索原文'
    | '核对行号'
    | '待补资料'
    | '请求模型'
    | '生成文件'
    | '等待验收'
    | '已归档'
    | '等待授权'
    | '执行失败'
    | '已停止'
  trace: string[]
  message?: string
  body?: string
  usage?: Usage
  finished?: number
}
export type Output = {
  plan?: AssignmentPlan
  decision?: Decision
  parts?: PartResult[]
  body: string
  usage: Usage
  need?: boolean
  citations?: Citation[]
  trace?: Work['step'][]
}
export const sampleText = `# 小满工作室选题会记录
团队准备在周五发布第一篇产品文章。首篇文章采用真实用户故事开场，重点说明一名编辑怎样从采访记录整理出初稿。
选题会确定了两种备选标题。设计组建议封面文字控制在十四字内，正文控制在一千二百字左右。
林夏负责周三前整理采访授权清单。阿言在周四中午前提交初稿，并附上引用来源。
阿禾负责制作两版封面，周四下午交给林夏评审。
目前仍缺少客户确认的公开引语，未经书面同意不得发布。上线时间待 CEO 最终确认。
发布后由运营组统计阅读量、收藏量与报名人数，下一次选题会复盘。`
export const samplePrompt = '整理本次选题会的主要决定、负责人和待确认事项'
export const limit = 30000
export const missing = '只可读取本公司、本任务明确授权给当前员工的资料。请补充授权或取消任务。'
export function validateSource(source: Material) {
  if (!source.text.trim()) throw Error('资料为空，请粘贴文字或选择文本文件')
  if (source.text.length > limit) throw Error('单次资料上限为 30,000 字，请分段提交')
  if (source.text.includes('\0') || source.text.includes('\uFFFD'))
    throw Error('请使用 UTF-8 编码的纯文本或 Markdown 文件')
}
// Each invocation gets a fresh capability over one immutable snapshot. Neither
// the model nor a tool argument can choose a company, a path or a second file.
export function grant(scope: Scope, source: Material) {
  validateSource(source)
  return scopedGrant(scope, source)
}

// A local handoff is generated from validated material. JSON escaping and
// citation markers must not count against the original upload limit.
export function grantHandoff(scope: Scope, source: Material) {
  if (source.text.length > 200000) throw Error('团队交接记录过长，请精简资料')
  return scopedGrant(scope, source)
}
function scopedGrant(scope: Scope, source: Material) {
  if (!scope.company || !scope.owner || !scope.task || !scope.source || scope.source !== source.id)
    throw Error(missing)
  const token = Object.freeze({ ...scope })
  let snapshot: Material | undefined = Object.freeze({ ...source })
  return {
    read(request: Scope) {
      if (
        !snapshot ||
        request.company !== token.company ||
        request.owner !== token.owner ||
        request.task !== token.task ||
        request.source !== token.source
      )
        throw Error(missing)
      return snapshot
    },
    revoke() {
      snapshot = undefined
    },
  }
}
export type Grant = ReturnType<typeof grant>
export const stageNames = [
  '授权检查',
  '读取资料',
  '整理要点',
  '检索原文',
  '核对行号',
  '待补资料',
  '请求模型',
  '生成文件',
  '等待验收',
  '已归档',
  '等待授权',
  '执行失败',
  '已停止',
]
export function isReceipt(work: Work, state: string) {
  const text = (x: unknown, n: number) => typeof x === 'string' && x.length > 0 && x.length <= n
  const count = (n: unknown) =>
    n === null || (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)
  if (
    !work ||
    !validAutonomy(work, state) ||
    (work.audit !== undefined && typeof work.audit !== 'boolean') ||
    !['extract', 'model'].includes(work.engine) ||
    !stageNames.includes(work.step) ||
    !text(work.name, 128) ||
    !text(work.sourceName, 150) ||
    !text(work.prompt, 1200) ||
    !text(work.attempt, 64) ||
    !Number.isInteger(work.sourceSize) ||
    work.sourceSize < 1 ||
    work.sourceSize > limit ||
    !Array.isArray(work.trace) ||
    work.trace.length > 20 ||
    work.trace.some((e) => !text(e, 100))
  )
    return false
  if (
    work.usage !== undefined &&
    (!work.usage || !count(work.usage.input) || !count(work.usage.output))
  )
    return false
  if (work.finished !== undefined && (!Number.isSafeInteger(work.finished) || work.finished < 0))
    return false
  if (work.message !== undefined && !text(work.message, 500)) return false
  if (work.citations !== undefined) {
    const refs = work.citations
    if (
      (!work.audit && work.auto?.decision?.tool !== 'cite_lines') ||
      !['review', 'done'].includes(state) ||
      !Array.isArray(refs) ||
      refs.length < 1 ||
      refs.length > 8 ||
      refs.some(
        (c) =>
          !c ||
          !text(c.name, 150) ||
          !text(c.text, limit) ||
          !Number.isInteger(c.file) ||
          c.file < 1 ||
          c.file > 4 ||
          !Number.isInteger(c.line) ||
          c.line < 1 ||
          c.line > limit,
      ) ||
      new Set(refs.map((c) => c.file + ':' + c.line)).size !== refs.length ||
      refs.reduce((n, c) => n + c.text.length, 0) > limit
    )
      return false
  }
  if (state === 'review' || state === 'done')
    return text(work.body, 80000) && (!work.audit || !!work.citations)
  return !work.body && ['doing', 'blocked', 'failed', 'stopped'].includes(state)
}
export function fileName(title: string) {
  return (
    (title
      .replace(/[\u0000-\u001f/\\:*?"<>|]/g, '')
      .trim()
      .slice(0, 38) || '工作交付') + '.md'
  )
}
