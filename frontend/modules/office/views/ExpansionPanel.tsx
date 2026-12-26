import { bounds } from '../../../../shared/domain/office/floor'
import { useContext, useState } from 'react'
import { FloorContext } from './floorNavigation'
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  Check,
  DoorOpen,
  GraduationCap,
  Layers,
  Plus,
  Server,
} from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import type { Company, Staff } from '../../../../shared/domain/office/model'
import Avatar from './Avatar'
import { profileOf, access } from '../../../../shared/domain/employees/agent'
import { gateway } from '../../employees/application/pi'
import { personalities, personality, type Persona } from '../../../../shared/domain/office/people'
import { blockers, train } from '../../../../shared/domain/office/talent'
import { retrieve, cite } from '../../../../shared/domain/knowledge/library'
import { authorize } from '../../../../shared/domain/tools/skills'
import {
  addFloor,
  assignFloor,
  beginFloorVisit,
  capacity,
  decorate,
  endFloorVisit,
  facilities,
  fitRoom,
  maxLevel,
  removeTop,
  renameFloor,
  themes,
  visiting,
  workLevel,
  type Facility,
  type Floor,
  type Theme,
} from '../../../../shared/domain/office/expansion'
import Plan from './expansionPlan'

const roomIcons = { training: GraduationCap, library: BookOpen, server: Server, empty: Plus }
const letters = 'ABCD'
type AreaProps = ModuleProps & { level: number; current: string; focus: (id: string) => void }
type ServiceProps = ModuleProps & { person: Staff }

