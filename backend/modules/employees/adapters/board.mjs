import { deliveryVersion } from '../domain/delivery-review.mjs'
import { withheldBranches } from '../domain/turns.mjs'

export async function board(s, { toolName, preview, key }) {
  const hidden = withheldBranches(s.tasks)
  const tasks = await Promise.all(
    s.tasks.map(async (t) => {
      const {
        grants, pins, fingerprint, receipts, experience, memories, pending, priorDraft, reworkSeal,
        ...data
      } = t
      const version = deliveryVersion(key, t)
      if (version) data.deliveryVersion = version
      // The current operator may inspect the task. Never expose server configuration.
      if (t.parent) delete data.source
      if (hidden?.has(t.id)) {
        data.history = []
        data.goal = '未转交'
        data.result = ''
        return data
      }
      // The root already carries the authorized material. Only project this
      // on read, leaving full observations available to the executing employee.
      if (
        t.negotiation ||
        ['plan_work', 'invite_work'].includes(t.history?.[0]?.name) ||
        t.history?.some((e) => e.type === 'plan' || e.type === 'invitation')
      )
        data.history = t.history.map((e) =>
          e.type === 'tool' &&
          e.name === 'read_source' &&
          e.text.startsWith('〔第 1 行〕') &&
          e.text.length > 256
            ? { ...e, text: '已读取本单原文，完整内容见工作单资料。' }
            : e,
        )
      if (!t.parent && memories) data.memoryOwners = memories.map((ref) => ref.owner)
      if (!t.parent && experience) data.experienceOwners = experience.map((ref) => ref.owner)
      if (grants)
        data.tools = grants.map((g) => ({
          id: g.id,
          name: g.item.name,
          kind: g.kind,
          owners: g.owners,
          tool: toolName(g),
        }))
      if (pending && ['approval', 'uncertain'].includes(t.phase)) {
        data.pending = { id: pending.id, name: pending.name, args: pending.args }
        if (t.phase === 'approval') {
          try {
            data.pending.destination = await preview(s, t, pending)
          } catch {
            data.pending.error = '工具已撤权或连接已变更。请拒绝本次请求。'
          }
        }
      }
      return data
    }),
  )
  return {
    tasks,
    sessions: s.sessions,
    employees: s.employees.map(({ id, name, role }) => ({ id, name, role })),
  }
}
