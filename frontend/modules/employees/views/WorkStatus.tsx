import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { workOrigins } from '../../../../shared/contracts/work-status'
import type { Company } from '../../../../shared/domain/office/model'
import { hosted, uncertainCallCost } from '../../platform/application/duty'
import { invalidateWork, useWorkStatus, type WorkItem } from '../hooks/useWorkStatus'

export type DailyStatus = {
  hasLocal: boolean
  // Only collapse roots whose same or newer snapshot is already actionable inline.
  inline?: ReadonlyMap<string, number>
}

type Props = {
  daily?: DailyStatus
  c: Company
  owner?: string
  onOpen?: (root: string) => void
  onDuty?: (kind: string, target?: string) => void
}

const labels: Record<string, string> = {
  queued: '排队中',
  running: '执行中',
  waiting: '等待中',
  approval: '待确认',
  budget: '等待预算',
  uncertain: '待核对',
  done: '已完成',
  history: '历史分项',
  help: '需帮助',
  failed: '失败',
  stopped: '已停止',
}

const format = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function section(row: WorkItem) {
  if (row.delivery === 'pending' ||
    ['approval', 'budget', 'uncertain', 'help', 'failed'].includes(row.state)) return '需要你处理'
  if (['queued', 'running', 'waiting'].includes(row.state)) return '进行中'
  if (row.state === 'done' && row.source === 'harness' && row.id === row.root &&
    !row.delivery) return '交稿记录'
  return '其他记录'
}

