import { useMemo, useState } from 'react'
import { ArrowRight, Check, CircleCheck, FileDiff, PencilLine, RotateCcw } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { compareLines } from '../../../../shared/domain/projects/diff'
import {
  activeProject,
  approved,
  editProject,
  kinds,
  latest,
  limits,
  runningSteps,
  type DeliveryProject,
  type Step,
  type Version,
} from '../../../../shared/domain/projects/deliveryProject'
import {
  approveStep,
  approvalBlockers,
  approvalEvidence,
  approvalImpact,
  nextApproval,
  approvalPhases,
  returnStep,
  reviseStep,
} from '../application/approval'

const engines = { local: '本机规则', model: '模型', manual: '人工修订' }
const when = (ms: number) => new Date(ms).toLocaleString('zh-CN', { hour12: false })
type ReviewProps = { ops: ModuleProps; p: DeliveryProject }
const pageSize = 80

function Delta({ before, after }: { before: string; after: string }) {
  const [count, more] = useState(pageSize)
  const rows = useMemo(() => compareLines(before, after), [before, after])
  const plus = rows.filter((r) => r.kind === 'add').length
  const minus = rows.filter((r) => r.kind === 'remove').length
  if (!plus && !minus) return <p className="ws-muted">两个版本正文一致。</p>
  return (
    <>
      <p className="ws-muted">
        新增 {plus} 行 · 删除 {minus} 行。左列为原行号，右列为新行号。
      </p>
      <div className="changes" aria-label="逐行版本对比" tabIndex={0}>
        {rows.slice(0, count).map((row, i) => (
          <div className={'delta ' + row.kind} key={i}>
            <span>{row.left}</span>
            <span>{row.right}</span>
            <b>{row.kind === 'add' ? '+' : row.kind === 'remove' ? '−' : ''}</b>
            <div>{row.value}</div>
          </div>
        ))}
        {rows.length > count && (
          <button className="ws-btn" onClick={() => more(count + pageSize)}>
            继续查看差异
          </button>
        )}
      </div>
    </>
  )
}

function Comparison({ versions, v }: { versions: Version[]; v: Version }) {
  const [base, pick] = useState(v.number === 1 ? 2 : v.number - 1)
  return (
    <div className="m65-stack">
      <label className="ws-row">
        对比基准
        <select aria-label="对比基准" value={base} onChange={(e) => pick(Number(e.target.value))}>
          {versions
            .filter((other) => other.number !== v.number)
            .map((other) => (
              <option key={other.number} value={other.number}>
                V{other.number} · {engines[other.engine]}
              </option>
            ))}
        </select>
        <ArrowRight size={14} /> V{v.number}
      </label>
      <Delta key={base} before={versions[base - 1].body} after={v.body} />
    </div>
  )
}

function Material({ p, step, v }: { p: DeliveryProject; step: Step; v: Version }) {
  const { lines, cited, missing } = approvalEvidence(p.source, v.body)
  const [all, expand] = useState(!cited.length)
  const [count, show] = useState(pageSize)
  const selected = all ? lines.slice(0, count).map((_, i) => i + 1) : cited
  return (
    <div className="m65-stack">
      <div className="ws-row">
        <strong>原文引用 · {cited.length} 行</strong>
        {cited.length > 0 && (
          <button className="ws-btn" onClick={() => expand(!all)}>
            {all ? '仅看引用行' : '展开全部原文'}
          </button>
        )}
      </div>
      <p className="ws-muted">
        {cited.length
          ? '高亮行来自正文行号，请人工核对表述和原意。'
          : '正文没有可定位的行号，请对照完整资料。'}
      </p>
      {missing.length > 0 && (
        <p className="m65-warn">找不到有效原文的行号有 {missing.join('、')}。</p>
      )}
      <div className="m65-lines" aria-label="原文逐行核对" tabIndex={0}>
        {selected.map((n) => (
          <div key={n} data-cited={cited.includes(n)}>
            <span>{n}</span>
            <span>{lines[n - 1] || ' '}</span>
          </div>
        ))}
        {all && count < lines.length && (
          <button className="ws-btn" onClick={() => show(count + pageSize)}>
            继续查看原文
          </button>
        )}
      </div>
      {step.deps.map((dep) => {
        const input = p.states[dep].versions.find((x) => x.number === v.inputs[dep])
        return (
          <details key={dep}>
            <summary>
              引用稿 · {p.steps.find((item) => item.id === dep)?.title} V{input?.number}
            </summary>
            <pre className="m65-page">{input?.body}</pre>
          </details>
        )
      })}
    </div>
  )
}

