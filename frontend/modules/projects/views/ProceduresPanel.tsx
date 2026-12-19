import { useState } from 'react'
import { ArrowRight, ClipboardCheck, FilePlus2, ListChecks, Pencil, Plus } from 'lucide-react'
import type { ModuleProps, Seed } from '../../platform/application/workspace'
import { staffRecord } from '../../../../shared/domain/office/journal'
import { supervisors } from '../../../../shared/domain/employees/supervision'
import {
  type Routine,
  type VersionRef,
  current,
  exampleRoutine,
  exampleMaterial,
  saveRoutine,
  disableRoutine,
  checkStep,
  prepareOrder,
  suggestedGoal,
} from '../../../../shared/domain/projects/procedures'

const stamp = (time: number) =>
  new Date(time).toLocaleString('zh-CN', { hour12: false, dateStyle: 'medium', timeStyle: 'short' })

function Editor({
  c,
  mutate,
  base,
  seed,
  cancel,
  saved,
}: Pick<ModuleProps, 'c' | 'mutate'> & {
  base?: Routine
  seed?: Seed
  cancel?: () => void
  saved: (ref: VersionRef) => void
}) {
  const prior = base?.versions.at(-1)
  const [editBase] = useState(() => base && current(base))
  const [name, setName] = useState(prior?.name ?? seed?.name ?? '')
  const [text, setText] = useState(prior?.steps.join('\n') ?? seed?.text ?? '')
  const [dept, pick] = useState(base?.dept || supervisors(c)[0]?.dept || c.depts[0] || '')
  const [error, warn] = useState('')
  const steps = text.split(/\r\n?|\n/).filter((s) => s.trim())
  const number = (editBase?.version ?? 0) + 1
  function submit() {
    let next: VersionRef | undefined
    const ok = mutate(
      (team) => {
        try {
          next = saveRoutine(team, { name, dept, text }, editBase)
        } catch (e) {
          warn((e as Error).message)
          throw e
        }
      },
      '已保存 ' + dept + ' 流程 v' + number,
    )
    if (ok && next) saved(next)
  }
  return (
    <section className="ws-card ws-stack">
      <div className="ws-row">
        <ListChecks size={20} />
        <h3 className="m27-grow">{base ? '更新流程' : seed ? '确认流程草稿' : '新建部门流程'}</h3>
        {!base && !seed && (
          <button
            className="ws-btn"
            onClick={() => {
              setName(exampleRoutine.name)
              setText(exampleRoutine.text)
              warn('')
            }}
          >
            载入示例流程
          </button>
        )}
      </div>
      <div className="ws-row">
        <label className="ws-field">
          适用部门
          <select value={dept} disabled={!!base} onChange={(e) => pick(e.target.value)}>
            {c.depts.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label className="ws-field">
          流程名称
          <input
            value={name}
            maxLength={60}
            placeholder="例如，文章发布前检查"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      </div>
      <label className="ws-field">
        验收步骤 · {steps.length} / 12
        <textarea
          value={text}
          rows={6}
          placeholder={exampleRoutine.text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <p className="ws-muted">
        每行一步，每步限 120 字。请移除客户名称、原文和敏感资料，只保留可重复使用的检查方法。
        {base ? '新版本只供后续派工使用，已交付的清单保持原样。' : ''}
      </p>
      {error && (
        <p role="alert" className="ws-alert">
          {error}
        </p>
      )}
      <div className="ws-row">
        {cancel && (
          <button className="ws-btn" onClick={cancel}>
            取消编辑
          </button>
        )}
        <button
          className="ws-primary"
          disabled={!name.trim() || !steps.length || !dept}
          onClick={submit}
        >
          {base ? '保存为 v' + number : '确认保存流程'}
        </button>
      </div>
    </section>
  )
}

function NewOrder({ c, sendToTeam, r }: { r: Routine } & Pick<ModuleProps, 'c' | 'sendToTeam'>) {
  const leads = supervisors(c).filter((s) => s.dept === r.dept)
  const [lead, select] = useState(leads[0]?.id || '')
  const [goal, setGoal] = useState(suggestedGoal(r.versions.at(-1)!))
  const [name, setName] = useState('本次资料.md')
  const [text, setText] = useState('')
  const [error, warn] = useState('')
  const active = leads.find((s) => s.id === lead)
  function handoff() {
    try {
      const order = prepareOrder(c, current(r), { name, text, lead, goal })
      sendToTeam?.(order)
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <section className="ws-card ws-stack">
      <div className="ws-row">
        <FilePlus2 size={18} />
        <h3 className="m27-grow">用 v{r.versions.length} 开新单</h3>
        <button
          className="ws-btn"
          onClick={() => {
            setName(exampleMaterial.name)
            setText(exampleMaterial.text)
            warn('')
          }}
        >
          载入新材料示例
        </button>
      </div>
      <label className="ws-field">
        负责主管 · {r.dept}
        <select
          value={active?.id || ''}
          disabled={!leads.length}
          onChange={(e) => select(e.target.value)}
        >
          {!active && <option value="">请选择可用主管</option>}
          {leads.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.role}
            </option>
          ))}
        </select>
      </label>
      {!leads.length && (
        <p className="ws-alert">本部门暂无空闲主管。请在人才管理中核对岗位、分工权限与在办任务。</p>
      )}
      <label className="ws-field">
        新单目标
        <textarea rows={2} maxLength={300} value={goal} onChange={(e) => setGoal(e.target.value)} />
      </label>
      <label className="ws-field">
        本次资料名称
        <input maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="ws-field">
        本次资料 · {text.length} / 30000
        <textarea
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="粘贴新材料，保留原文换行。"
        />
      </label>
      <p className="ws-muted">
        目标根据步骤中的交付类型生成，可修改。只带入本次目标、材料、主管与流程版本。到团队协作核对成员并授权后才会执行。
      </p>
      {error && (
        <p className="ws-alert" role="alert">
          {error}
        </p>
      )}
      <button
        className="ws-primary"
        disabled={!sendToTeam || !active || !text.trim() || !goal.trim() || !name.trim()}
        onClick={handoff}
      >
        带入团队协作
        <ArrowRight size={16} />
      </button>
    </section>
  )
}

