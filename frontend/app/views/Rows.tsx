import Avatar from '../../modules/office/views/Avatar'
import { ChevronRight } from 'lucide-react'
import { type ShellState } from '../hooks/useShell'
import { type Staff, type Task } from '../../../shared/domain/office/model'
import { Status, clock, taskLabel } from './display'
import { personalities, personality } from '../../../shared/domain/office/people'
import { staffRecord } from '../../../shared/domain/office/journal'

export const StaffRow = ({
  p,
  compact,
  status,
  staffPage,
}: Pick<ShellState, 'status' | 'staffPage'> & { p: Staff; compact?: boolean }) => (
  <button key={p.id} data-office-owner={p.id} className="row" onClick={() => staffPage(p.id)}>
    <Avatar look={p.look} appearance={p.appearance} />
    <div className="row-text">
      <strong>{p.name}</strong>
      <small>
        {p.role}{!compact && ' · ' + personalities[personality(p)].name}
      </small>
    </div>
    <Status label={status(p.id)} />
    <ChevronRight size={15} className="faint" />
  </button>
)
export const TaskRow = ({
  v,
  c,
  taskPage,
}: Pick<ShellState, 'c' | 'taskPage'> & { v: Task }) => (
  <button key={v.id} className="task-row" onClick={() => taskPage(v.id)}>
    <div className="line">
      <strong>{v.title}</strong>
      <Status label={taskLabel(v)} />
    </div>
    <small>
      {staffRecord(c, v.owner)?.name} · {v.work && v.work.name + ' · '}{clock(v.created)}
    </small>
  </button>
)
