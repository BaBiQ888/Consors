import { delivered, openDeliveryRoots } from '../../../../../shared/contracts/work-order.ts'
import { deskExcerptLimit, deskHistoryLimit, deskReadingLimit, type DeskRow } from '../../../../../shared/contracts/work-status.ts'
import { check, code } from '../domain/validation.ts'
import { hash } from '../domain/turns.ts'
import { describeWork } from '../domain/work-status.ts'
import type { EmployeeStore } from './employee-store.ts'
import type { EmployeeCommand } from './ports.ts'

const fields = new Set(['op', 'client', 'company', 'owners', 'ifRevision', 'historyOwner'])

// Poll one floor at a time. An unchanged work revision never loads a journal.
// The status index handles reassigned and withheld branches. Only a closed
// root with an actual delivery can supply text, never its child observations.
export function readDeskScreens(
  store: Pick<EmployeeStore, 'read' | 'workStatusRevision' | 'workStatus'>,
  key: string, command: EmployeeCommand,
) {
  const { owners, ifRevision, historyOwner } = command
  check(Object.keys(command).every(k => fields.has(k)) &&
    Array.isArray(owners) && owners.length > 0 && owners.length <= 64 &&
    owners.every(code) && new Set(owners).size === owners.length &&
    (historyOwner === undefined || (code(historyOwner) && owners.includes(historyOwner))) &&
    (ifRevision === undefined || (typeof ifRevision === 'string' && /^[a-f0-9]{64}$/.test(ifRevision))),
    '请核对工位人员和查询版本。')
  const stamp = store.workStatusRevision(key)
  const revision = hash(['deskScreens', 1, key, owners, historyOwner ?? '', stamp])
  const header = { version: 1, revision }
  if (ifRevision === revision) return { ...header, unchanged: true }
  const tasks = store.read(key)?.tasks ?? []
  const wanted = new Set<string>(owners)
  const open = openDeliveryRoots(tasks)
  const latest = new Map<string, DeskRow[]>()
  const order = (a: DeskRow, b: DeskRow) => b.updated - a.updated || (a.root < b.root ? -1 : a.root === b.root ? 0 : 1)
  for (const task of tasks) {
    if (!wanted.has(task.owner) || !delivered(task) || open.has(task.id)) continue
    const updated = Math.max(task.updated, task.review?.at ?? 0)
    const previous = latest.get(task.owner) ?? []
    const limit = task.owner === historyOwner ? deskHistoryLimit : 1
    const oldest = previous.at(-1)
    if (previous.length === limit && oldest && (oldest.updated > updated ||
      (oldest.updated === updated && oldest.root < task.id))) continue
    const { owner, root, id, engine, origin } = task
    const status = describeWork('harness', {
      id, root, owner, engine, origin, updated, kind: 'harness', status: 'done',
      delivery: task.review?.decision ?? 'pending', rework: !!task.reworkOf,
    })
    const size = owner === historyOwner ? deskReadingLimit : deskExcerptLimit
    const excerpt = task.result.length > size
      ? task.result.slice(0, size - 1).replace(/[\ud800-\udbff]$/, '') + '…'
      : task.result
    check(status.label)
    previous.push({ owner, root, updated, label: status.label, step: status.step, excerpt })
    previous.sort(order)
    if (previous.length > limit) previous.pop()
    latest.set(owner, previous)
  }
  const items: DeskRow[] = []
  for (const owner of wanted) {
    const page = store.workStatus(key, { owner, limit: 1 })
    check(page.revision === stamp, '工位状态有变化，请刷新。')
    const row = page.items[0]
    if (row) {
      check(row.owner === owner)
      const { root, updated, label, step, state } = describeWork('harness', row)
      if (state !== 'history' && state !== 'done' && state !== 'stopped') {
        check(label)
        items.push({ owner, root, updated, label, step })
      }
    }
    const delivery = latest.get(owner)
    if (delivery) items.push(...delivery)
  }
  return { ...header, items }
}
