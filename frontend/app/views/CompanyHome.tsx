import { useContext, useState } from 'react'
import type { Company } from '../../../shared/domain/office/model'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import Avatar from '../../modules/office/views/Avatar'
import { managerAppearance } from '../../modules/office/application/manager'
import { companyAlerts } from '../../modules/employees/application/companyFinance'
import { workNotices } from '../../modules/collaboration/application/inbox'
import { AttentionContext } from '../../modules/employees/hooks/useWorkStatus'
import { gateway } from '../../modules/employees/application/pi'
import { remaining } from '../../modules/platform/application/duty'
import type { ShellState } from '../hooks/useShell'
import { StaffRow, TaskRow } from './Rows'

export function useHomeAttention(c: Company) {
  const attention = useContext(AttentionContext)
  const alerts = companyAlerts(c)
  const notices = workNotices(c, attention?.page?.items ?? [])
  const local = c.tasks.filter(t => t.work && ['review', 'blocked', 'failed'].includes(t.state))
  const projects = (c.projects ?? []).filter(p => p.stage === 'decision' || (p.stage === 'review' && !p.review?.pending))
  return {
    attention, alerts, notices, local, projects,
    needsAttention: !!attention?.error || notices.length + local.length + alerts.length + projects.length > 0,
  }
}

export function CompanyHome({
  c, duty, dutyError, interaction, open, operate, showBudget, status, taskPage, storageWarning,
  enterProject, homeAttention,
}: Pick<ShellState, 'c' | 'duty' | 'dutyError' | 'interaction' | 'open' | 'operate' |
  'showBudget' | 'status' | 'taskPage' | 'storageWarning' | 'enterProject'> & {
    homeAttention: ReturnType<typeof useHomeAttention>
  }) {
  const { attention, alerts, notices, local, projects, needsAttention } = homeAttention
  const room = Math.max(0, 3 - (attention?.error ? 0 : notices.length))
  const [showAll, expand] = useState(false)
  return (
    <section className="company-home" aria-label="公司动态">
      {storageWarning ? <p className="warn" role="alert">存档不可写，请先核对本地版本。</p>
        : !duty ? <p className="description">使用公司助手需要本机服务。离线时可以展开手动操作。</p>
          : dutyError ? <p className="warn" role="alert">服务已断开，请检查本机连接。</p>
            : !gateway() ? <button className="link" onClick={() => operate(33)}>连接公司模型 <ChevronRight /></button>
              : c.duty?.ledger && !remaining(c) ?
                <button className="link" onClick={showBudget}>设置公司模型预算 <ChevronRight /></button> : null}
      {needsAttention && (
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
          {projects.slice(0, room).map(project =>
            <button key={project.id} className="task-row" onClick={() => enterProject(project.id)}>
              <strong>{project.title}</strong><small>{project.stage === 'decision' ? '待决策' : '待验收'}</small>
            </button>)}
          {local.slice(0, Math.max(0, room - projects.length)).map(t => <TaskRow key={t.id} v={t} c={c} taskPage={taskPage} />)}
        </>
      )}
      <button className="company-ask" aria-label="公司助手" onClick={() => open('assistant')}>
        <Avatar look={1} appearance={managerAppearance} size={36} />
        <strong>{c.staff.length ? '找总经理安排工作' : '请总经理组建团队'}</strong>
        <ArrowUpRight size={18} />
      </button>
      {c.staff.length > 0 && (
        <details className="company-roster" key={c.id}>
          <summary>团队成员 · {c.staff.length}</summary>
          <div>
            {c.staff.length > 5 && <button className="link" aria-expanded={showAll} onClick={() => expand(!showAll)}>
              {showAll ? '收起' : '查看全部'}
            </button>}
          </div>
          {c.staff.slice(0, showAll ? c.staff.length : 5).map(p =>
            <StaffRow compact key={p.id} p={p} status={status} staffPage={interaction.visit} />)}
        </details>
      )}
    </section>
  )
}
