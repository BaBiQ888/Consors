import { expiresAt } from './companyTools'
import { record } from '../../../../shared/contracts/agent-runtime'
import { goalProjectVersion } from '../../../../shared/domain/collaboration/project'
import { profileOf } from '../../../../shared/domain/employees/agent'
import type { Company } from '../../../../shared/domain/office/model'
import { currentVersion } from '../../../../shared/domain/projects/review'
import { callHarness, supportsEntryWork } from '../../platform/application/workspace'
import { revisionVersion } from '../../projects/application/entryRevision'
import { entryDigest } from '../hooks/entryClient'
import type { Effect } from '../../../../shared/application/autonomy'

type Reader = { owner: string; session: string }
type Item = {
  id: string; title: string; revision: string; project: string; version: string
  readers: number; owners: string; expires: number
}
type Args = Record<string, string | string[]>
type KnowledgePlan = {
  observation: unknown
  preview?: string[]
  effect?: Effect
  execute?: (signal: AbortSignal) => Promise<string>
}

const code = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s)
const revision = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s)
const owners = (s: Item) => s.owners ? s.owners.split(',') : []

function catalog(input: unknown): { items: Item[]; readers: Reader[] } {
  const validItem = (i: unknown): i is Item => record(i) && code(i.id) && revision(i.revision) &&
    typeof i.title === 'string' && i.title.length <= 80 && typeof i.project === 'string' &&
    typeof i.version === 'string' && typeof i.expires === 'number' && Number.isSafeInteger(i.expires) &&
    i.expires >= 0 && i.expires <= 8640000000000000 && typeof i.owners === 'string' &&
    (i.owners === '' ? i.readers === 0 : i.owners.split(',').length === i.readers &&
      i.owners.split(',').every(code) && i.owners.split(',').length <= 16)
  const validReader = (r: unknown): r is Reader => record(r) && code(r.owner) && code(r.session)
  if (!record(input) || !Array.isArray(input.items) || !Array.isArray(input.readers) ||
      input.items.length > 32 || !input.items.every(validItem) || !input.readers.every(validReader))
    throw Error('知识目录无效，请检查服务版本。')
  return { items: input.items, readers: input.readers }
}

export function knowledgeProjects(c: Company) {
  const goals = (c.goalProjects ?? []).filter(p => !p.archivedAt).map(p => ({
    title: p.title, label: p.title + ' · 当前目标项目', id: p.id, kind: 'team', key: goalProjectVersion(p),
  }))
  const articles = (c.projects ?? []).flatMap(p => {
    const v = currentVersion(p)
    const key = v && revisionVersion(c, p, v.number)
    return key ? [{ title: p.title, label: p.title + ' · 仅正文 V' + v.number + ' 返工',
      id: p.id, kind: 'revision', key }] : []
  })
  return [...goals, ...articles]
}

type ProjectScope = ReturnType<typeof knowledgeProjects>[number]
export async function knowledgeBinding(company: string, p: ProjectScope) {
  const scope = JSON.stringify([company, p.kind, p.id, null])
  return { id: p.id, version: await entryDigest(JSON.stringify([scope, p.key])) }
}

function projectKey(c: Company, name: string) {
  const matches = knowledgeProjects(c).filter(p => p.title === name)
  if (matches.length !== 1) throw Error('请指定唯一的在用目标项目或可返工的项目正文。')
  return matches[0]
}

function selection(c: Company, args: Args, available: Reader[]) {
  if (Array.isArray(args.names) === (typeof args.department === 'string'))
    throw Error('请按在岗姓名或部门指定读者。')
  const group = Array.isArray(args.names) ? args.names.map(name => {
    const match = c.staff.filter(s => s.name === name)
    if (match.length !== 1) throw Error('有读者不在岗或姓名重复。')
    return match[0]
  }) : c.staff.filter(s => s.dept === args.department)
  if (!group.length || group.length > 16 || new Set(group.map(s => s.id)).size !== group.length)
    throw Error('每份资料限 1 至 16 位不同的在岗读者。')
  const readers = group.map(s => {
    const p = profileOf(s)
    const row = available.find(r => r.owner === s.id)
    if (c.m17?.suspended.includes(s.id) || p.model === null || !p.tools.includes('cite_lines') || !row)
      throw Error(s.name + ' 需要在岗、模型、原文核查权限和已有工作会话。')
    return { owner: row.owner, session: row.session }
  })
  const project = typeof args.project === 'string' ? projectKey(c, args.project) : undefined
  return { names: group.map(s => s.name), readers, project }
}

// Administrative credentials belong to the local operator, never to the model's
// tool arguments, observations, work origin, persistent profile or receipts.
async function localRequest(company: string, command: object, signal: AbortSignal): Promise<unknown> {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname) || !supportsEntryWork())
    throw Error('请通过本机服务连接知识库。')
  return callHarness(company, command, signal)
}

export function hasKnowledgeCredential(secret?: string): secret is string {
  return !!secret && /^[a-f0-9]{64}$/.test(secret)
}

