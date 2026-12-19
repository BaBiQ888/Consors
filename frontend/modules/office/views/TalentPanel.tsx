import { useState } from 'react'
import { ArrowUpRight, BriefcaseBusiness, Check, GraduationCap, UserRoundPlus } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import Avatar from './Avatar'
import { canManage, type Company, type Staff } from '../../../../shared/domain/office/model'
import { career, grade, grades, personality, personalities, type Persona } from '../../../../shared/domain/office/people'
import {
  blockers,
  depart,
  freeSeats,
  hire,
  interviews,
  openNotes,
  promote,
  reactivate,
  roster,
  sample,
  train,
  transfer,
  trial,
  type Position,
} from '../../../../shared/domain/office/talent'

const pages = ['招聘与试岗', '在职培养', '交接与离岗', '人事记录'] as const

function Seats({ c, seat, choose }: { c: Company; seat: string; choose: (v: string) => void }) {
  return (
    <label className="ws-field">
      工位
      <select value={seat} onChange={(e) => choose(e.target.value)}>
        {freeSeats(c).map((d) => (
          <option key={d.id}>{d.id}</option>
        ))}
        <option value="">新建工位</option>
      </select>
    </label>
  )
}

function Job({
  c,
  person,
  value,
  apply,
}: {
  c: Company
  person?: string
  value: Position
  apply: (p: Position) => void
}) {
  return (
    <>
      <label className="ws-field">
        岗位
        <input
          maxLength={20}
          value={value.role}
          onChange={(e) => apply({ ...value, role: e.target.value })}
        />
      </label>
      <label className="ws-field">
        所属部门
        <select value={value.dept} onChange={(e) => apply({ ...value, dept: e.target.value })}>
          {(c.depts.length ? c.depts : ['总经办']).map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      <label className="ws-field">
        直属上级
        <select value={value.boss} onChange={(e) => apply({ ...value, boss: e.target.value })}>
          <option value="">CEO</option>
          {c.staff
            .filter((s) => !person || canManage(c, person, s.id))
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.role}
              </option>
            ))}
        </select>
      </label>
    </>
  )
}

function Sample({ result }: { result: ReturnType<typeof trial> }) {
  return (
    <div className="m17-sample">
      <b>{result.first}优先</b>
      {result.lines.map((line, i) => (
        <p key={i}>{line}</p>
      ))}
      <small>本机 {result.ms.toFixed(2)} ms · 0 次模型调用</small>
    </div>
  )
}

