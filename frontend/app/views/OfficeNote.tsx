import { type ReactNode, useEffect, useState } from 'react'
import { GripVertical, Paperclip, StickyNote } from 'lucide-react'
import { remaining } from '../../modules/platform/application/duty'
import { profileOf, validateAccess } from '../../../shared/domain/employees/agent'
import { employeeVersion } from '../../modules/employees/application/entryActor'
import { gateway } from '../../modules/employees/application/pi'
import { EntryArchive } from '../../modules/employees/views/EntryArchive'
import { supportsEntryFeedback } from '../../modules/platform/application/workspace'
import { rememberConsent, rememberFree, type Reason } from '../../../shared/application/autonomy'
import { checkDispatch, privatePending, raiseAllowance, sendDispatch } from '../../modules/employees/application/directDispatch'
import type { Assignment } from '../../modules/employees/application/companyTools'
import { invalidateWork } from '../../modules/employees/hooks/useWorkStatus'
import { ConfirmReasons } from '../../modules/employees/views/ConfirmReasons'
import type { ShellState } from '../hooks/useShell'

type NoteProps = Pick<ShellState, 'c' | 'interaction'>

export function OfficeNote({ c, interaction }: NoteProps) {
  const { goal } = interaction.draft()
  const ready = !!goal.trim()
  if (!c.staff.length) return null
  return (
    <section className="office-note">
      <label htmlFor="office-goal">
        <StickyNote size={17} />
        任务便签
      </label>
      <textarea
        id="office-goal"
        rows={2}
        maxLength={1200}
        value={goal}
        placeholder="写下工作目标，拖给小人。"
        onChange={(ev) => interaction.edit('', { goal: ev.target.value })}
      />
      <div className="note-line">
        <button
          type="button"
          className="note-grip"
          disabled={!ready}
          onPointerDown={(ev) => interaction.begin(ev.nativeEvent)}
          onClick={(ev) =>
            interaction.click(ev, () => document.getElementById('office-recipient')?.focus())
          }
        >
          <GripVertical size={16} />
          拖给员工
        </button>
        <select
          id="office-recipient"
          aria-label="选择便签负责人"
          value=""
          disabled={!ready}
          onChange={(ev) => interaction.give(ev.target.value)}
        >
          <option value="" disabled>
            或选择员工
          </option>
          {c.staff
            .filter((p) => interaction.active(p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.role}
              </option>
            ))}
        </select>
      </div>
      <small>悬停小人选择操作，点一下聊天，拖给同事协作。</small>
    </section>
  )
}

