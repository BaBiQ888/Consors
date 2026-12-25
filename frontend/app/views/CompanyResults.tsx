import { ChevronRight } from 'lucide-react'
import { useWorkStatus } from '../../modules/employees/hooks/useWorkStatus'
import { staffRecord } from '../../../shared/domain/office/journal'
import type { ShellState } from '../hooks/useShell'

// Keep paging in the service's revision. The next page can contain deliveries
// even when the current page only has in-progress work or billing receipts.
export function CompanyResults({ c, operate }: Pick<ShellState, 'c' | 'operate'>) {
  const { page, pending, error, next, refresh } = useWorkStatus(c.id)
  const rows = page?.items.filter(row => row.source === 'harness' && row.state === 'done' && row.root === row.id)
  return (
    <section className="company-results" aria-label="员工交稿" aria-busy={pending}>
      <div className="line">
        <h3>员工交稿</h3>
        <button className="link" disabled={pending} onClick={refresh}>刷新首屏</button>
      </div>
      {error ? <p role="alert">{error}</p> : (
        <>
          {pending && <p role="status">正在核对交稿…</p>}
          {!pending && !rows?.length && <p className="description">本页工作记录暂无交稿。</p>}
          {rows?.map(row => (
            <button key={row.id} className="task-row" disabled={pending}
              onClick={() => operate(72, { name: '工作单编号', text: '', workRoot: row.root })}>
              <span className="line"><strong>{row.label}</strong><ChevronRight size={16} /></span>
              <small>{staffRecord(c, row.owner)?.name ?? '原员工'} · {row.step}</small>
            </button>
          ))}
          {page?.nextCursor && <button className="link" disabled={pending} onClick={next}>
            下一页工作记录 <ChevronRight size={16} />
          </button>}
        </>
      )}
      <h3 className="sub divider">本地文件</h3>
    </section>
  )
}
