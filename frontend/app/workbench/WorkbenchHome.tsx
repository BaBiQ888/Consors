import Avatar from '../../modules/office/views/Avatar'
import { taskLabel } from '../views/display'
import { ChevronRight } from 'lucide-react'
import { Connections } from './Connections'
import { type Seed } from '../../modules/platform/application/workspace'
import { type WorkbenchProps } from './contracts'

export function WorkbenchHome({
  props,
  change,
}: {
  props: WorkbenchProps
  change: (id: number, seed?: Seed) => void
}) {
  const { c } = props
  const attention = c.tasks.filter((t) => t.work && ['review', 'blocked', 'failed'].includes(t.state))
  return (
    <div className="ws-overview">
      <section>
        <div className="line">
          <h3>需要你处理{attention.length ? ' · ' + attention.length : ''}</h3>
          <button className="link" onClick={() => change(76)}>
            全部工作状态 <ChevronRight size={15} />
          </button>
        </div>
        {attention.length === 0 && <p>暂无待验收或异常的办公室任务。</p>}
        {attention.slice(0, 3).map((task) => (
          <button className="ws-attention" key={task.id} onClick={() => props.openTask(task.id)}>
            <strong>{task.title}</strong>
            <span>{taskLabel(task)}</span>
            <ChevronRight size={16} />
          </button>
        ))}
      </section>
      <section>
        <div className="line">
          <h3>找员工</h3>
          <button className="link" onClick={props.close}>
            回办公室 <ChevronRight size={15} />
          </button>
        </div>
        <p>点头像聊天。在办公室悬停小人查看操作，或直接拖给他一张便签。</p>
        <div className="ws-people">
          {c.staff.slice(0, 6).map((person) => (
            <button key={person.id} onClick={() => props.openStaff(person.id)}>
              <Avatar look={person.look} size={40} />
              <span>
                <strong>{person.name}</strong>
                <small>{person.role}</small>
              </span>
            </button>
          ))}
        </div>
      </section>
      <Connections props={props} change={change} />
    </div>
  )
}