export function EmployeeAssignment({
  c,
  interaction,
  e,
  mutate,
  privateChat,
  operate,
  duty,
  employeeView,
  showBrief,
  otherWork,
  companyPorts,
}: NoteProps & { otherWork?: (inline: ReadonlyMap<string, number>) => ReactNode } & Pick<ShellState, 'e' | 'mutate' | 'privateChat' | 'operate' | 'duty' | 'employeeView' | 'showBrief' | 'companyPorts'>) {
  // A one-click order. Only the owner's own answers appear on the card.
  const [pending, setPending] = useState<{ reasons: Reason[]; work: Assignment }>()
  const [sending, setSending] = useState(false)
  const [raising, setRaising] = useState(false)
  const [notice, setNotice] = useState('')
  const draftKey = e ? JSON.stringify([e.id, interaction.draft(e.id)]) : ''
  // Editing the draft drops a card built for the previous text.
  useEffect(() => setPending(undefined), [draftKey])
  if (!e) return null
  const { id } = e
  const version = employeeVersion(c, id, 'private')
  const draft = interaction.draft(id)
  const { goal, partner, material } = draft
  const supported = supportsEntryFeedback() && !!gateway()
  const tracking = employeeView === 'status'
  const reviewing = supported && interaction.review === id && !!version
  const others = c.staff.filter((p) => p.id !== id && interaction.active(p.id))
  const choosingPartner = employeeView === 'collaborate' && !partner
  const choosingFile = employeeView === 'file' && !material
  const legacyDelivery = (
    <button className={supported ? 'link' : 'primary'} onClick={() => privateChat(id)}>
      私聊交付
    </button>
  )
  const attachment = material ? (
    <div className="note-line office-file">
      <span>
        {material.name} · {material.text.length} 字
      </span>
      <button className="link" onClick={() => interaction.edit(id, { goal, partner })}>
        移除资料
      </button>
    </div>
  ) : (
    <label className="office-attach" title="也可拖文件给员工">
      <Paperclip size={14} />
      {choosingFile ? '选择 TXT 或 Markdown 文件' : '添加资料'}
      <input
        type="file"
        aria-label="添加便签资料"
        accept=".txt,.md,.markdown"
        onChange={(ev) => {
          const file = ev.currentTarget.files?.[0]
          if (file) void interaction.attach(id, file)
          ev.currentTarget.value = ''
        }}
      />
    </label>
  )
  const roster = (!!others.length || partner) && (
    <select
      aria-label="邀请协作同事"
      value={partner || ''}
      onChange={(ev) =>
        interaction.edit(id, { ...draft, partner: ev.target.value || undefined })
      }
    >
      <option value="">{employeeView === 'collaborate' ? '请选择协作同事' : '独立完成 · 可邀请同事'}</option>
      {partner && !interaction.active(partner) && (
        <option value={partner}>同事已离岗</option>
      )}
      {others.map((p) => (
        <option key={p.id} value={p.id}>
          邀请{p.name} · {p.role}
        </option>
      ))}
    </select>
  )
  const goalField = choosingPartner ? (
    <button type="button" className="link" onClick={() => interaction.choose(id, 'task')}>
      改为独立完成
    </button>
  ) : (
    <>
      <label htmlFor="employee-goal">{partner ? '协作目标' : '交给' + e.name + '的事'}</label>
      <textarea
        id="employee-goal"
        rows={2}
        maxLength={1200}
        placeholder="说说目标、要求和希望拿到的结果…"
        value={goal}
        onChange={(ev) => interaction.edit(id, { ...draft, goal: ev.target.value })}
      />
    </>
  )
  async function send(confirmed?: { reasons: Reason[]; work: Assignment }) {
    if (!e || sending) return
    setSending(true)
    setNotice('')
    try {
      const ports = companyPorts(AbortSignal.timeout(20000))
      const live = ports.read()
      const work: Assignment = confirmed?.work ?? {
        owner: id, goal: goal.trim(), ...(material ? { material: material.text } : {}), ...(partner ? { members: [partner] } : {}),
      }
      if (!confirmed) {
        const reasons = await checkDispatch(live, work)
        if (reasons.length) {
          setPending({ reasons, work })
          return
        }
      } else {
        const destinations = confirmed.reasons.flatMap(r => r.kind === 'consent' ? [r.destination] : [])
        if (destinations.length && !ports.write(company => destinations.forEach(d => rememberConsent(company, d))))
          throw Error('没有保存服务商同意，请稍后再试。')
      }
      const basis = employeeVersion(live, id, 'private')
      await sendDispatch(ports.read(), work, () => ports.current() && employeeVersion(ports.read(), id, 'private') === basis)
      setPending(undefined)
      interaction.edit(id, { goal: '' })
      invalidateWork(c.id, true)
      setNotice('已交给' + e.name + '，进度会显示在下方。')
    } catch (error) {
      const unknown = (() => { try { return !!privatePending(c, id) } catch { return false } })()
      setNotice(unknown ? '接单结果未知，请点「核对派工」核对，不会自动重发。'
        : error instanceof Error ? error.message : '派工没有完成，请稍后再试。')
    } finally {
      setSending(false)
    }
  }
  function answered(next: Reason[]) {
    if (!pending) return
    if (next.length) setPending({ ...pending, reasons: next })
    else void send({ reasons: pending.reasons, work: pending.work })
  }
  async function raise(calls: number) {
    if (!pending) return
    setRaising(true)
    try {
      const ports = companyPorts(AbortSignal.timeout(20000))
      if (ports.request && await raiseAllowance(ports.read(), ports.request, calls))
        answered(pending.reasons.filter(r => r.kind !== 'calls'))
      else setNotice('后台没有确认额度变更，请在公司预算里核对。')
    } catch {
      setNotice('后台没有确认额度变更，请在公司预算里核对。')
    } finally {
      setRaising(false)
    }
  }
  function markFree(alias: string) {
    if (!pending) return
    try {
      if (!companyPorts(AbortSignal.timeout(20000)).write(company => rememberFree(company, alias))) throw Error()
      answered(pending.reasons.filter(r => !(r.kind === 'price' && r.route === alias)))
    } catch {
      setNotice('没有保存这项设置，请稍后再试。')
    }
  }
  let blocked = version ? undefined : '该员工当前不在岗。'
  if (partner && !interaction.active(partner)) blocked = '协作同事已离岗，请重新选择。'
  try {
    validateAccess(profileOf(e), 'private', 'model')
  } catch (error) {
    blocked = (error as Error).message
  }
  return (
    <>
      {tracking ? null : !version ? (
        <p className="description">该员工当前不在岗，可以查看已有工作。</p>
      ) : reviewing ? (
        <div className="note-line">
          <strong>{e.name}负责</strong>
          <button className="link" onClick={() => interaction.setReview('')}>
            返回修改
          </button>
        </div>
      ) : (
        <section className="office-note">
          {choosingPartner && (
            <strong>{others.length ? '选择一位同事与' + e.name + '协作' : '暂时没有其他在岗同事'}</strong>
          )}
          {choosingFile && <small>资料只会加入{e.name}的草稿，核对授权后才能使用。</small>}
          {choosingFile && attachment}
          {employeeView === 'collaborate' && roster}
          {goalField}
          {!choosingPartner && !choosingFile && (
            <>
              {employeeView !== 'collaborate' && roster}
              {material && attachment}
            </>
          )}
          {!choosingPartner && !choosingFile && (
            <div className="note-line employee-actions">
              {!material && attachment}
              {!partner && (supported ? (
                <details>
                  <summary>更多交付方式</summary>
                  {legacyDelivery}
                </details>
              ) : legacyDelivery)}
              {supported && (
                <button
                  className="link"
                  title="选择本单工具、记忆或经验后再派"
                  disabled={!goal.trim() || !!blocked || sending}
                  onClick={() => interaction.setReview(id)}
                >
                  核对派工
                </button>
              )}
              {supported && (
                <button
                  className="primary"
                  disabled={!goal.trim() || !!blocked || sending || !!pending}
                  onClick={() => void send()}
                >
                  {sending ? '正在派工' : '交给' + e.name}
                </button>
              )}
            </div>
          )}
          {pending && (
            <section className="office-confirm" aria-label="需要你确认">
              <b>需要你确认</b>
              <ConfirmReasons reasons={pending.reasons} raising={raising} raise={n => void raise(n)} markFree={markFree} />
              <div className="line">
                <button type="button" className="secondary" disabled={sending} onClick={() => setPending(undefined)}>先不派</button>
                <button type="button" className="primary" disabled={sending || raising} onClick={() => void send(pending)}>确认派工</button>
              </div>
            </section>
          )}
          {notice && <small role="status">{notice}</small>}
          {supported && blocked && <small role="status">{blocked}</small>}
          {!supported && !choosingPartner && !choosingFile && (
            <small>
              {partner ? '协作派工需要配置本机模型。' : '当前可用本地交付。'}
              {duty && (
                <button className="link" onClick={() => operate(33)}>
                  模型中心
                </button>
              )}
            </small>
          )}
        </section>
      )}
      {reviewing && c.duty?.ledger && !remaining(c) && (
        <button type="button" className="link" onClick={showBrief}>查看公司预算</button>
      )}
      <EntryArchive
        c={c}
        mutate={mutate}
        owner={id}
        origin={{ kind: 'private', id }}
        goal={goal.trim()}
        material={material?.text}
        members={partner ? [id, partner] : [id]}
        versionKey={version}
        blocked={blocked}
        readOnly={!reviewing}
        applyBlocked={!version ? '该员工当前不在岗。' : undefined}
        verifyCurrent={(live) => !!version && employeeVersion(live, id, 'private') === version}
        office={{ partner, otherWork, submitted: () => interaction.edit(id, { goal: '' }) }}
      />
    </>
  )
}