type Mode = 'approve' | 'return' | 'edit'
const labels = { approve: '批准此版本', return: '确认退回', edit: '保存新版本' }
const confirms = { approve: '确认本次审批', return: '确认本次退回', edit: '确认保存新版本' }
type ReaderProps = ReviewProps & {
  step: Step
  v: Version
  focus: (id: string) => void
  dirty: boolean
  lock: (value: boolean) => void
}
function Decision({ ops, p, step, v, focus, lock, dirty }: ReaderProps) {
  const id = step.id
  const { phase } = p.states[id]
  const [mode, setMode] = useState<Mode>('approve')
  const [checked, confirm] = useState(false)
  const [error, warn] = useState('')
  const [body, write] = useState(v.body)
  const [note, say] = useState('')
  const impacted = approvalImpact(p, id)
  const waiting = approvalBlockers(p, step, v)
  const unresolved = approvalEvidence(p.source, v.body).missing
  const locked = waiting.length > 0 || unresolved.length > 0
  const permitted =
    mode === 'approve'
      ? phase === 'review' && !locked
      : mode === 'return'
        ? !!note.trim()
        : !!body.trim() && body.trim() !== v.body.trim()
  const canEdit = v.number < limits.versions
  function switchMode(to: Mode) {
    confirm(false)
    lock(false)
    setMode(to)
    warn('')
    write(v.body)
    say('')
  }
  function save() {
    if (!checked || !permitted) return
    confirm(false)
    let next = ''
    try {
      if (ops.canWrite && !ops.canWrite()) throw Error('存档已变化，请刷新后重试。')
      const saved = ops.mutate(
        (c) => {
          if (c.id !== ops.c.id) throw Error('当前公司已切换，请重新核对。')
          const project = editProject(c, p, (draft) => {
            if (mode === 'approve') approveStep(draft, id, v.number, checked)
            else if (mode === 'return') returnStep(draft, id, v.number, note, checked)
            else reviseStep(draft, id, v.number, body, checked)
          })
          if (mode === 'approve') next = nextApproval(project)?.id ?? ''
        },
        mode === 'approve'
          ? '已批准 V' + v.number
          : mode === 'return'
            ? '已退回，意见已保存。'
            : '已保存新版本，请重新审批。',
      )
      if (!saved) throw Error('操作未保存，请核对项目版本与可用空间。')
      lock(false)
      if (next) focus(next)
    } catch (err) {
      warn(err instanceof Error ? err.message : '保存失败，请重新核对。')
    }
  }
  if (runningSteps(p).size)
    return <p className="m65-warn">项目仍在执行，请等待执行结束后再审批。</p>
  if (!['review', 'approved', 'returned'].includes(phase))
    return <p className="m65-warn">这份稿件仅供回看。请返回并行执行，重新生成当前任务。</p>
  return (
    <div className="m65-stack m65-decide" data-unsaved={dirty}>
      {mode === 'approve' ? (
        <>
          {phase === 'review' && waiting.length > 0 && (
            <p className="m65-warn">请先审批依赖稿件。若引用的版本已过期，需重新执行当前任务。</p>
          )}
          {phase === 'review' && unresolved.length > 0 && (
            <p className="m65-warn">
              原文第 {unresolved.join('、')} 行为空或越界，请修订引用后再批准。
            </p>
          )}
          {phase === 'returned' && (
            <p className="ws-muted">可返回并行执行处理退回意见，也可人工修订后再次审批。</p>
          )}
          {phase === 'approved' && (
            <p className="m65-ok">
              <CircleCheck size={16} /> 已批准《{step.title}》V{v.number}
            </p>
          )}
        </>
      ) : (
        <>
          {mode === 'edit' ? (
            <>
              <label className="ws-field">
                修订正文 · V{v.number} → V{v.number + 1}
                <textarea
                  aria-label="修订正文"
                  rows={7}
                  maxLength={limits.body}
                  value={body}
                  onChange={(e) => {
                    lock(e.target.value !== v.body)
                    write(e.target.value)
                    confirm(false)
                  }}
                />
              </label>
              <Delta before={v.body} after={body.trim()} />
            </>
          ) : (
            <label className="ws-field">
              退回意见 · {note.length} / {limits.note}
              <textarea
                aria-label="退回意见"
                placeholder="具体说明需要补充的依据或修改的内容"
                maxLength={limits.note}
                value={note}
                onChange={(e) => {
                  lock(!!e.target.value)
                  say(e.target.value)
                  confirm(false)
                }}
              />
            </label>
          )}
          <div className="m65-warn" role="status">
            <p>
              {mode === 'return' ? '退回后需提交新稿。' : '保存后新版本需重新审批。'}
              {impacted.length
                ? '以下 ' + impacted.length + ' 项需重跑并重新审批。'
                : '没有其他已交稿任务需要重跑。'}
            </p>
            {impacted.length > 0 && (
              <ul>
                {impacted.map((s) => (
                  <li key={s.id}>
                    {s.title} V{latest(p, s.id)?.number} · {approvalPhases[p.states[s.id].phase]}
                  </li>
                ))}
              </ul>
            )}
            {approved(p) && <p>项目将暂停打包。已下载的文件不会改变。</p>}
          </div>
        </>
      )}
      {!canEdit && (
        <p className="m65-warn">
          当前任务已达到 {limits.versions} 版上限。若需修改，请在项目排期复制为新项目。
        </p>
      )}
      {(mode !== 'approve' || phase === 'review') && (
        <label>
          <input
            type="checkbox"
            aria-label={confirms[mode]}
            checked={checked}
            disabled={!permitted}
            onChange={(e) => confirm(e.target.checked)}
          />
          {mode === 'approve'
            ? '我已核对并同意批准'
            : mode === 'return'
              ? '我已核对影响范围，同意退回'
              : '我已核对影响范围，同意更新'}
          《{step.title}》V{v.number}
        </label>
      )}
      {error && (
        <p role="alert" className="m65-warn">
          {error}
        </p>
      )}
      <div className="ws-row">
        {(mode !== 'approve' || phase === 'review') && (
          <button className="ws-primary" disabled={!checked || !permitted} onClick={save}>
            {mode === 'approve' && <Check size={15} />}
            {labels[mode]}
          </button>
        )}
        {mode === 'approve' ? (
          <>
            {phase !== 'returned' && (
              <button className="ws-btn" onClick={() => switchMode('return')}>
                <RotateCcw size={14} />
                退回修改
              </button>
            )}
            <button className="ws-btn" disabled={!canEdit} onClick={() => switchMode('edit')}>
              <PencilLine size={14} />
              编辑新版本
            </button>
          </>
        ) : (
          <button className="ws-btn" onClick={() => switchMode('approve')}>
            取消{mode === 'return' ? '退回' : '编辑'}
          </button>
        )}
      </div>
    </div>
  )
}