export async function knowledgeTool(c: Company, name: string, args: Args, signal: AbortSignal,
  credential?: () => string, send = localRequest): Promise<KnowledgePlan> {
  const secret = credential?.()
  const company = c.id
  if (!hasKnowledgeCredential(secret))
    throw Error('本机管理员需在独立凭据栏连接知识库，切勿在对话中提供凭据。')
  const check = (active: AbortSignal) => {
    active.throwIfAborted()
    if (secret !== credential?.() || company !== c.id) throw Error('知识库连接已变更。')
  }
  const request = (input: object, active: AbortSignal) => {
    check(active)
    return send(company, { op: 'knowledgeAdmin', credential: secret, input },
      AbortSignal.any([active, AbortSignal.timeout(10000)]))
  }
  // Never turn arbitrary transport errors from the administrative endpoint
  // into a model observation, even if a proxy echoes request fields.
  const data = catalog(await request({ op: 'list' }, signal).catch(() => {
    check(signal)
    throw Error('无法读取知识库，请核对本机服务和独立管理凭据。')
  }))
  check(signal)
  if (name === 'knowledge_list') {
    const query = typeof args.query === 'string' ? args.query.toLowerCase() : ''
    const offset = Number(args.offset ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0) throw Error('知识目录分页起点无效。')
    const rows = data.items.filter(s => (s.title + s.id).toLowerCase().includes(query))
    const items = rows.slice(offset, offset + 32).map(s => ({
      id: s.id, title: s.title, revision: s.revision.slice(0, 8),
      readers: owners(s).map(id => c.staff.find(p => p.id === id)?.name ?? '已离岗'),
      project: s.project ? c.goalProjects?.find(p => p.id === s.project)?.title ??
        c.projects?.find(p => p.id === s.project)?.title ?? '原项目不可用' : null,
      projectVersion: s.version.slice(0, 8), until: s.expires ? new Date(s.expires).toISOString() : null,
      status: !s.readers ? '已撤权' : s.expires && s.expires <= Date.now() ? '已过期' : '已授权',
    }))
    return { observation: offset || rows.length > 32
      ? { items, nextOffset: rows.length > offset + 32 ? String(offset + 32) : undefined } : items }
  }
  const { action, id, title, body } = args
  if (name !== 'knowledge_manage' || !code(id) ||
      (action !== 'put' && action !== 'grant' && action !== 'revoke' && action !== 'delete'))
    throw Error('请核对资料编号与知识库操作。')
  const prior = data.items.find(s => s.id === id)
  if (!prior && action !== 'put') throw Error('资料不存在，请先核对目录。')
  if (action !== 'put' && (title !== undefined || body !== undefined))
    throw Error('只有收录资料才能指定标题与正文。')
  const label = { grant: '替换读者和范围', put: prior ? '替换原文与授权' : '收录资料',
    revoke: '撤销全部读者', delete: '永久删除原文和授权' }[action]
  const preview = [label + ' · ' + id + (prior ? ' · ' + prior.title + ' V' + prior.revision.slice(0, 8) : '')]
  const command = { op: action, id, expected: prior?.revision ?? null, approved: true }
  const change = action === 'put' || action === 'grant'
  let input: object = command
  let recheck = () => {}
  if (change) {
    const chosen = selection(c, args, data.readers)
    const { project: p, readers } = chosen
    const project = p ? await knowledgeBinding(company, p) : null
    const expires = expiresAt(args.until)
    preview.push('允许按需检索并将片段交给读者的工作模型 · ' + chosen.names.join('、'),
      (project ? '仅项目 ' + p?.label + ' · ' + project.version.slice(0, 8) : '不限项目，含直接派工') +
      (expires ? ' · 截止 ' + new Date(expires).toLocaleString() : ' · 长期'))
    if (action === 'put') {
      if (typeof title !== 'string' || !title.trim() || title.includes('\n') || title.length > 80 ||
          typeof body !== 'string' || !body.trim() || body.length > 4096 || body.split('\n').length > 48)
        throw Error('请提供标题和完整原文，正文最多 4096 字、48 行。')
      preview.push('完整收录 · ' + title, body)
    }
    input = { ...command, project, readers, ...(expires ? { expires } : {}),
      ...(action === 'put' ? { title, body } : {}) }
    recheck = () => {
      if ((expires && expires <= Date.now()) ||
          JSON.stringify(selection(c, args, data.readers)) !== JSON.stringify(chosen))
        throw Error('知识授权范围或期限已变化。')
    }
  } else if (Object.keys(args).length !== 2) throw Error('撤销或删除仅接受资料编号。')
  let used = false
  // put and grant set which readers' work models may receive the text, under the
  // operator's admin credential. Revoking all readers only narrows. Delete is permanent.
  const effect: Effect = action === 'revoke' ? 'local' : action === 'delete' ? 'delete' : 'authority'
  return {
    observation: { staged: true, id, action }, preview, effect,
    async execute(active) {
      if (used) throw Error('知识授权已经处理，请核对目录。')
      used = true
      recheck()
      const response = request(input, active)
      try {
        const ack = await response
        if (!record(ack) || ack.id !== id || (change ? !revision(ack.revision) || ack.revision === command.expected
          : ack.status !== (action === 'delete' ? 'deleted' : 'revoked'))) throw Error()
        return '知识库已完成' + label + ' · ' + id + (revision(ack.revision) ? ' V' + ack.revision.slice(0, 8) : '')
      } catch {
        throw Error('知识库变更未确认，请查询目录核对版本与读者，不自动重发。')
      }
    },
  }
}