function Recruiting({ c, mutate, enter }: ModuleProps & { enter: (id: string) => void }) {
  const [q, question] = useState(0)
  const [index, choose] = useState(0)
  const [name, setName] = useState<string>(roster[0].name)
  const [job, setJob] = useState<Position>({
    dept: c.depts[0] || '总经办',
    boss: '',
    role: roster[0].role,
  })
  const [seat, setSeat] = useState(freeSeats(c)[0]?.id || '')
  const [ratings, rate] = useState<number[]>(roster.map(() => 3))
  const [goal, setGoal] = useState('从采访记录中提炼三条要点，列出分工与风险')
  const [source, setSource] = useState(sample)
  const [results, show] = useState<ReturnType<typeof trial>[]>([])
  const [error, warn] = useState('')
  const interview = interviews[q]
  function run() {
    warn('')
    try {
      show(roster.map((p) => trial(p.persona, goal, source)))
    } catch (err) {
      warn((err as Error).message)
    }
  }
  function select(i: number) {
    choose(i)
    setName(roster[i].name)
    setJob({ ...job, role: roster[i].role })
  }
  function onboard() {
    let employee = ''
    if (
      mutate((x) => {
        employee = hire(x, index, { ...job, name, seat, rating: ratings[index] })
      }, name + ' 已入职')
    )
      enter(employee)
  }
  return (
    <div className="ws-stack">
      <section className="ws-card ws-stack">
        <div className="m17-heading">
          <h3>面试室</h3>
          <span className="ws-muted">4 个工作风格模板 · 本机模拟问答</span>
        </div>
        <div className="m17-tabs">
          {interviews.map((v, i) => (
            <button className="ws-btn" aria-pressed={i === q} key={i} onClick={() => question(i)}>
              {v.question}
            </button>
          ))}
        </div>
        <details className="m17-trial" open>
          <summary>同题试岗</summary>
          <div className="ws-stack">
            <label>
              试岗要求
              <input
                maxLength={120}
                value={goal}
                onChange={(e) => {
                  setGoal(e.target.value)
                  show([])
                }}
              />
            </label>
            <label>
              试岗材料
              <textarea
                rows={4}
                maxLength={8000}
                value={source}
                onChange={(e) => {
                  setSource(e.target.value)
                  show([])
                }}
              />
            </label>
            <div className="ws-row">
              <button className="ws-primary" onClick={run}>
                开始同题试岗
              </button>
              <span className="ws-muted">按原句和行号比较四份结果。材料仅用于本页，不入档。</span>
            </div>
            {error && <p role="alert">{error}</p>}
          </div>
        </details>
      </section>
      <div className="ws-grid">
        {roster.map((p, i) => (
          <section
            className={'ws-card ws-stack m17-card' + (i === index ? ' chosen' : '')}
            key={p.name}
          >
            <div className="ws-row">
              <Avatar look={p.look} size={40} />
              <div>
                <h3>
                  {p.name} · {p.role}
                </h3>
                <small>{personalities[p.persona].name}</small>
              </div>
            </div>
            <p>{interview.answers[p.persona]}</p>
            {results[i] && <Sample result={results[i]} />}
            <div className="m17-heading">
              <label className="m17-score">
                面试评价
                <select
                  aria-label={p.name + '面试评价'}
                  value={ratings[i]}
                  onChange={(e) => rate(ratings.map((n, k) => (k === i ? +e.target.value : n)))}
                >
                  {[1, 2, 3, 4, 5].map((v) => (
                    <option value={v} key={v}>
                      {v} 分
                    </option>
                  ))}
                </select>
              </label>
              <button className="ws-btn" aria-pressed={index === i} onClick={() => select(i)}>
                {index === i ? (
                  <>
                    <Check size={14} />
                    已选 {p.name}
                  </>
                ) : (
                  '选择 ' + p.name
                )}
              </button>
            </div>
          </section>
        ))}
      </div>
      <section className="ws-card ws-stack">
        <h3>发出录用决定 · {roster[index].name}</h3>
        <div className="m17-fields">
          <label>
            员工姓名
            <input value={name} maxLength={10} onChange={(e) => setName(e.target.value)} />
          </label>
          <Job c={c} value={job} apply={setJob} />
          <Seats c={c} seat={seat} choose={setSeat} />
        </div>
        <div className="ws-row">
          <button
            className="ws-primary"
            disabled={!name.trim() || !job.role.trim()}
            onClick={onboard}
          >
            <UserRoundPlus size={16} />
            确认录用
          </button>
          <small>入职后仅可本机摘录和核查。如需模型，可前往员工 AI 设置授权。</small>
        </div>
      </section>
    </div>
  )
}

