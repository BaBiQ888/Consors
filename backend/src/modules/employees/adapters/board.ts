import type { BoardView, Destination, PublicTask } from '../application/board-view.ts'
import type { Grant, ToolCall, WorkState, WorkTask } from '../domain/types.ts'
import { deliveryVersion } from '../domain/delivery-review.ts'
import { withheldBranches } from '../domain/turns.ts'

interface BoardOptions {
  key: string
  toolName(grant: Grant): string
  preview(state: WorkState, task: WorkTask, call: ToolCall): Promise<Destination> | Destination
}

function wakeStats(tasks: PublicTask[], now: number) {
  const stats = { waiting: 0, queued: 0, quiet: 0, oldestMs: 0, lastDelayMs: 0 }
  let latest = -1
  for (const { wake, lastWake } of tasks) {
    if (lastWake && lastWake.at > latest) {
      latest = lastWake.at
      stats.lastDelayMs = lastWake.delayMs
    }
    if (!wake) continue
    if (wake.quiet) stats.quiet++
    if (wake.receivedAt === undefined) stats.waiting++
    else {
      stats.queued++
      stats.oldestMs = Math.max(stats.oldestMs, now - wake.receivedAt)
    }
  }
  return stats
}

export async function board(s: WorkState, { toolName, preview, key }: BoardOptions): Promise<BoardView> {
  const hidden = withheldBranches(s.tasks)
  const tasks = await Promise.all(
    s.tasks.map(async (t) => {
      const {
        grants, pins, fingerprint, receipts, experience, memories, pending, priorDraft, reworkSeal,
        wake, lastWake, waitCount, openVersion, outcomeVersion, draftRead, memoryIndex,
        ...visible
      } = t
      const data: PublicTask = visible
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
      if (wake) {
        const { kind, version, revision, reason, since, expires, quiet, receivedAt } = wake
        data.wake = { kind, version, revision, reason, since, expires, quiet,
          ...(receivedAt === undefined ? {} : { receivedAt }) }
      }
      if (lastWake) data.lastWake = lastWake
      // The root already carries the authorized material. Only project this
      // on read, leaving full observations available to the executing employee.
      if (
        t.negotiation ||
        ['plan_work', 'invite_work'].includes(t.history?.[0]?.name ?? '') ||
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
      if (waitCount)
        data.history = data.history.map((e) => e.type === 'wake'
          ? { type: 'wake', at: e.at, text: '已收到本次补充证据。' } : e)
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
    wakeStats: wakeStats(tasks, Date.now()),
    sessions: s.sessions,
    employees: s.employees.map(({ id, name, role }) => ({ id, name, role })),
  }
}
