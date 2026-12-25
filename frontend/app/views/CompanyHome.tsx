import { useContext, useState } from 'react'
import { ArrowUpRight, Bot, ChevronRight } from 'lucide-react'
import { companyAlerts } from '../../modules/employees/application/companyFinance'
import { workNotices } from '../../modules/collaboration/application/inbox'
import { AttentionContext } from '../../modules/employees/hooks/useWorkStatus'
import { gateway } from '../../modules/employees/application/pi'
import { remaining } from '../../modules/platform/application/duty'
import type { ShellState } from '../hooks/useShell'
import { StaffRow, TaskRow } from './Rows'

export function CompanyHome({
  c, duty, dutyError, interaction, open, operate, showBudget, status, taskPage, storageWarning,
}: Pick<ShellState, 'c' | 'duty' | 'dutyError' | 'interaction' | 'open' | 'operate' |
  'showBudget' | 'status' | 'taskPage' | 'storageWarning'>) {
  const alerts = companyAlerts(c)
  const attention = useContext(AttentionContext)
  const notices = workNotices(c, attention?.page?.items ?? [])
  const local = c.tasks.filter(t => t.work && ['review', 'blocked', 'failed'].includes(t.state))
  const [showAll, expand] = useState(false)
  return (
    <section className="company-home" aria-label="公司动态">
      <button className="company-ask" aria-label="公司助手" onClick={() => open('assistant')}>
        <span><Bot size={19} />公司助手<ArrowUpRight size={18} /></span>
        <strong>{c.staff.length ? '今天想让团队做什么？' : '想组建怎样的团队？'}</strong>
        <span>描述需求，交给助手安排</span>
      </button>
      {storageWarning ? <p className="warn" role="alert">存档不可写，请先核对本地版本。</p>
        : !duty ? <p className="description">使用公司助手需要本机服务。离线时可以展开手动操作。</p>
          : dutyError ? <p className="warn" role="alert">服务已断开，请检查本机连接。</p>
            : !gateway() ? <button className="link" onClick={() => operate(33)}>连接公司模型 <ChevronRight /></button>
              : c.duty?.ledger && !remaining(c) ?
                <button className="link" onClick={showBudget}>设置公司模型预算 <ChevronRight /></button> : null}
      {(attention?.error || notices.length > 0 || local.length > 0 || alerts.length > 0) && (
        <>
          <div className="sub">
            <h3>需要你处理</h3>
            <button className="link" onClick={() => operate(76)}>全部工作 <ChevronRight /></button>
          </div>
          {alerts.map(text => <p key={text} className="description">{text}</p>)}
          {attention?.error ? (
            <p role="alert">{attention.error} <button className="link" onClick={attention.refresh}>重试</button></p>
          ) : notices.slice(0, 3).map(({ id, title, detail, destination }) =>
            destination.kind === 'work' && (
              <button key={id} className="task-row" onClick={() =>
                operate(72, { name: '工作单编号', text: '', workRoot: destination.id })}>
                <strong>{title}</strong><small>{detail}</small>
              </button>
            ))}
          {local.slice(0, 3).map(t => <TaskRow key={t.id} v={t} c={c} taskPage={taskPage} />)}
        </>
      )}
      {c.staff.length > 0 && (
        <>
          <div className="sub">
            <h3>团队成员 · {c.staff.length}</h3>
            {c.staff.length > 5 && <button className="link" aria-expanded={showAll} onClick={() => expand(!showAll)}>
              {showAll ? '收起' : '查看全部'}
            </button>}
          </div>
          {c.staff.slice(0, showAll ? c.staff.length : 5).map(p =>
            <StaffRow key={p.id} p={p} status={status} staffPage={interaction.visit} />)}
        </>
      )}
    </section>
  )
}