function Reader({ ops, p, step, focus, lock, dirty }: Omit<ReaderProps, 'v'>) {
  const { versions, phase, note } = p.states[step.id]
  const [index, pick] = useState(versions.length)
  const [tab, view] = useState('版本正文')
  const version = versions[index - 1]
  const current = versions.length === index
  const trail = p.events.filter(
    (e) =>
      e.step === step.id && e.version === index && (e.type === 'return' || e.type === 'approve'),
  )
  return (
    <article className="ws-card m65-stack" aria-label="审批稿件">
      <div className="ws-row">
        <h3>{step.title}</h3>
        <span className="m65-tag" data-phase={current ? phase : undefined}>
          {current ? approvalPhases[phase] : '历史稿'}
        </span>
        {version && (
          <select
            aria-label="查看稿件版本"
            disabled={dirty}
            value={index}
            onChange={(e) => {
              pick(Number(e.target.value))
              view('版本正文')
            }}
          >
            {versions
              .slice()
              .reverse()
              .map((v) => (
                <option key={v.number} value={v.number}>
                  V{v.number} · {engines[v.engine]}
                  {v.number === versions.length ? ' · 最新' : ''}
                </option>
              ))}
          </select>
        )}
      </div>
      <p className="ws-muted">
        {p.names[step.owner]} · {kinds[step.kind]} {version && ' · ' + when(version.at)}
      </p>
      <p>{step.prompt}</p>
      {step.deps.length > 0 && (
        <div className="ws-row m65-deps">
          <span>依赖</span>
          {step.deps.map((dep) => {
            const parent = p.steps.find((item) => item.id === dep)!
            const n = version?.inputs[dep]
            return (
              <button key={dep} className="ws-btn" disabled={dirty} onClick={() => focus(dep)}>
                {parent.title}
                {n ? ' V' + n : ''} ·{' '}
                {n && latest(p, dep)?.number !== n ? '版本已更新' : approvalPhases[p.states[dep].phase]}
              </button>
            )
          })}
        </div>
      )}
      {current && note && (
        <p className="m65-warn">
          {phase === 'returned' ? '退回意见 · ' : ''}
          {note}
        </p>
      )}
      {version ? (
        <>
          <div className="ws-row m65-tabs">
            {['版本正文', '原文依据', ...(versions.length > 1 ? ['逐行对比'] : [])].map((item) => (
              <button key={item} aria-pressed={tab === item} onClick={() => view(item)}>
                {item === '逐行对比' && <FileDiff size={15} />}
                {item}
              </button>
            ))}
          </div>
          {tab === '版本正文' ? (
            <pre className="m65-page" aria-label="版本正文" tabIndex={0}>
              {version.body}
            </pre>
          ) : tab === '原文依据' ? (
            <Material p={p} step={step} v={version} />
          ) : (
            <Comparison versions={versions} v={version} />
          )}
          {trail.length > 0 && (
            <details>
              <summary>
                V{version.number} 审批记录 · {trail.length}
              </summary>
              {trail.map((e, i) => (
                <p className="ws-muted" key={i}>
                  {when(e.at)} · {e.type === 'approve' ? '批准' : '退回'} {e.note}
                </p>
              ))}
            </details>
          )}
          {current ? (
            <Decision
              p={p}
              step={step}
              v={version}
              focus={focus}
              ops={ops}
              dirty={dirty}
              lock={lock}
            />
          ) : (
            <div className="ws-row">
              <span>历史稿仅供查阅。</span>
              <button
                className="ws-btn"
                onClick={() => {
                  pick(versions.length)
                  view('版本正文')
                }}
              >
                回到最新版
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="ws-muted">暂无可审批的稿件。请先在并行执行中完成此任务。</p>
      )}
    </article>
  )
}

function Queue({ p, ops }: ReviewProps) {
  const [editing, mark] = useState<number>()
  const dirty = editing === p.rev
  const [selected, focus] = useState(() => nextApproval(p)?.id ?? p.steps[0].id)
  const step = p.steps.find((s) => s.id === selected) ?? p.steps[0]
  const done = p.steps.filter((s) => p.states[s.id].phase === 'approved').length
  const ready = approved(p)
  return (
    <div className="m65 ws-stack">
      <section className="ws-card m65-stack">
        <div className="ws-row">
          <h3>{p.title}</h3>
          <span className="m65-count" role="status">
            已批准 {done} / {p.steps.length}
          </span>
          <button className="ws-btn" disabled={dirty} onClick={() => ops.navigate?.(64)}>
            返回并行执行
          </button>
          <button
            className="ws-primary"
            disabled={!ready || dirty}
            onClick={() => ops.navigate?.(66)}
          >
            前往交付打包 <ArrowRight size={15} />
          </button>
        </div>
        <p className="ws-muted">
          {dirty
            ? '请保存或取消本次修改后再切换。离开页面会丢失未保存的内容。'
            : ready
              ? '所有任务的当前版本均已批准。可预览交付文件，打包前仍需确认。'
              : p.goal}
        </p>
      </section>
      <div className="m65-layout">
        <section className="m65-list" aria-label="项目审批队列">
          {p.steps.map((s, i) => {
            const state = p.states[s.id],
              v = latest(p, s.id)
            return (
              <button
                key={s.id}
                aria-label={'审阅 ' + s.title}
                aria-pressed={s.id === step.id}
                disabled={dirty && s.id !== step.id}
                onClick={() => focus(s.id)}
              >
                <span>
                  {state.phase === 'approved' ? (
                    <CircleCheck size={16} />
                  ) : (
                    String(i + 1).padStart(2, '0')
                  )}
                </span>
                <span>
                  <strong>{s.title}</strong>
                  <small>
                    {state.phase === 'review' && v && approvalBlockers(p, s, v).length
                      ? '等待依赖'
                      : approvalPhases[state.phase]}
                    {v ? ' · V' + v.number : ''}
                  </small>
                </span>
              </button>
            )
          })}
        </section>
        <Reader
          key={JSON.stringify([step.id, p.rev])}
          p={p}
          step={step}
          ops={ops}
          focus={focus}
          dirty={dirty}
          lock={(value) => mark(value ? p.rev : undefined)}
        />
      </div>
    </div>
  )
}

export default function M65Panel(ops: ModuleProps) {
  const p = activeProject(ops.c)
  if (!p)
    return (
      <section className="ws-card ws-stack">
        <h3>还没有交付项目</h3>
        <p className="ws-muted">先安排任务和执行人，再按版本核对成果。</p>
        <div>
          <button className="ws-primary" onClick={() => ops.navigate?.(63)}>
            前往项目排期
          </button>
        </div>
      </section>
    )
  return <Queue key={JSON.stringify([ops.c.id, p.id])} ops={ops} p={p} />
}