function Linked({
  r,
  c,
  mutate,
  openTask,
  taskId,
}: { r: Routine; taskId?: string } & Pick<ModuleProps, 'c' | 'mutate' | 'openTask'>) {
  const links = (c.m27?.links || []).filter((l) => l.id === r.id)
  const [selection, select] = useState(taskId || '')
  const link = links.find((l) => l.task === selection) || links[0]
  if (!link)
    return (
      <p className="m27-empty ws-muted">团队交稿后，这里会保留每一单当时的流程版本和自查进度。</p>
    )
  const tasks = new Map(c.tasks.map((t) => [t.id, t]))
  const t = tasks.get(link.task)
  if (!t) return null
  const v = r.versions[link.version - 1]
  return (
    <section className="ws-card ws-stack m27-linked">
      <div className="ws-row">
        <ClipboardCheck size={19} />
        <h3 className="m27-grow">工作单自查</h3>
        <span className="m27-pill">
          v{link.version} · 已核 {link.checked.length} / {v.steps.length}
        </span>
      </div>
      <select aria-label="关联工作单" value={link.task} onChange={(e) => select(e.target.value)}>
        {links.map((l) => {
          const item = tasks.get(l.task)!
          return (
            <option key={l.task} value={l.task}>
              v{l.version} · {item.work?.sourceName} · {stamp(item.created)} · {item.id.slice(0, 6)}
            </option>
          )
        })}
      </select>
      <div className="m27-progress" aria-hidden="true">
        <div style={{ width: (link.checked.length / v.steps.length) * 100 + '%' }} />
      </div>
      <div className="ws-row">
        <div className="m27-grow">
          <b>
            {v.name} · v{link.version}
          </b>
          <p className="ws-muted">
            {staffRecord(c, t.owner)?.name || '已离岗主管'} ·{' '}
            {t.state === 'done' ? '工作单已验收' : '工作单待验收'}
          </p>
        </div>
        <button className="ws-btn" onClick={() => openTask(t.id)}>
          查看工作单
          <ArrowRight size={16} />
        </button>
      </div>
      <details key={t.id}>
        <summary>查看本单交付正文</summary>
        <pre>{t.work?.body}</pre>
      </details>
      <div className="m27-checks">
        {v.steps.map((step, i) => (
          <label key={i} className={link.checked.includes(i) ? 'm27-checked' : ''}>
            <input
              type="checkbox"
              checked={link.checked.includes(i)}
              onChange={(e) => {
                const done = e.target.checked
                mutate((team) => checkStep(team, t.id, i, done))
              }}
            />
            <span>{step}</span>
          </label>
        ))}
      </div>
      <p className="ws-muted">自查只记录本单的核对进度。正式验收请打开工作单。</p>
    </section>
  )
}

