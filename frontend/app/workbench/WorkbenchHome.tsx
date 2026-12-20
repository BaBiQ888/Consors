import Avatar from '../../modules/office/views/Avatar'
import { taskLabel } from '../views/display'
import { Aftercare } from '../../modules/quality/views/AftercareHome'
import { ChevronRight, Factory, History, ListChecks, Presentation, Workflow } from 'lucide-react'
import { Connections } from './Connections'
import { DeliveryHome } from '../../modules/projects/views/DeliveryHub'
import { HarnessHome } from '../../modules/employees/views/HarnessDesk'
import { MarketHome } from '../../modules/organization/views/MarketHome'
import { OpenDay } from '../../modules/tools/views/Workflow'
import { type Seed } from '../../modules/platform/application/workspace'
import { type WorkbenchProps } from './contracts'
import { cloudToken, currentSession } from '../../modules/platform/application/cloud'
import { modules } from './registry'
import { practiceName } from '../../demos/operationsDemo'
import { researchRoute } from '../../contracts/navigation'
import { sampleRole } from '../../modules/organization/application/expansion'

export function WorkbenchHome({
  props,
  change,
  user,
}: {
  props: WorkbenchProps
  change: (id: number, seed?: Seed) => void
  user: ReturnType<typeof currentSession>
}) {
  const { c, duty } = props
  const growth = sampleRole(c)
  const attention = c.tasks.filter((t) => ['review', 'blocked', 'failed'].includes(t.state))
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
        <p>点头像交代工作或跟进任务。在办公室里，还可以直接把便签拖给小人。</p>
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
      <details className="office-more">
        <summary>示例与使用指南</summary>
        <HarnessHome open={change} online={!!duty} />
        <DeliveryHome c={c} open={change} />
        <MarketHome change={change} local={!!duty} />
        <Aftercare change={change} />
        <OpenDay change={change} />
        {
          <section className="auto-start" aria-label="执行与复盘">
            <div className="ws-row">
              <Workflow size={21} />
              <strong>执行与复盘</strong>
              <span>采集场次表，核对余位，再交给团队整理。</span>
              <button className="ws-primary" onClick={() => change(45)}>
                试跑会展示例 <ChevronRight size={15} />
              </button>
            </div>
            <div className="auto-path">
              {modules
                .filter((m) => m.id >= 43 && m.id <= 47)
                .map(({ id, name, Icon }) => (
                  <button key={id} onClick={() => change(id)}>
                    <Icon size={17} />
                    {name}
                  </button>
                ))}
            </div>
          </section>
        }
        {
          <section className="relay-start" aria-label="协作与交付">
            <div className="ws-row">
              <strong>协作与交付</strong>
              <span>
                {user
                  ? '当前账号 · ' + user.username
                  : cloudToken()
                    ? '登录后可派工、收稿与验收'
                    : '可离线检索、试跑程序和查看本地消息'}
              </span>
              {!user && (
                <button className="link" onClick={() => change(22)}>
                  {cloudToken() ? '登录同步站' : '连接说明'}
                  <ChevronRight size={14} />
                </button>
              )}
            </div>
            <div className="relay-links">
              {modules
                .filter((m) => m.id >= 38 && m.id <= 42)
                .map(({ id, name, Icon }) => (
                  <button key={id} onClick={() => change(id)}>
                    <Icon size={17} />
                    {name}
                  </button>
                ))}
            </div>
          </section>
        }
        {
          <section className="research-start" aria-label="调研与交付">
            <div className="ws-row">
              <Presentation size={21} />
              <div>
                <strong>从竞品资料到演示文稿</strong>
                <p>用两页虚构报价试跑，或让本地团队分析自己的材料。</p>
              </div>
              <button className="ws-primary" onClick={() => change(researchRoute)}>
                开始调研交付 <ChevronRight size={16} />
              </button>
            </div>
            <div className="research-links">
              {modules
                .filter((m) => m.id >= 33 && m.id <= 37)
                .map(({ id, name, Icon }) => (
                  <button key={id} onClick={() => change(id)}>
                    <Icon size={15} />
                    {name}
                  </button>
                ))}
            </div>
          </section>
        }
        {
          <div className="ws-flow-nav" aria-label="从第一单到下一单">
            <button aria-label="行业模板" onClick={() => change(25)}>
              <Factory size={18} />
              <span>
                <b>行业模板</b>
                <small>创建公司，试跑首单</small>
              </span>
            </button>
            <button aria-label="工作复盘" onClick={() => change(26)}>
              <History size={18} />
              <span>
                <b>工作复盘</b>
                <small>回看交付和经验</small>
              </span>
            </button>
            <button aria-label="部门流程" onClick={() => change(27)}>
              <ListChecks size={18} />
              <span>
                <b>部门流程</b>
                <small>用新材料开下一单</small>
              </span>
            </button>
          </div>
        }
        {!growth && c.name !== practiceName && (
          <div className="ws-practice ws-pair">
            <div>
              <b>体验公司成长 · M20–M24</b>
              <p>试用两家示例公司，给员工过生日、逛新楼层，再接手一份已报价的校对单。</p>
            </div>
            <button className="ws-btn" onClick={props.expansion} disabled={props.loadingDemo}>
              {props.hasGrowth ? '回到成长示例' : '进入成长示例'}
            </button>
          </div>
        )}
        {!growth && c.name !== practiceName && (
          <div className="ws-practice">
            <div>
              <b>试一单编辑部业务</b>
              <p>独立示例公司含会议、交付和收支，不会改动当前公司。</p>
            </div>
            <button className="ws-btn" onClick={props.practice} disabled={props.loadingDemo}>
              {props.loadingDemo ? '准备中…' : props.hasDemo ? '切到示例公司' : '创建示例公司'}
            </button>
          </div>
        )}
      </details>
    </div>
  )
}