function Development({ c, person, mutate, openStaff }: ModuleProps & { person: Staff }) {
  const focus = personality(person)
  const next = grades[grades.indexOf(grade(person)) + 1]
  const [training, select] = useState<Persona>(focus === 'driver' ? 'careful' : 'driver')
  const [job, setJob] = useState<Position>({
    role: person.role,
    dept: person.dept,
    boss: person.boss,
  })
  const history = career(c, person.id)
  const [test, show] = useState<ReturnType<typeof trial>[]>([])
  const [tested, done] = useState<Persona>()
  const unchanged = job.role === person.role && job.dept === person.dept && job.boss === person.boss
  const blocked = blockers(c, person.id)
  return (
    <>
      <section className="ws-card ws-stack">
        <div className="m17-heading">
          <div className="ws-row">
            <Avatar look={person.look} />
            <div>
              <h3>
                {person.name} · {grade(person)}
              </h3>
              <small>
                已验收 {history.total} 单 · {history.label} · {personalities[focus].name}
              </small>
            </div>
          </div>
          <button className="ws-btn" onClick={() => openStaff(person.id)}>
            员工档案
            <ArrowUpRight size={14} />
          </button>
        </div>
        {!!blocked.length && (
          <p className="m17-alert">
            请先处理 {blocked.length} 项工作。{blocked[0]}
          </p>
        )}
        <div className="ws-row">
          <button
            className="ws-btn"
            onClick={() => mutate((x) => promote(x, person.id), '职级已更新')}
            disabled={!next || !!blocked.length}
          >
            {next ? '晋升为' + next : '已是总监'}
          </button>
          <small>晋升影响主管候选和分工权重，模型及工具权限保持不变。</small>
        </div>
      </section>
      <section className="ws-card ws-stack">
        <h3>实训课 · 安排交付顺序</h3>
        <div className="m17-fields">
          {(Object.keys(personalities) as Persona[]).map((k) => (
            <button
              className="ws-btn m17-course"
              key={k}
              aria-pressed={training === k}
              onClick={() => {
                select(k)
                show([])
                done(undefined)
              }}
            >
              <b>{personalities[k].name}</b>
              <small>{personalities[k].habit}</small>
            </button>
          ))}
        </div>
        <div className="ws-row">
          <button
            className="ws-btn"
            disabled={training === focus}
            onClick={() => {
              show([trial(focus, '采访交接', sample), trial(training, '采访交接', sample)])
              done(training)
            }}
          >
            对照试做
          </button>
          <button
            className="ws-primary"
            disabled={tested !== training || training === focus || !!blocked.length}
            onClick={() => {
              if (mutate((x) => train(x, person.id, training), '新工作风格已生效')) {
                show([])
                done(undefined)
              }
            }}
          >
            <GraduationCap size={16} />
            完成培训
          </button>
          <small>更新派工推荐和摘编顺序，保留个人经验。</small>
        </div>
        {test.length > 0 && (
          <div className="ws-grid">
            {test.map((r, i) => (
              <div key={i}>
                <b>{i ? '实训结果' : '当前风格'}</b>
                <Sample result={r} />
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="ws-card ws-stack">
        <h3>调岗与汇报关系</h3>
        <div className="m17-fields">
          <Job c={c} person={person.id} value={job} apply={setJob} />
        </div>
        <p className="ws-muted">部门知识按新部门重新计算。现有直属下属、工位和个人工具授权不变。</p>
        <div className="ws-row">
          <button
            disabled={unchanged || !!blocked.length || !job.role.trim()}
            className="ws-primary"
            onClick={() => mutate((x) => transfer(x, person.id, job), '岗位和汇报关系已更新')}
          >
            <BriefcaseBusiness size={16} />
            确认调岗
          </button>
        </div>
      </section>
    </>
  )
}

function Exit({ c, person, mutate, openTask }: ModuleProps & { person: Staff }) {
  const [mode, change] = useState<'suspend' | 'resign'>('suspend')
  const [successor, select] = useState('')
  const [confirm, approve] = useState(false)
  const busy = blockers(c, person.id)
  const reports = c.staff.filter((p) => p.boss === person.id)
  const notes = openNotes(c, person.name)
  return (
    <section className="ws-card ws-stack">
      <h3>{person.name}的交接清单</h3>
      {!!busy.length && (
        <div className="m17-alert">
          <p>先完成或取消以下工作，并撤销周期授权。已批准的文件和经历会保留。</p>
          {busy.map((v, i) => {
            const task = c.tasks.find((t) => '任务 · ' + t.title === v)
            return task ? (
              <button className="link" key={i} onClick={() => openTask(task.id)}>
                {v} ↗
              </button>
            ) : (
              <p key={i}>{v}</p>
            )
          })}
        </div>
      )}
      <p>
        直属下属 {reports.map((p) => p.name).join('、') || '无'} · 待解决批注 {notes.length} 条
      </p>
      <div className="ws-grid">
        <label>
          交接给
          <select
            value={successor}
            onChange={(e) => {
              select(e.target.value)
              approve(false)
            }}
          >
            <option value="">CEO</option>
            {c.staff
              .filter((p) => canManage(c, person.id, p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.role}
                </option>
              ))}
          </select>
        </label>
        <label>
          离岗方式
          <select
            value={mode}
            onChange={(e) => {
              change(e.target.value as typeof mode)
              approve(false)
            }}
          >
            <option value="suspend">停用 · 可复职</option>
            <option value="resign">离职 · 不可复职</option>
          </select>
        </label>
      </div>
      <p className="ws-muted">
        释放工位 {person.seat}
        ，移交上方列出的下属和批注。撤销个人技能、模型设置与专属知识授权，保留已归档成果。
      </p>
      <label className="m17-check">
        <input
          type="checkbox"
          checked={confirm}
          disabled={!!busy.length}
          onChange={(e) => approve(e.target.checked)}
        />
        我确认将{person.name}
        {mode === 'suspend' ? '停用，复职后需要重新授权' : '永久离职，无法复职'}。
      </label>
      <div className="ws-row">
        <button
          className="ws-primary"
          disabled={!confirm || !!busy.length}
          onClick={() => mutate((x) => depart(x, person.id, mode, successor), '交接已完成')}
        >
          {mode === 'suspend' ? '确认停用' : '确认离职'}
        </button>
      </div>
    </section>
  )
}
function Restore({
  c,
  mutate,
  person,
  enter,
}: ModuleProps & { person: Staff; enter: (id: string) => void }) {
  const [seat, setSeat] = useState(freeSeats(c)[0]?.id || '')
  return (
    <div className="ws-row">
      <Seats c={c} seat={seat} choose={setSeat} />
      <button
        className="ws-btn"
        onClick={() => {
          if (mutate((x) => reactivate(x, person.id, seat), '已复职，请核对权限')) enter(person.id)
        }}
      >
        确认复职
      </button>
    </div>
  )
}

export default function M17(props: ModuleProps) {
  const { c } = props
  const [tab, pick] = useState<(typeof pages)[number]>(pages[0])
  const [key, choose] = useState(c.staff[0]?.id || '')
  const person = c.staff.find((s) => s.id === key) || c.staff[0]
  const enter = (id: string) => {
    choose(id)
    pick('在职培养')
  }
  return (
    <div className="ws-stack m17">
      <div className="ws-row">
        {pages.map((p) => (
          <button className="ws-btn" key={p} aria-pressed={p === tab} onClick={() => pick(p)}>
            {p}
          </button>
        ))}
      </div>
      {tab === '招聘与试岗' && <Recruiting {...props} enter={enter} />}
      {(tab === '在职培养' || tab === '交接与离岗') && (
        <>
          {person ? (
            <>
              <label className="ws-field">
                在职员工
                <select
                  aria-label="在职员工"
                  value={person.id}
                  onChange={(e) => choose(e.target.value)}
                >
                  {c.staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.dept} · {s.role}
                    </option>
                  ))}
                </select>
              </label>
              {tab === '在职培养' ? (
                <Development {...props} person={person} key={person.id} />
              ) : (
                <Exit {...props} person={person} key={person.id} />
              )}
            </>
          ) : (
            <p className="ws-muted">暂无在职员工，可先从招聘与试岗开始。</p>
          )}
        </>
      )}
      {tab === '交接与离岗' && !!c.m17?.departed.length && (
        <section className="ws-card ws-stack">
          <h3>离岗档案</h3>
          {c.m17.departed.map((s) => (
            <div key={s.id} className="m17-history">
              <div>
                <b>
                  {s.name} · {s.dept}
                </b>
                <p>
                  {s.role} · {c.m17?.suspended.includes(s.id) ? '已停用' : '已离职'}
                </p>
              </div>
              {c.m17?.suspended.includes(s.id) && <Restore {...props} person={s} enter={enter} />}
            </div>
          ))}
        </section>
      )}
      {tab === '人事记录' && (
        <section className="ws-card ws-stack">
          <h3>近期人事变动</h3>
          {!c.m17?.records.length && (
            <p className="ws-muted">录用、培训、晋升、调岗、离岗与复职记录会显示在这里。</p>
          )}
          {c.m17?.records.map((r, i) => (
            <div className="m17-history" key={i}>
              <span>{r.text}</span>
              <small>{new Date(r.at).toLocaleString('zh-CN', { hour12: false })}</small>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