function Details({
  r,
  props,
  edit,
  copy,
  taskId,
}: {
  r: Routine
  props: ModuleProps
  edit: () => void
  copy: () => void
  taskId?: string
}) {
  const [confirm, ask] = useState(false)
  const { c, mutate, openTask } = props
  const last = r.versions.at(-1)!
  const links = <Linked r={r} c={c} mutate={mutate} openTask={openTask} taskId={taskId} />
  return (
    <div className="ws-stack">
      {taskId && links}
      <div className={r.disabled ? '' : 'ws-grid'}>
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <span className="m27-pill">{r.dept}</span>
            <span className="ws-muted">
              v{r.versions.length} · {stamp(last.at)}
            </span>
            {r.disabled && <span className="m27-off">已停用</span>}
          </div>
          <h3>{last.name}</h3>
          <ol className="m27-steps">
            {last.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <div className="ws-row">
            {r.disabled ? (
              <button className="ws-btn" onClick={copy}>
                复制为新流程
              </button>
            ) : (
              <>
                <button className="ws-btn" onClick={edit}>
                  <Pencil size={14} />
                  编辑流程
                </button>
                <button className="ws-btn" onClick={() => ask(true)}>
                  停用流程
                </button>
              </>
            )}
          </div>
          {confirm && !r.disabled && (
            <div className="ws-stack m27-warn">
              <p>停用后无法再用这套流程派工，历史订单仍可自查。可复制后另存为新流程。</p>
              <div className="ws-row">
                <button className="ws-btn" onClick={() => ask(false)}>
                  暂不停用
                </button>
                <button
                  className="ws-primary"
                  onClick={() => {
                    if (mutate((team) => disableRoutine(team, current(r)), '已停用流程')) ask(false)
                  }}
                >
                  确认停用
                </button>
              </div>
            </div>
          )}
          {r.versions.length > 1 && (
            <details>
              <summary>历史版本 · {r.versions.length - 1}</summary>
              {r.versions
                .slice(0, -1)
                .reverse()
                .map((v, i) => (
                  <article className="m27-history" key={v.at + '-' + i}>
                    <b>
                      v{r.versions.length - 1 - i} · {v.name}
                    </b>
                    <p className="ws-muted">{stamp(v.at)}</p>
                    <ol>
                      {v.steps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                  </article>
                ))}
            </details>
          )}
        </section>
        {!r.disabled && (
          <NewOrder key={r.versions.length} c={c} sendToTeam={props.sendToTeam} r={r} />
        )}
      </div>
      {!taskId && links}
    </div>
  )
}

export default function M27Panel(props: ModuleProps) {
  const { c, seed, mutate } = props
  const rows = c.m27?.routines || []
  const request = seed?.name === '任务编号'
  const link = request ? c.m27?.links.find((l) => l.task === seed.text) : undefined
  const [chosen, pick] = useState(link?.id || rows[0]?.id || '')
  const [mode, setMode] = useState<'read' | 'create' | 'update' | 'copy'>(
    seed && !request ? 'create' : rows.length ? 'read' : 'create',
  )
  const [fromSeed, keepSeed] = useState(!!seed && !request)
  const r = rows.find((v) => v.id === chosen)
  const editing = mode !== 'read'
  const last = r?.versions.at(-1)
  const taskId = link?.id === chosen ? link?.task : undefined
  function select(id: string) {
    pick(id)
    setMode('read')
    keepSeed(false)
  }
  return (
    <div className="m27 ws-stack">
      <div className="ws-row m27-head">
        <div className="m27-grow">
          <b>部门验收清单</b>
          <p>将复盘经验存成可复用的步骤，给每张新单保留当时的版本。</p>
        </div>
        {rows.length > 0 && !editing && (
          <button
            className="ws-btn"
            onClick={() => {
              keepSeed(false)
              setMode('create')
            }}
          >
            <Plus size={16} />
            新建流程
          </button>
        )}
      </div>
      {request && !link && (
        <p role="alert" className="ws-alert">
          这张工作单未关联部门流程。
        </p>
      )}
      {!c.depts.length ? (
        <section className="ws-card">公司暂无部门。请先从员工面板新建部门，再来保存流程。</section>
      ) : editing ? (
        <Editor
          key={mode}
          c={c}
          mutate={mutate}
          seed={
            fromSeed
              ? seed
              : mode === 'copy' && last
                ? { name: last.name.slice(0, 56) + ' · 新', text: last.steps.join('\n') }
                : undefined
          }
          base={mode === 'update' ? r : undefined}
          cancel={r ? () => select(r.id) : undefined}
          saved={(ref) => select(ref.id)}
        />
      ) : (
        r && (
          <>
            <label className="ws-field">
              选择流程
              <select value={r.id} onChange={(e) => select(e.target.value)}>
                {rows.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.dept} · {item.versions.at(-1)?.name} · v{item.versions.length}
                    {item.disabled ? ' · 已停用' : ''}
                  </option>
                ))}
              </select>
            </label>
            <Details
              key={r.id}
              r={r}
              props={props}
              taskId={taskId}
              edit={() => setMode('update')}
              copy={() => setMode('copy')}
            />
          </>
        )
      )}
    </div>
  )
}
