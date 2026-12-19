import { supportsEntryFeedback, type ModuleProps } from '../../platform/application/workspace'
import { goalScope, goalVersion, type GoalKind } from '../application/goalScope'
import { EntryArchive } from './EntryArchive'
import { SupervisorCard, useScope } from './SupervisorPanel'
import { relations } from '../../../../shared/domain/employees/supervision'
import { useState, useRef, type FormEvent } from 'react'
import {
  ArrowRight,
  Check,
  ClipboardList,
  FileText,
  Flag,
  Lightbulb,
  ListChecks,
  Paperclip,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  UsersRound,
} from 'lucide-react'
import type { Company, Task } from '../../../../shared/domain/office/model'
import { uid } from '../../../../shared/domain/office/journal'
import { sampleText, validateSource, limit } from '../../../../shared/domain/platform/work'
import { library, type Document } from '../../../../shared/domain/knowledge/audit'
import { allSkills, available, infer, match, missionExample, recommend } from '../../../../shared/domain/employees/plan'
import {
  member,
  methods,
  participants,
  personalities,
  skills,
  type Skill,
  type AssignmentPlan,
  type Member,
} from '../../../../shared/domain/office/people'
import type { Assignment } from './Delivery'
import Avatar from '../../office/views/Avatar'

const icons = {
  lead: Flag,
  facts: FileText,
  actions: ListChecks,
  risks: TriangleAlert,
  titles: Lightbulb,
}
const labels = { lead: '项目负责人', ...skills }
export function MissionForm({
  supervised,
  mutate,
  suggestion,
  c,
  retry,
  send,
  error,
}: {
  mutate: ModuleProps['mutate']
  supervised?: boolean
  c: Company
  suggestion?: Task
  retry?: Task
  send: (input: Assignment) => void
  error: string
}) {
  // Retrying a fixed assignment must keep its original task and authorization path.
  const canChoose = supportsEntryFeedback() && !retry
  const [fixed, setFixed] = useState(!!suggestion && c.staff.length >= 2)
  const autonomous = canChoose && !fixed
  const prev = retry?.work?.plan
  const pool = available(c)
  const [goal, setGoal] = useState(retry?.work?.prompt ?? suggestion?.work?.prompt.slice(0, 600) ?? '')
  const [doc, setDoc] = useState<Document>({ name: '', text: '' })
  const [draft, setDraft] = useState<AssignmentPlan | undefined>(() => {
    if (suggestion?.work?.auto?.decision?.parts) return recommend(c, suggestion.work.auto.decision.parts)
    if (!prev) return
    const invited = participants(prev).every((m) => pool.some((s) => s.id === m.id))
    const refresh = (m: Member) => member(pool.find((e) => e.id === m.id)!)
    return invited
      ? { lead: refresh(prev.lead), parts: prev.parts.map((p) => ({ ...p, member: refresh(p.member) })) }
      : recommend(
          c,
          prev.parts.map((p) => p.kind),
        )
  })
  const [issue, report] = useState('')
  const [loading, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // Bind consent to the entire visible scope. User edits always clear it.
  const [confirmed, authorize] = useState('')
  const scope = useScope(c, retry, reset)
  const stamp = supervised ? scope.stamp : 'manual'
  const consent = confirmed === stamp
  const ready = !autonomous && (supervised
    ? !!scope.d?.pool.length && !!goal.trim() && (!!scope.model || !!infer(goal).length)
    : !!draft?.parts.length)
  const files = library(c)
  function reset() {
    authorize('')
    report('')
  }
  function source(next: Document) {
    reset()
    setDoc(next)
  }
  function propose(next: string) {
    reset()
    setGoal(next)
    if (!supervised && !autonomous) setDraft(recommend(c, infer(next)))
  }
  function toggle(kind: Skill) {
    reset()
    const list = draft?.parts.map((x) => x.kind) ?? []
    const next = list.includes(kind) ? list.filter((x) => x !== kind) : [...list, kind]
    setDraft(recommend(c, next, draft?.lead.id))
  }
  async function attach(f?: File) {
    if (!f) return
    reset()
    wait(true)
    try {
      if (!/\.(txt|md|markdown)$/i.test(f.name) || f.size > limit * 4)
        throw Error('请用 30,000 字内的 TXT 或 Markdown 文件')
      const next = { name: f.name.slice(0, 150), text: await f.text() }
      validateSource({ ...next, id: uid() })
      source(next)
    } catch (e) {
      setDoc({ name: '', text: '' })
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  function choose(kind: Skill | 'lead', id: string) {
    if (!draft) return
    reset()
    if (kind === 'lead')
      setDraft(
        recommend(
          c,
          draft.parts.map((p) => p.kind),
          id,
        ),
      )
    else
      setDraft({
        ...draft,
        parts: draft.parts.map((p) =>
          p.kind === kind ? { kind, member: member(pool.find((e) => e.id === id)!) } : p,
        ),
      })
  }
  function row(kind: Skill | 'lead', m: Member) {
    const s = pool.find((e) => e.id === m.id)
    const reason = s && match(c, s, kind)
    const Icon = icons[kind]
    return (
      <div key={kind} className={'plan-row ' + kind}>
        <div className="plan-symbol">
          <Icon size={17} />
        </div>
        <div>
          <b>{labels[kind]}</b>
          <small>
            {m.method
              ? methods[m.method]
              : reason
                ? reason.n
                  ? '同类验收 ' + reason.n + ' 次'
                  : reason.role
                    ? '岗位匹配'
                    : reason.fits
                      ? '风格匹配'
                      : '可协作'
                : '请重新选人'}{' '}
            · {personalities[m.persona].name}
          </small>
        </div>
        {s && <Avatar look={s.look} size={29} />}
        <select
          value={m.id}
          aria-label={kind === 'lead' ? labels.lead : labels[kind] + '人选'}
          onChange={(e) => choose(kind, e.target.value)}
        >
          {pool
            .filter((v) => kind === 'lead' || v.id !== draft?.lead.id)
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
        </select>
      </div>
    )
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (autonomous) return
    if (!goal.trim()) return report('请写下团队目标')
    if (!ready) return report(supervised ? '请检查主管、目标和调度范围' : '至少选择一项分工')
    if (!doc.text.trim()) return report('请提供一份原始资料')
    if (loading || !consent) return report('请确认本次资料授权')
    send({
      ...(supervised
        ? { delegation: scope.d!, owner: scope.d!.lead.id }
        : { plan: draft!, owner: draft!.lead.id }),
      engine: supervised && scope.model ? 'model' : 'extract',
      prompt: goal.trim(),
      source: { id: uid(), text: doc.text, name: doc.name || '派工资料.txt' },
      authorized: true,
    })
  }
  const switcher = canChoose && c.staff.length >= 2 && (
    <div className="plan-options" role="group" aria-label="执行方式">
      <button type="button" aria-pressed={autonomous} disabled={loading} onClick={() => {
        if (autonomous) return
        reset()
        setFixed(false)
      }}>自主执行</button>
      <button type="button" aria-pressed={!autonomous} disabled={loading} onClick={() => {
        if (!autonomous) return
        reset()
        if (!supervised) setDraft(recommend(c, infer(goal)))
        setFixed(true)
      }}>固定分工</button>
    </div>
  )
  const inputs = (
    <div className="mission-inputs">
      <div className="line">
        <h3>要交付什么？</h3>
        <button
          className="link"
          disabled={loading}
          type="button"
          onClick={() => {
            propose(missionExample)
            source({ name: '选题会记录.md', text: sampleText })
          }}
        >
          载入示例 <ArrowRight size={15} />
        </button>
      </div>
      {supervised && retry && <small>上次授权已结束，请重新提供完整资料并核对人选。</small>}
      {suggestion && <small>已采用员工建议。原授权已结束，请重新选择资料并核对人选。</small>}
      <textarea
        aria-label="团队目标"
        rows={3}
        value={goal}
        onChange={(e) => propose(e.target.value)}
        maxLength={600}
        placeholder="比如，整理会议要点，列出分工和风险。"
      />
      <div className="line">
        <h3>参考资料</h3>
        <button
          className="link"
          disabled={loading}
          type="button"
          onClick={() => input.current?.click()}
        >
          <Paperclip />
          选择文件
        </button>
        <input
          type="file"
          ref={input}
          hidden
          accept=".md,.markdown,.txt"
          aria-label="团队附件"
          onChange={(e) => {
            attach(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      {files.length > 0 && (
        <select
          aria-label="选用公司文件"
          disabled={loading}
          value=""
          onChange={(e) => source({ ...files[Number(e.target.value)] })}
        >
          <option disabled value="">
            从文件中心选用…
          </option>
          {files.map((f, i) => (
            <option key={i} value={i}>
              {f.name}
            </option>
          ))}
        </select>
      )}
      <textarea
        aria-label="派工资料"
        disabled={loading}
        rows={6}
        value={doc.text}
        onChange={(e) => source({ name: '', text: e.target.value })}
        placeholder="粘贴原始记录，或选用一份 TXT / Markdown 文件。"
      />
      <div className="line">
        <small>{doc.name || '粘贴文本'}</small>
        <small>{doc.text.length.toLocaleString()} / 30,000{autonomous && ' · 本单最多发送 12,000 字'}</small>
      </div>
    </div>
  )
  if (autonomous)
    return (
      <section className="mission-form ws-stack">
        {switcher}
        {inputs}
        {issue && <p className="error" role="alert">{issue}</p>}
        <GoalOrder
          c={c}
          mutate={mutate}
          kind={supervised ? 'delegate' : 'mission'}
          goal={goal}
          material={doc.text}
          loading={loading}
        />
      </section>
    )
  if ((supervised && !scope.leads.length) || pool.length < 2)
    return (
      <div className="intro">
        {switcher}
        {supervised && !scope.leads.length
          ? '暂无可用主管。请到「员工」为一位空闲员工设置主管或总监职级，或为其安排直属下属，并开启「建议分工」权限。'
          : '固定分工至少需要两位空闲员工分别负责统筹和执行。请先完成当前任务，或到「员工」招聘。'}
      </div>
    )
  return (
    <form className="mission-form" onSubmit={submit}>
      {switcher}
      <small>固定分工 · {supervised ? '主管按规则或一次模型调用分配摘录。' : '按关键词推荐，由你确定分工，本地摘录并汇总。'}</small>
      <div className="mission-grid">
        {inputs}
        {supervised ? (
          <SupervisorCard c={c} scope={scope} goal={goal} retry={retry} />
        ) : (
          <section className="plan-card">
            <div className="line">
              <h3>
                <ClipboardList size={17} />
                分工预览
              </h3>
              <button className="link" type="button" onClick={() => propose(goal)}>
                <RotateCcw size={14} />
                重新推荐
              </button>
            </div>
            <div className="plan-options">
              {allSkills.map((k) => {
                const on = !!draft?.parts.some((x) => x.kind === k)
                return (
                  <button key={k} type="button" aria-pressed={on} onClick={() => toggle(k)}>
                    {on && <Check size={13} />}
                    {skills[k]}
                  </button>
                )
              })}
            </div>
            {draft && draft.parts.length > 0 ? (
              <>
                {row('lead', draft.lead)}
                {draft.parts.map((p) => row(p.kind, p.member))}
                <p>{draft.lead.name} 分发摘录，收齐后汇总一份 Markdown。缺少依据时会暂停并向你求助。</p>
              </>
            ) : (
              <div className="plan-empty">
                <UsersRound size={28} />
                <strong>{goal ? '请选择要交付的内容' : '输入目标，自动推荐团队'}</strong>
                <p>
                  {goal
                    ? '没有识别到支持的任务。点上方选项手动添加。'
                    : '按目标关键词拆解，再根据岗位、风格和已验收记录推荐空闲员工。可手动调整。'}
                </p>
              </div>
            )}
          </section>
        )}
      </div>
      <div className="plan-confirm">
        <label className="grant">
          <input
            type="checkbox"
            checked={consent}
            disabled={loading || !ready}
            onChange={(e) => authorize(e.target.checked ? stamp : '')}
          />
          <span>
            {supervised
              ? '授权主管读取资料并在勾选范围内派工。成员只收各自的摘录。'
              : '授权负责人读取原文，成员只接收各自的摘录。'}
            <small>
              <ShieldCheck size={14} />
              {supervised && scope.model
                ? '同意发送上述分工信息 · 最多调用主管模型 1 次'
                : '本地 Pi 执行 · 不调用模型 · 结果保留引文及分工'}
            </small>
          </span>
        </label>
        <button className="primary" type="submit" disabled={loading || !consent}>
          {supervised ? '交给主管' : '确认团队派工'} <ArrowRight size={17} />
        </button>
      </div>
      {(error || issue) && (
        <p className="error" role="alert">
          {issue || error}
        </p>
      )}
    </form>
  )
}

function GoalOrder({ c, mutate, kind, goal, material, loading }: Pick<ModuleProps, 'c' | 'mutate'> & {
  kind: GoalKind
  goal: string
  material: string
  loading: boolean
}) {
  const { leads, members } = goalScope(c, kind)
  const [owner, choose] = useState(leads[0]?.id ?? '')
  const lead = leads.find((s) => s.id === owner)
  const versionKey = goalVersion(c, owner, kind)
  return (
    <section className="ws-stack">
      <label className="ws-field">
        {kind === 'delegate' ? '自主托管主管' : '自主派工负责人'}
        <select value={lead?.id ?? ''} onChange={(e) => choose(e.target.value)}>
          {!lead && <option value="" disabled>请选择负责人</option>}
          {leads.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.role}</option>)}
        </select>
      </label>
      {!lead ? (
        <p role="status">请核对{kind === 'delegate' ? '空闲主管的建议分工和' : '员工的'}模型写稿权限。</p>
      ) : (
        <>
          <small>展开后核对目标并单独授权资料和同事。负责人可独立完成，也可按实际需要请求协作。</small>
          <EntryArchive
            key={owner}
            c={c}
            mutate={mutate}
            owner={owner}
            origin={{ kind, id: owner }}
            members={members}
            goal={goal.trim()}
            material={material}
            blocked={loading ? '请等资料读取完成。' : undefined}
            versionKey={versionKey}
            verifyCurrent={(live) => !!versionKey && goalVersion(live, owner, kind) === versionKey}
          />
        </>
      )}
    </section>
  )
}

export function PlanReceipt({ t }: { t: Task }) {
  const w = t.work!
  const plan = w.plan!
  return (
    <section className="work-parts">
      <div className="sub">
        <h3>团队交付</h3>
        <small>
          {participants(plan).length} 人 · {plan.parts.length} 项
        </small>
      </div>
      <p>
        {plan.lead.name} 负责分发与汇总{plan.lead.method ? ' · ' + methods[plan.lead.method] : ''}
      </p>
      {plan.parts.map(({ member: m, kind }, i) => {
        const r = w.parts?.[i]
        const Icon = icons[kind]
        return (
          <details key={kind}>
            <summary>
              <Icon size={15} />
              <b>{skills[kind]}</b>
              <span>
                {w.delegation && m.dept !== plan.lead.dept ? m.dept + ' · ' : ''}
                {m.name}
              </span>
              <small>
                {r ? (r.count ? r.count + ' 条' : '缺资料') : t.state === 'doing' ? '协作中' : '已中断'}
              </small>
            </summary>
            <p>
              {w.delegation &&
                relations[w.delegation.pool.find((p) => p.member.id === m.id)!.relation] + ' · '}
              {m.dept} · {personalities[m.persona].name}
              {m.method ? ' · ' + methods[m.method] : ''}
            </p>
            <pre>{r?.body || '本轮未交付该部分。'}</pre>
          </details>
        )
      })}
    </section>
  )
}
