import { useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CalendarClock,
  Check,
  Copy,
  Plus,
  Save,
  Trash2,
} from 'lucide-react'
import {
  activeProject,
  kinds,
  limits,
  savePlan,
  validatePlan,
  type DeliveryProject,
  type Plan,
  type Step,
} from '../../../../shared/domain/projects/deliveryProject'
import {
  blank63,
  draft63,
  example63,
  localTime63,
  locked63,
  nextStep63,
  parseTime63,
  schedule63,
  seed63,
  status63,
  withoutStep63,
  type Schedule63,
} from '../application/scheduling'
import type { Company } from '../../../../shared/domain/office/model'
import type { ModuleProps } from '../../platform/application/workspace'

function displayTime(at: number) {
  return localTime63(at).replace('T', ' ').slice(5)
}

function title63(s: Step) {
  return s.title.trim() || '未命名任务'
}

function preview63(steps: Step[], limit: number): { schedule?: Schedule63; error?: string } {
  try {
    return { schedule: schedule63(steps, limit) }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

function people63(c: Company, steps: Step[]) {
  const assigned = new Set(steps.map((s) => s.owner))
  const team = c.staff
    .filter((s) => !c.m17?.suspended.includes(s.id))
    .map((s) => ({ ...status63(c, s), id: s.id, name: s.name, role: s.role }))
  const roster = team.filter((s) => assigned.has(s.id))
  const alerts: string[] = []
  const busy = roster.filter((s) => s.busy)
  if (busy.length)
    alerts.push(
      busy.map((s) => s.name).join('、') +
        ' 当前忙碌。预计工期未计入其他工作，请在执行前确认空闲。',
    )
  const restricted = roster.filter((s) => !s.canExtract)
  if (restricted.length)
    alerts.push(restricted.map((s) => s.name).join('、') + ' 未开启私聊摘录，无法参加本地执行。')
  return { team, alerts }
}

function issue63(c: Company, plan: Plan, base?: DeliveryProject) {
  if (!base && (c.portfolio?.projects.length ?? 0) >= limits.projects)
    return '已达到项目上限，请先整理已保存的项目。'
  if (!Number.isFinite(plan.due) || plan.due <= Date.now()) return '请选择将来的截止时间。'
  if (!plan.title.trim() || !plan.goal.trim() || !plan.source.trim())
    return '请填写项目名称、目标和资料。'
  const incomplete = plan.steps.findIndex((s) => !s.title.trim() || !s.prompt.trim())
  if (incomplete >= 0) return '请填写任务 ' + (incomplete + 1) + ' 的标题和要求。'
  try {
    validatePlan(c, plan)
  } catch (e) {
    return (e as Error).message || '排期无效。'
  }
  return ''
}

export default function M63Panel(props: ModuleProps) {
  return (
    <Planner
      key={JSON.stringify([props.c.id, props.seed?.name, props.seed?.text, props.seed?.goal])}
      {...props}
    />
  )
}

function Planner({ c, seed, mutate, navigate, canWrite }: ModuleProps) {
  const current = activeProject(c)
  const [base, remember] = useState<DeliveryProject | undefined>(seed ? undefined : current)
  const [plan, setPlan] = useState<Plan>(() =>
    seed ? seed63(c, seed) : base ? draft63(base) : blank63(c),
  )
  const [selection, select] = useState(plan.steps[0].id)
  const [limit, setLimit] = useState(3)
  const [dirty, mark] = useState(!!seed)
  const [problem, warn] = useState('')
  const [pending, ask] = useState<'remove' | 'example' | 'reset'>()
  const locked = !!base && locked63(base)
  const changed = !!base && (base.id !== current?.id || base.rev !== current.rev)
  const selected = plan.steps.find((s) => s.id === selection) ?? plan.steps[0]
  const idx = plan.steps.indexOf(selected)
  const { schedule, error } = preview63(plan.steps, limit)
  const { team, alerts } = people63(c, plan.steps)
  const activeSlot = schedule?.slots.find((s) => s.id === selected.id)
  const prior = plan.steps.find((s) => s.id === activeSlot?.waitingFor)
  const isSaved = !!base && !dirty && !changed
  const issue = changed
    ? '项目版本已变化，请重新选择项目查看最新内容。'
    : locked
      ? ''
      : !team.length
        ? '公司还没有在岗员工，请先招聘员工。'
        : error || issue63(c, plan, base)
  const anchor = locked && base ? base.created : Date.now()
  const end = Math.ceil(anchor / 60_000) * 60_000 + (schedule?.minutes ?? 0) * 60_000
  const delay = Math.ceil((end - plan.due) / 60_000)
  function switchStep(id: string) {
    select(id)
    ask(undefined)
  }
  function update(changes: Partial<Plan>) {
    if (locked) return
    setPlan({ ...plan, ...changes })
    mark(true)
    ask(undefined)
    warn('')
  }
  function change(fields: Partial<Step>) {
    update({ steps: plan.steps.map((s) => (s.id === selected.id ? { ...s, ...fields } : s)) })
  }
  function add() {
    if (plan.steps.length >= limits.steps) return
    const step = nextStep63(c, plan.steps)
    update({ steps: [...plan.steps, step] })
    switchStep(step.id)
  }
  function move(direction: -1 | 1) {
    const steps = plan.steps.slice()
    steps.splice(idx, 1)
    steps.splice(idx + direction, 0, selected)
    update({ steps })
  }
  function replace(next: Plan, original?: DeliveryProject) {
    setPlan(next)
    remember(original)
    mark(!original)
    switchStep(next.steps[0].id)
    setLimit(3)
    warn('')
  }
  function copy() {
    const suffix = ' · 副本'
    const title = plan.title.slice(0, limits.title - suffix.length).replace(/[\ud800-\udbff]$/, '')
    replace({ ...draft63(plan), title: title + suffix, due: blank63(c).due })
  }
  function confirm() {
    if (pending === 'example') replace(example63(c))
    if (pending === 'reset' && base) replace(draft63(base), base)
    if (pending === 'remove') {
      const steps = withoutStep63(plan.steps, selected.id)
      update({ steps })
      switchStep(steps[Math.min(idx, steps.length - 1)].id)
    }
  }
  function save() {
    if (issue || isSaved || locked || pending) return
    if (canWrite && !canWrite()) return warn('当前存档已过期，请先核对本地版本。')
    let result: DeliveryProject | undefined
    let message = ''
    const ok = mutate((team) => {
      try {
        if (team.id !== c.id) throw Error('公司已切换，请重新核对。')
        const now = Date.now()
        if (plan.due <= now) throw Error('截止时间已到，请重新选择。')
        result = savePlan(team, draft63(plan), base, now)
      } catch (e) {
        message = (e as Error).message
        throw e
      }
    }, '排期已保存，请到并行执行核对授权。')
    if (!ok || !result) return warn(message || '保存失败，草稿已保留。请核对存档和项目版本。')
    remember(result)
    setPlan(draft63(result))
    warn('')
    mark(false)
  }

  return (
    <div className="m63 ws-stack" data-unsaved={dirty ? 'true' : undefined}>
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <h3>
            <CalendarClock size={18} />
            项目计划
          </h3>
          <span className="m63-badge">
            {locked
              ? '执行后只读'
              : isSaved
                ? '已保存'
                : base
                  ? '有未保存的修改'
                  : current
                    ? '新项目 · 另存'
                    : '新项目'}
          </span>
          <button
            className="ws-btn m63-push"
            onClick={() => (dirty ? ask('example') : replace(example63(c)))}
          >
            <BookOpen size={15} />
            载入读书会示例
          </button>
          {base && isSaved && (
            <button className="ws-btn" onClick={copy}>
              <Copy size={15} />
              复制为新项目
            </button>
          )}
          {base && dirty && (
            <button className="ws-btn" onClick={() => ask('reset')}>
              撤销修改
            </button>
          )}
        </div>
        {!base && current && (
          <p className="ws-muted">
            保存后将新增独立项目。原项目「{current.title}」及其交稿保持不变。
          </p>
        )}
        {pending && pending !== 'remove' && (
          <Confirmation
            confirm={confirm}
            cancel={() => ask(undefined)}
            text={
              pending === 'example'
                ? '载入示例会放弃当前未保存的修改。'
                : '恢复上次保存的排期，放弃当前修改。'
            }
          />
        )}
        <div className="m63-top">
          <label className="ws-field">
            项目名称
            <input
              aria-label="项目名称"
              value={plan.title}
              maxLength={limits.title}
              placeholder="为这次交付命名"
              disabled={locked}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <label className="ws-field">
            截止时间 · 本机时间
            <input
              aria-label="截止时间"
              value={localTime63(plan.due)}
              type="datetime-local"
              disabled={locked}
              onChange={(e) => update({ due: parseTime63(e.target.value) })}
            />
          </label>
        </div>
        <div className="m63-inputs">
          <label className="ws-field">
            项目目标
            <textarea
              aria-label="项目目标"
              maxLength={limits.goal}
              value={plan.goal}
              disabled={locked}
              placeholder="谁来验收，最终需要什么成果？"
              onChange={(e) => update({ goal: e.target.value })}
            />
          </label>
          <label className="ws-field">
            <span>
              项目资料{' '}
              <small>
                {plan.source.length.toLocaleString()} / {limits.source.toLocaleString()}
              </small>
            </span>
            <textarea
              aria-label="项目资料"
              maxLength={limits.source}
              value={plan.source}
              disabled={locked}
              placeholder="粘贴原文，保留分行以便核对出处。"
              onChange={(e) => update({ source: e.target.value })}
            />
          </label>
        </div>
      </section>
      <section className="ws-card ws-stack">
        <div className="ws-row">
          <h3>任务排期</h3>
          <span className="ws-muted">
            {plan.steps.length} / {limits.steps} 项
          </span>
          <label className="m63-limit m63-push">
            试算并行人数
            <select
              aria-label="试算并行人数"
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n} 人
                </option>
              ))}
            </select>
          </label>
          {!locked && (
            <button className="ws-btn" disabled={plan.steps.length >= limits.steps} onClick={add}>
              <Plus size={15} />
              添加任务
            </button>
          )}
        </div>
        {schedule && (
          <div className="m63-overview" aria-label="排期概览">
            <span>
              预计工期<strong>{schedule.minutes} 分钟</strong>
            </span>
            <span>
              总投入<strong>{schedule.effort} 人分钟</strong>
            </span>
            <span>
              并行峰值<strong>{schedule.peak} 人</strong>
            </span>
            <span>
              预计完成<strong>{displayTime(end)}</strong>
            </span>
          </div>
        )}
        {schedule && delay > 0 && (
          <p className="m63-warning">预计超期 {delay} 分钟。请检查关键任务、分工或截止时间。</p>
        )}
        <div className="m63-work">
          <div>
            <div className="m63-key">
              <span>
                <i />
                关键任务
              </span>
              <span>
                <i />
                有调整余量
              </span>
            </div>
            <div className="m63-table" role="group" aria-label="任务时间图">
              {plan.steps.map((s, i) => {
                const slot = schedule?.slots.find((v) => v.id === s.id)
                const person = team.find((v) => v.id === s.owner)
                return (
                  <button
                    key={s.id}
                    className="m63-task"
                    aria-label={'选择任务 ' + (i + 1) + ' ' + title63(s)}
                    aria-pressed={s.id === selected.id}
                    aria-describedby={'m63-summary-' + i}
                    onClick={() => switchStep(s.id)}
                  >
                    <span className="m63-order">{i + 1}</span>
                    <span className="m63-caption">
                      <strong>{title63(s)}</strong>
                      <small>
                        {person?.name ?? base?.names[s.owner] ?? '待分配'}
                        {person?.busy ? ' · 忙碌' : ''}
                      </small>
                    </span>
                    {schedule && slot ? (
                      <span className="m63-axis" id={'m63-summary-' + i}>
                        <span className="m63-track">
                          <i
                            data-critical={slot.critical}
                            style={{
                              left: (100 * slot.start) / schedule.minutes + '%',
                              width: (100 * (slot.end - slot.start)) / schedule.minutes + '%',
                            }}
                          />
                        </span>
                        <small>
                          {slot.critical ? '关键 · ' : ''}
                          {slot.start}–{slot.end} 分钟
                        </small>
                      </span>
                    ) : (
                      <small id={'m63-summary-' + i}>待调整</small>
                    )}
                  </button>
                )
              })}
            </div>
            <p className="ws-muted">
              点选任务查看详情。深绿条为关键路径上的任务，就绪时按列表顺序分配，同一人依次执行。
            </p>
            {schedule?.slots.some((s) => s.waitingFor) && (
              <p className="m63-waits">
                {schedule.slots.filter((s) => s.waitingFor).length} 项因人员或并行人数限制需要等待。
              </p>
            )}
          </div>
          <div className="m63-editor">
            <div className="ws-row">
              <b>任务 {idx + 1}</b>
              {!locked && (
                <>
                  <button
                    className="m63-push ws-btn"
                    aria-label="上移任务"
                    title="上移任务"
                    onClick={() => move(-1)}
                    disabled={idx === 0}
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    className="ws-btn"
                    aria-label="下移任务"
                    title="下移任务"
                    onClick={() => move(1)}
                    disabled={idx === plan.steps.length - 1}
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    className="ws-btn m63-remove"
                    disabled={plan.steps.length === 1}
                    onClick={() => ask('remove')}
                  >
                    <Trash2 size={14} />
                    删除任务
                  </button>
                </>
              )}
            </div>
            {pending === 'remove' && (
              <Confirmation
                confirm={confirm}
                cancel={() => ask(undefined)}
                text={'删除「' + title63(selected) + '」并移除其他任务对它的依赖？'}
              />
            )}
            <label className="ws-field">
              任务标题
              <input
                aria-label="任务标题"
                maxLength={limits.title}
                value={selected.title}
                disabled={locked}
                placeholder="例如，核对活动信息"
                onChange={(e) => change({ title: e.target.value })}
              />
            </label>
            <label className="ws-field">
              执行人
              <select
                aria-label="执行人"
                value={selected.owner}
                disabled={locked}
                onChange={(e) => change({ owner: e.target.value })}
              >
                {!team.some((s) => s.id === selected.owner) && (
                  <option value={selected.owner} disabled>
                    {base?.names[selected.owner]
                      ? base.names[selected.owner] + ' · 已离岗'
                      : '请选择在岗员工'}
                  </option>
                )}
                {team.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.role} · {s.busy ? '忙碌' : '空闲'}
                  </option>
                ))}
              </select>
            </label>
            <div className="m63-fields">
              <label className="ws-field">
                任务类型
                <select
                  aria-label="任务类型"
                  value={selected.kind}
                  disabled={locked}
                  onChange={(e) => change({ kind: e.target.value as Step['kind'] })}
                >
                  {Object.entries(kinds).map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ws-field">
                预计分钟
                <input
                  type="number"
                  aria-label="预计分钟"
                  min="1"
                  max={limits.minutes}
                  step="1"
                  value={Number.isNaN(selected.minutes) ? '' : selected.minutes}
                  disabled={locked}
                  onChange={(e) => change({ minutes: e.target.valueAsNumber })}
                />
              </label>
            </div>
            <label className="ws-field">
              任务要求
              <textarea
                aria-label="任务要求"
                maxLength={limits.prompt}
                value={selected.prompt}
                disabled={locked}
                placeholder="说明要保留的内容和验收标准。"
                onChange={(e) => change({ prompt: e.target.value })}
              />
            </label>
            {plan.steps.length > 1 && (
              <fieldset>
                <legend>前置任务 · 可多选</legend>
                {plan.steps.map(
                  (other, i) =>
                    other !== selected && (
                      <label key={other.id}>
                        <input
                          type="checkbox"
                          aria-label={'依赖任务 ' + (i + 1)}
                          checked={selected.deps.includes(other.id)}
                          disabled={locked}
                          onChange={(e) =>
                            change({
                              deps: e.target.checked
                                ? [...selected.deps, other.id]
                                : selected.deps.filter((id) => id !== other.id),
                            })
                          }
                        />
                        {i + 1} · {title63(other)}
                      </label>
                    ),
                )}
              </fieldset>
            )}
            {activeSlot && (
              <p className="ws-muted">
                {prior &&
                  '需等待' +
                    (activeSlot.waitReason === 'owner' ? '同事完成' : '并行名额释放，前一项为') +
                    '「' +
                    title63(prior) +
                    '」。'}
                {activeSlot.critical
                  ? '关键任务，延迟会影响预计完成时间。'
                  : '按当前顺序，最多可延后 ' + activeSlot.slack + ' 分钟。'}
              </p>
            )}
          </div>
        </div>
        <p className="ws-muted">
          {locked
            ? '按项目创建时刻试算。项目已开始执行，复制后可重新排期，截止时间重设为明天 18 点。'
            : '按现在开始、连续工作试算，未计入审批时间。试算人数仅用于预估，执行时另行确认。'}
        </p>
        {!locked &&
          alerts.map((text) => (
            <p className="m63-warning" key={text}>
              {text}
            </p>
          ))}
        {(problem || issue) && (
          <p role="alert" className="m63-warning">
            {problem || issue}
          </p>
        )}
        <div className="ws-row m63-actions">
          <span className="ws-muted">
            {isSaved ? (
              <>
                <Check size={15} /> 已保存到当前公司
              </>
            ) : (
              '保存会将资料写入公司存档，尚不执行任务。'
            )}
          </span>
          {!locked && (
            <button
              className="ws-primary"
              disabled={!!issue || isSaved || !!pending}
              onClick={save}
            >
              <Save size={15} />
              保存排期
            </button>
          )}
          {isSaved && (
            <button className="ws-primary" onClick={() => navigate?.(64)}>
              前往并行执行
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      </section>
    </div>
  )
}

function Confirmation({
  text,
  confirm,
  cancel,
}: {
  text: string
  confirm: () => void
  cancel: () => void
}) {
  return (
    <div className="ws-row m63-warning" role="alert">
      <span>{text}</span>
      <button className="ws-btn" onClick={confirm}>
        确认
      </button>
      <button className="ws-btn" onClick={cancel}>
        取消
      </button>
    </div>
  )
}
