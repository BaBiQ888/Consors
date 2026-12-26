import { ChevronRight, RefreshCw } from 'lucide-react'
import { useWorkStatus } from '../../modules/employees/hooks/useWorkStatus'
import { FileCenter } from '../../modules/projects/views/FileCenter'
import type { ShellState } from '../hooks/useShell'

// The service cursor belongs to one revision. Keep local files usable even
// when another page has no deliveries or the server cannot be reached.
export function CompanyResults({
  c, operate, viewProjectFiles, setTask, open,
}: Pick<ShellState, 'c' | 'operate' | 'viewProjectFiles' | 'setTask' | 'open'>) {
  const { page, pending, error, next, refresh } = useWorkStatus(c.id)
  const more = !!page?.nextCursor
  const later = !!page && page.page > 1
  const deliveries = error ? [] : page?.items.filter(row =>
    row.source === 'harness' && row.state === 'done' && row.root === row.id && row.delivery !== 'none')
  return (
    <section className="company-results" aria-label="公司成果" aria-busy={pending}>
      {error && <p role="alert" className="warn">{error}</p>}
      {pending && !page && <p role="status">正在核对交稿…</p>}
      <FileCenter
        concise
        c={c}
        open={viewProjectFiles}
        privateFile={id => {
          setTask(id)
          open('reader')
        }}
        deliveries={deliveries?.map(row => ({
          id: row.id, owner: row.owner, title: row.label, at: row.updated, info: row.step,
          status: row.delivery === 'pending' ? '待验收' : row.delivery === 'accepted' ? '已验收'
            : row.delivery === 'returned' ? '已退回' : row.step,
          go: () => operate(72, { name: '工作单编号', text: '', workRoot: row.root }),
          disabled: pending,
        }))}
        partial={more || later || !!error || pending}
      />
      <div className="result-tools">
        {(more || later) && <small>筛选范围为本页交稿和本地文件</small>}
        <button className="link" disabled={pending} onClick={refresh} aria-label={error ? '重试' : '刷新成果'}
          title="刷新成果"><RefreshCw size={14} />{error ? '重试' : later ? '回到最新' : ''}</button>
        {more && !error && <button className="link" disabled={pending} onClick={next}>
          下一页交稿 <ChevronRight size={16} />
        </button>}
      </div>
    </section>
  )
}
