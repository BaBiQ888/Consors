import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import { callHarness } from '../../platform/application/workspace'
import { EntryContext, type EntryItem } from '../hooks/entryClient'
import type { WorkJob } from '../hooks/harnessClient'
import { EntryConsent } from './EntryConsent'
import { Intervention } from './Intervention'

interface Props {
  c: Company
  item: EntryItem
  members?: string[]
  refresh: () => void
  notify: (message: string) => void
}

export function EntryActions({ c, item, members, notify, refresh }: Props) {
  const { canWrite } = useContext(EntryContext)
  const { id, attention, origin, deliveryVersion } = item
  const [pending, preview] = useState<WorkJob['pending']>()
  const [busy, wait] = useState(false)
  const [editing, edit] = useState(false)
  const flight = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => flight.current?.abort(), [])

  async function handle(command?: Record<string, unknown>) {
    if (!attention || flight.current) return
    const ctrl = new AbortController()
    flight.current = ctrl
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)])
    wait(true)
    preview(undefined)
    notify('')
    try {
      if (canWrite && !canWrite()) throw Error()
      const receipt = await callHarness(c.id, command
        ? { ...command, root: id, origin }
        : { op: 'entryPending', id, origin }, signal)
      signal.throwIfAborted()
      if (!receipt || receipt.id !== attention.id) throw Error()
      if (command) {
        if (receipt.accepted !== true || receipt.call !== command.call) throw Error()
        notify('已处理，请核对最新工作状态。')
        refresh()
        return
      }
      const p = receipt.pending
      if (receipt.root !== id || receipt.owner !== attention.owner || receipt.phase !== attention.phase ||
        !p || !p.id || typeof p.id !== 'string' || typeof p.name !== 'string' || !p.args ||
        typeof p.args !== 'object' || (p.destination && !['label', 'origin', 'tool'].every(
          (field) => typeof p.destination[field] === 'string' && p.destination[field].length)) ||
        (p.error !== undefined && typeof p.error !== 'string')) throw Error()
      preview(p)
    } catch {
      if (ctrl.signal.aborted) return
      notify(command ? '操作回执不明，请刷新核对，未自动重发。' : '无法核对本次操作，请刷新或到员工后台查看。')
      refresh()
    } finally {
      flight.current = null
      if (!ctrl.signal.aborted) wait(false)
    }
  }
  if (attention) return pending ? (
    <Intervention job={{ ...attention, pending }} busy={busy} send={(cmd) => void handle(cmd)} />
  ) : (
    <button className="ws-btn" type="button" disabled={busy} onClick={() => void handle()}>
      {busy ? '正在核对…' : attention.phase === 'approval' ? '核对工具审批' : '核对异常回执'}
    </button>
  )
  if (origin.kind === 'schedule' || item.open || item.review || item.continuedBy ||
    (!deliveryVersion && item.phase !== 'help')) return null
  return (
    <div className="ws-stack">
      <button type="button" className="link" aria-expanded={editing} onClick={() => edit(!editing)}>
        {editing ? '收起续办表单' : deliveryVersion ? '退回返工' : '补料续办'}
      </button>
      {editing && (
        <EntryConsent c={c} owner={item.owner} origin={origin} goal={item.goal} fixedGoal
          members={members} canWrite={canWrite} follow={{ id, deliveryVersion }}
          onSubmitted={() => { edit(false); notify('已接单，请查看新单进度。'); refresh() }} />
      )}
    </div>
  )
}