function StatusPage({ c, owner, onOpen, onDuty, daily }: Props) {
  const { page, pending, error, polling, refresh, next } = useWorkStatus(c.id, owner)
  const tasks = new Set(c.tasks.map((t) => t.id))
  const records = new Map(c.duty?.ledger?.jobs?.map((j) => [j.id, j]))
  // A synchronous exchange and an internal model turn have no task to reopen.
  // Keep their accounting records available in the budget panel.
  const visible = page?.items.filter((row) => !(
    row.source === 'duty' && row.state === 'done' && records.has(row.id) &&
    ['private', 'agent', 'reply'].includes(row.kind) && (!row.target || !tasks.has(row.target))
  )) ?? []
  const rows = daily?.inline && !error ? visible.filter(row =>
    row.source !== 'harness' || row.root !== row.id ||
    (daily.inline?.get(row.id) ?? -1) < row.updated) : visible
  const groups = daily
    ? ['需要你处理', '进行中', '交稿记录', '其他记录'].map(title => ({
        title, items: rows.filter(row => section(row) === title),
      })).filter(group => group.items.length)
    : [{ title: '', items: rows }]
  const byId = new Map(c.staff.map((person) => [person.id, person.name]))
  return (
    <div aria-busy={pending} className="hr-status-page"
      data-empty={daily && !visible.length && !page?.nextCursor && page?.page === 1 && !error || undefined}>
      {daily ? (
        <div className="daily-refresh">
          {pending && !page && <span role="status">正在核对工作…</span>}
          <button className="link" disabled={pending} title="刷新工作"
            aria-label={error ? '重试' : page && page.page > 1 ? '回到最新' : '刷新工作'}
            onClick={() => daily.inline ? invalidateWork(c.id, true) : refresh()}>
            <RefreshCw size={15} />{error ? '重试' : page && page.page > 1 ? '回到最新' : ''}
          </button>
        </div>
      ) : <div className="hr-between">
        <span className="hr-meta" role="status">
          {pending
            ? '正在读取工作状态…'
            : error
              ? '未能更新工作状态'
              : page && (
                  <>
                    第 {page.page} 页 · {visible.length} 项 ·{' '}
                    {polling ? '自动刷新中' : '手动刷新'}
                  </>
                )}
        </span>
        <button type="button" className="ws-btn" disabled={pending} onClick={refresh}>
          刷新首屏
        </button>
      </div>}
      {error && (
        <p role="alert" className="hr-warn">
          {error}
          {page && ' 以下是上次成功读取的状态。'}
        </p>
      )}
      {page && !visible.length && !error && !pending && !daily?.hasLocal && !daily?.inline?.size &&
        <p>{!daily ? '暂无服务端工作记录。' : page.nextCursor || page.page > 1
          ? '本页没有可展示的工作。' : '暂无工作记录。'}</p>}
      {groups.map(({ title, items }) => items.length > 0 && (
        <div key={title}>
          {title && <h3>{title}</h3>}
          <ul className="hr-status-list" aria-label={title || '状态摘要'}>
            {items.map((row) => {
              const at = new Date(row.updated)
              // The service knows whether a delivery is still awaiting review.
              // Keep the terminal state for paging, but show its actual step.
              const delivery = row.source === 'harness' && row.id === row.root && row.state === 'done'
              const receipt =
                row.source === 'duty' && row.state === 'uncertain' ? records.get(row.id) : undefined
              const billing =
                receipt && receipt.owner === row.owner ? uncertainCallCost(receipt) : undefined
              // The API also serves SDK clients. The office shows the next action,
              // not the scheduler's internal execution counters.
              const detail = [!delivery && !billing && row.step, row.source === 'duty' && row.progress]
                .filter(Boolean)
                .join(' · ')
              return (
                <li key={row.source + ':' + row.id}>
                  <div className="hr-between">
                    <strong>
                      {byId.get(row.owner) ?? '员工 ' + row.owner} · {row.label}
                    </strong>
                    <span className={delivery ? 'hr-tag' : 'hr-tag ' + row.state}>
                      {delivery
                        ? row.step
                        : row.state === 'history' && row.id === row.root
                          ? '历史工作单'
                          : billing?.label ?? labels[row.state]}
                    </span>
                  </div>
                  {!daily && <details className="hr-meta">
                    <summary>技术详情</summary>
                    {row.source === 'harness' ? '工作单' : '值班回执'} <code>{row.id}</code>
                    {row.trace && <span> · 诊断编号 <code>{row.trace}</code></span>}
                    {row.root !== row.id && (
                      <>
                        {' '}
                        · 根单 <code>{row.root}</code>
                      </>
                    )}
                    {row.origin && (
                      <>
                        {' '}
                        · 来源 {workOrigins[row.origin.kind as keyof typeof workOrigins]}{' '}
                        <code>{row.origin.id}</code>
                      </>
                    )}
                  </details>}
                  {detail && <p>{detail}</p>}
                  {!billing?.checked && row.reason && <p>{row.reason}</p>}
                  {row.next && (!daily || (!row.delivery && title === '需要你处理') || row.reason) && <p className="hr-status-next">下一步 · {row.next}</p>}
                  <div className="hr-between">
                    <time className="hr-meta" dateTime={at.toISOString()}>
                      更新于 {format.format(at)}
                    </time>
                    {row.source === 'harness' && onOpen && (
                      <button
                        type="button"
                        className="ws-btn"
                        disabled={!!error}
                        onClick={() => onOpen(row.root)}
                      >
                        {daily && row.delivery === 'pending' ? '查看并验收'
                          : daily && row.state === 'help' ? '查看求助' : '查看工作单'}
                      </button>
                    )}
                    {row.source === 'duty' && onDuty && (
                      <button
                        type="button"
                        className="ws-btn"
                        disabled={!!error}
                        onClick={() => onDuty(row.kind, row.target)}
                      >
                        {row.target ? '查看原任务' : '查看值班记录'}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {page?.nextCursor && (
        <button type="button" className="ws-btn" disabled={pending || !!error} onClick={next}>
          下一页
        </button>
      )}
    </div>
  )
}

function StatusScope({ c, owner, onOpen, onDuty, daily }: Props) {
  const [person, select] = useState('')
  // A roster change must not silently broaden an employee-scoped query.
  const chosen = owner ?? (person || undefined)
  return (
    <section data-filtered={!!chosen || undefined} className={daily ? 'hr-status daily-status' : 'hr-status ws-card'} aria-label="工作状态">
      <div className="hr-between">
        {!daily && <h3>工作状态</h3>}
        {owner === undefined && (
          <select
            aria-label="按员工查看工作状态"
            value={chosen ?? ''}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">全部员工</option>
            {person && !c.staff.some((s) => s.id === person) && (
              <option value={person}>员工 {person}（已离开名单）</option>
            )}
            {c.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {!daily && <p className="hr-meta">
        优先显示进行中和待处理的工作。值班回执仅表示当次执行结果，项目进度请到对应项目核对。
      </p>}
      <StatusPage daily={daily} key={chosen ?? ''} c={c} owner={chosen} onOpen={onOpen} onDuty={onDuty} />
    </section>
  )
}

// A company or employee switch drops the previous view before any effect runs.
export function WorkStatus(props: Props) {
  if (!hosted() && props.daily) return null
  if (!hosted()) return <p className="ws-muted">连接本机服务后可查看跨入口工作状态。</p>
  return <StatusScope key={JSON.stringify([props.c.id, props.owner])} {...props} />
}