function Training({ c, person, mutate }: ServiceProps) {
  const before = personality(person)
  const [course, select] = useState<Persona>(before === 'careful' ? 'analyst' : 'careful')
  const busy = blockers(c, person.id)
  return (
    <div className="m21-section">
      <label>
        工作风格 · 目前为{personalities[before].name}
        <select
          aria-label="培训课程"
          value={course}
          onChange={(e) => select(e.target.value as Persona)}
        >
          {Object.entries(personalities).map(([id, p]) => (
            <option key={id} value={id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p className="ws-muted">
        {personalities[course].habit}完成后会更新{person.name}的人事档案。
      </p>
      {busy.length > 0 && <p className="m21-warning">请先处理待办，首项为{busy[0]}。</p>}
      <button
        className="ws-primary"
        disabled={!!busy.length || before === course}
        onClick={() => mutate((team) => train(team, person.id, course), '培训已记录，权限保持不变')}
      >
        {before === course ? '当前工作风格' : '确认完成培训'}
      </button>
    </div>
  )
}

function Library({ c, person }: ServiceProps) {
  const [query, edit] = useState(''),
    [term, search] = useState('')
  function answer() {
    if (!term) return null
    try {
      const top = retrieve(c, person.id, term).hits.slice(0, 2)
      return top.length ? (
        top.map((hit, i) => (
          <div key={i} className="m21-hit">
            <b>{cite(hit)}</b>
            <p>{hit.text}</p>
          </div>
        ))
      ) : (
        <p className="ws-muted">在该员工授权范围内没有匹配资料。</p>
      )
    } catch (err) {
      return <p className="m21-warning">{(err as Error).message}</p>
    }
  }
  return (
    <form
      className="m21-section"
      onSubmit={(e) => {
        e.preventDefault()
        search(query.trim())
      }}
    >
      <label>
        以{person.name}的权限检索
        <input
          value={query}
          placeholder="例如 客户引语"
          maxLength={240}
          onChange={(e) => {
            edit(e.target.value)
            search('')
          }}
        />
      </label>
      <button className="ws-primary" disabled={!query.trim()}>
        查阅原文
      </button>
      {answer()}
    </form>
  )
}

function SystemRoom({ c, person, duty, openBudget }: ServiceProps) {
  const profile = profileOf(person)
  const model = gateway(person)?.model ?? (profile.model === null ? '限本机处理' : '无可用模型')
  const names: string[] = []
  for (const grant of c.m14?.installed ?? []) {
    try {
      names.push(authorize(c, person.id, grant.item.id).name)
    } catch {
      /* 未授权的工具不展示 */
    }
  }
  return (
    <div className="m21-section">
      <dl className="m21-info">
        <dt>员工</dt>
        <dd>{person.name}</dd>
        <dt>可用模型</dt>
        <dd>{model}</dd>
        <dt>AI 权限</dt>
        <dd>{profile.tools.map((a) => access[a]).join('、') || '无'}</dd>
        <dt>技能授权</dt>
        <dd>{names.join('、') || '无'}</dd>
        <dt>值班回执</dt>
        <dd>
          {duty && c.duty?.ledger
            ? c.duty.ledger.jobs.filter((j) => j.owner === person.id).length + ' 条'
            : '未连接账本'}
        </dd>
      </dl>
      {duty && (
        <button className="ws-btn" onClick={openBudget}>
          查看公司预算
          <ArrowUpRight />
        </button>
      )}
    </div>
  )
}

function Occupancy(props: AreaProps & { floor: Floor; slot: number }) {
  const { c, mutate, level, floor, slot, navigate, current, focus } = props
  const room = floor.rooms[slot]
  const [choice, select] = useState('')
  const present = room.visitors.flatMap((id) => c.staff.filter((s) => s.id === id))
  const eligible = c.staff.filter((s) => !visiting(c, s.id))
  const owner = (eligible.find((s) => s.id === choice) ?? eligible[0])?.id || ''
  const person = present.find((s) => s.id === current) ?? present[0]
  const Service =
    room.kind === 'training' ? Training : room.kind === 'library' ? Library : SystemRoom
  return (
    <>
      <div className="m21-section">
        <div className="m21-spread">
          <b>来访员工</b>
          <small>
            {present.length} / {capacity} 席
          </small>
        </div>
        {present.length > 0 && (
          <div className="m21-people">
            {present.map((s) => (
              <button
                key={s.id}
                className="ws-btn"
                aria-pressed={person?.id === s.id}
                onClick={() => focus(s.id)}
              >
                <Avatar look={s.look} appearance={s.appearance} size={24} />
                {s.name}
              </button>
            ))}
          </div>
        )}
        {present.length < capacity &&
          (eligible.length ? (
            <div className="m21-pair">
              <select
                aria-label="选择来访员工"
                value={owner}
                onChange={(e) => select(e.target.value)}
              >
                {eligible.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.role}
                  </option>
                ))}
              </select>
              <button
                className="ws-primary"
                onClick={() => {
                  if (
                    mutate(
                      (team) => beginFloorVisit(team, level, slot, owner),
                      '已登记，原工位保留',
                    )
                  )
                    focus(owner)
                }}
              >
                登记来访
              </button>
            </div>
          ) : (
            <p className="ws-muted">
              {c.staff.length
                ? '所有员工都已登记，请先在原房间结束来访。'
                : '先到人才管理录用一名员工。'}
            </p>
          ))}
        {person && (
          <button
            className="m21-return"
            onClick={() => mutate((team) => endFloorVisit(team, person.id), '本次来访已结束')}
          >
            <DoorOpen size={15} />
            结束{person.name}的来访
          </button>
        )}
        {!c.staff.length && room.kind !== 'training' && navigate && (
          <button className="ws-btn" onClick={() => navigate(17)}>
            人才管理
            <ArrowUpRight />
          </button>
        )}
      </div>
      {person && <Service {...props} person={person} key={person.id} />}
    </>
  )
}

function RoomControls(props: AreaProps & { floor: Floor; slot: number }) {
  const { floor, level, slot, mutate, navigate } = props
  const { kind, visitors } = floor.rooms[slot]
  const [replacement, set] = useState<Facility>(kind === 'empty' ? 'training' : kind)
  const info = facilities[kind],
    Icon = roomIcons[kind]
  return (
    <section className="ws-card m21-controls">
      <div className="m21-heading">
        <Icon size={24} />
        <div>
          <h3>
            {letters[slot]} · {info.title}
          </h3>
          <p className="ws-muted">{info.use}</p>
        </div>
      </div>
      {kind !== 'empty' && <Occupancy {...props} />}
      {navigate && info.module > 0 && (
        <button className="ws-btn" onClick={() => navigate(info.module)}>
          进入{info.next}
          <ArrowUpRight />
        </button>
      )}
      <div className="m21-section">
        <b>房间用途</b>
        {visitors.length ? (
          <p className="ws-muted">来访结束后可以改建。</p>
        ) : (
          <div className="m21-pair">
            <select
              aria-label="选择房间用途"
              value={replacement}
              onChange={(e) => set(e.target.value as Facility)}
            >
              {Object.entries(facilities).map(([k, f]) => (
                <option key={k} value={k}>
                  {k === 'empty' ? '清空房间' : f.title}
                </option>
              ))}
            </select>
            <button
              disabled={replacement === kind}
              className={kind === 'empty' ? 'ws-primary' : 'ws-btn'}
              onClick={() =>
                mutate((team) => fitRoom(team, level, slot, replacement), '已更新房间用途')
              }
            >
              {kind === 'empty' ? '启用房间' : '确认改建'}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

function OfficeGuide({ c, first, expand }: ModuleProps & { first: boolean; expand: () => void }) {
  const seats = c.items.filter((i) => i.kind === 'desk').length
  return (
    <section className="ws-card m21-controls">
      <div className="m21-heading">
        <Building2 size={24} />
        <div>
          <h3>一层办公室</h3>
          <p className="ws-muted">人员与工位以建造布局为准。</p>
        </div>
      </div>
      <dl className="m21-info">
        <dt>工位使用</dt>
        <dd>
          {c.staff.length} / {seats}
        </dd>
        <dt>部门</dt>
        <dd>{c.depts.length} 个</dd>
        <dt>办公面积</dt>
        <dd>{bounds(c.layout).width * bounds(c.layout).depth} m²</dd>
      </dl>
      <div className="m21-section">
        <h3>{first ? '开设研习中心' : '楼上设有专用房间'}</h3>
        <p className="ws-muted">
          每层提供四间房，启用时预设培训室、图书馆、机房和一间空房。登记来访不会调岗或改动工位。
        </p>
        <button className="ws-primary" onClick={expand}>
          <Layers size={16} />
          {first ? '启用二层' : '前往二层'}
        </button>
      </div>
    </section>
  )
}

function LevelEdit({
  props,
  floor,
  level,
  top,
  back,
}: {
  props: ModuleProps
  floor: Floor
  level: number
  top: boolean
  back: () => void
}) {
  const [name, edit] = useState(floor.name),
    [ask, confirm] = useState(false)
  const used = floor.residents?.length || floor.rooms.some((r) => r.visitors.length)
  return (
    <details className="m21-settings">
      <summary>管理本层</summary>
      <div className="m21-pair">
        <input
          aria-label="楼层名称"
          value={name}
          onChange={(e) => edit(e.target.value)}
          maxLength={16}
        />
        <button
          className="ws-btn"
          disabled={!name.trim() || name.trim() === floor.name}
          onClick={() => props.mutate((team) => renameFloor(team, level, name), '已保存楼层名称')}
        >
          保存名称
        </button>
      </div>
      {top && (
        <div className="m21-drop">
          {used ? (
            <small>关闭前请先结束来访，并在员工档案中移走本层常驻员工。</small>
          ) : ask ? (
            <>
              <p>将移除 {level}F 的装修和房间配置。培训记录和知识库不受影响。</p>
              <button className="ws-btn" onClick={() => confirm(false)}>
                取消
              </button>
              <button
                className="ws-btn"
                onClick={() => {
                  if (props.mutate((team) => removeTop(team, level), '已关闭顶层')) back()
                }}
              >
                确认关闭顶层
              </button>
            </>
          ) : (
            <button onClick={() => confirm(true)}>关闭顶层</button>
          )}
        </div>
      )}
    </details>
  )
}

function Residents({ c, level, mutate }: Pick<ModuleProps, 'c' | 'mutate'> & { level: number }) {
  const [chosen, choose] = useState('')
  const here = c.staff.filter(p => workLevel(c, p.id) === level)
  const other = c.staff.filter(p => workLevel(c, p.id) !== level)
  return (
    <section className="m21-section">
      <b>常驻员工 · {here.length} 人</b>
      {!!here.length && <span>{here.map(p => p.name).join('、')}</span>}
      {!!other.length && (
        <div className="m21-pair">
          <select aria-label="选择常驻员工" value={chosen} onChange={e => choose(e.target.value)}>
            <option value="">选择其他楼层的员工</option>
            {other.map(p => <option key={p.id} value={p.id}>{p.name} · {workLevel(c, p.id)}F</option>)}
          </select>
          <button className="ws-btn" disabled={!other.some(p => p.id === chosen)} onClick={() => {
            const message = visiting(c, chosen) ? '常驻楼层已调整，来访结束后生效' : '已调入本层'
            if (mutate(team => assignFloor(team, chosen, level), message)) choose('')
          }}>调入本层</button>
        </div>
      )}
    </section>
  )
}

export default function M21Panel(props: ModuleProps) {
  const { c, mutate } = props
  const floors = c.m21?.floors ?? []
  const top = floors.length + 1
  const navigation = useContext(FloorContext)
  const [active, pick] = useState(navigation?.level ?? top)
  const [slot, choose] = useState(navigation?.room ?? 0)
  const [current, focus] = useState('')
  const level = Math.min(top, active),
    floor = floors[level - 2]
  const theme = floor?.theme ?? c.m21?.ground ?? 'oak'
  function go(n: number, index = 0) {
    pick(n)
    choose(index)
  }
  function add() {
    let next = 0
    if (
      mutate((team) => {
        next = addFloor(team)
      }, '楼层已启用，点击房间安排来访')
    )
      go(next)
  }
  return (
    <div className="m21">
      <div className="m21-switch">
        <div className="m21-tabs" role="group" aria-label="切换楼层">
          {Array.from({ length: top }, (_, i) => (
            <button
              className="ws-btn"
              key={i}
              aria-pressed={level === i + 1}
              title={i ? floors[i - 1].name : '办公室'}
              onClick={() => go(i + 1)}
            >
              {i + 1}F
            </button>
          ))}
        </div>
        <button className="ws-primary" disabled={top >= maxLevel} onClick={add}>
          <Plus />
          {top >= maxLevel ? '已到顶层' : '新增楼层'}
        </button>
      </div>
      <div className="m21-layout">
        <div>
          <section className="m21-map">
            <div className="m21-spread">
              <h3>
                {level}F · {floor?.name ?? '办公室'}
              </h3>
              {navigation ? (
                <button className="ws-btn" onClick={() => navigation.enter(level)}>进入本层</button>
              ) : <span>{floor ? '点击房间' : '工位示意'}</span>}
            </div>
            <Plan c={c} floor={floor} selected={slot} choose={choose} />
            {floor && (
              <div className="m21-grid">
                {floor.rooms.map((r, i) => (
                  <button key={i} aria-pressed={i === slot} onClick={() => choose(i)}>
                    {letters[i]} · {facilities[r.kind].title}
                    {r.visitors.length > 0 && <span>{r.visitors.length} 人</span>}
                  </button>
                ))}
              </div>
            )}
          </section>
          <div className="m21-paints" role="group" aria-label="本层装修主题">
            {(Object.keys(themes) as Theme[]).map((t) => (
              <button
                key={t}
                aria-pressed={theme === t}
                onClick={() =>
                  mutate((team) => decorate(team, level, t), '已应用到 ' + level + 'F')
                }
              >
                <i style={{ background: themes[t].floor, borderColor: themes[t].trim }}>
                  {theme === t && <Check size={14} />}
                </i>
                {themes[t].name}
              </button>
            ))}
          </div>
          {top > 1 && <Residents key={level} c={c} level={level} mutate={mutate} />}
          {floor && (
            <LevelEdit
              key={level}
              props={props}
              floor={floor}
              level={level}
              top={level === top}
              back={() => go(level - 1)}
            />
          )}
        </div>
        {floor ? (
          <RoomControls
            {...props}
            key={level + '-' + slot + '-' + floor.rooms[slot].kind}
            level={level}
            floor={floor}
            slot={slot}
            current={current}
            focus={focus}
          />
        ) : (
          <OfficeGuide {...props} first={top === 1} expand={top === 1 ? add : () => go(2)} />
        )}
      </div>
      {floors.some((f) => f.rooms.some((r) => r.visitors.length > 0)) && (
        <div className="m21-locations">
          <b>在访员工</b>
          {floors.flatMap((f, i) =>
            f.rooms.flatMap((r, j) =>
              r.visitors.map((id) => (
                <button
                  key={id}
                  className="ws-btn"
                  onClick={() => {
                    go(i + 2, j)
                    focus(id)
                  }}
                >
                  {c.staff.find((s) => s.id === id)?.name} · {i + 2}F {letters[j]}{' '}
                  {facilities[r.kind].title}
                </button>
              )),
            ),
          )}
        </div>
      )}
      <p className="ws-muted">
        {floor
          ? '来访只保留房间座位。原工位和任务照常，权限不会增加。'
          : '一层装修同步到办公室。请返回主场景，在建造中移动家具、编辑分区。'}
        扩建与来访不消耗模型预算。
      </p>
    </div>
  )
}
