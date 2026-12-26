import { useRef, useState } from 'react'
import { uid } from '../../../../shared/domain/office/journal'
import {
  repetition,
  stamp,
  type AutonomousSchedule,
  type ScheduleCommand,
} from '../../../../shared/domain/employees/operations'
import type { ModuleProps } from '../../platform/application/workspace'
import { activeStaff } from '../hooks/harnessClient'
import { orderLimits } from '../../../../shared/contracts/work-order'
import { supportsEntries } from '../hooks/entryClient'
import { EntryConsent, type EntryOrder } from './EntryConsent'
import { EntryArchive } from './EntryArchive'

type Props = Pick<ModuleProps, 'c' | 'duty' | 'mutate' | 'notify' | 'openBudget' | 'canWrite'>
type Send = (command: ScheduleCommand | { action: 'sync' }, note: string) => Promise<void>

function NewSchedule({
  c,
  send,
  close,
  busy,
}: Pick<Props, 'c'> & { send: Send; close: () => void; busy: boolean }) {
  const people = activeStaff(c)
  const [id] = useState(uid)
  const [review, check] = useState(false)
  const [owner, assign] = useState(people[0]?.id ?? '')
  const [title, name] = useState('')
  const [time, at] = useState('08:30')
  const [count, repeat] = useState(3)
  const [goal, aim] = useState('')
  const [material, write] = useState('')
  const incomplete = !title.trim() || !time || !goal.trim() || !people.some((s) => s.id === owner)
  async function submit(order: EntryOrder) {
    if (incomplete || order.owner !== owner || order.id !== id) throw Error('请重新核对本次计划。')
    await send(
      {
        action: 'schedule',
        operation: 'create',
        id,
        input: {
          mode: 'autonomous',
          engine: 'model',
          authorized: true,
          title: title.trim(),
          time,
          count,
          order,
        },
      },
      '已创建自主周期计划',
    )
  }
  return (
    <section className="ws-card ws-stack" aria-label="创建自主周期计划">
      <div className="ws-row">
        <h3>每天自主执行</h3>
        <button className="ws-btn" disabled={busy} onClick={close}>
          取消创建
        </button>
      </div>
      <p className="ws-muted">
        使用固定目标和资料。每次由员工根据本单情况决定如何核对、交付或求助。
        需要保持本机服务运行。不会把上一次交稿或值班记录加入下一单。
      </p>
      <div className="ws-row">
        <label className="ws-field">
          计划名
          <input
            aria-label="自主计划名"
            maxLength={60}
            value={title}
            disabled={busy || review}
            onChange={(e) => name(e.target.value)}
          />
        </label>
        <label className="ws-field">
          执行员工
          <select
            aria-label="自主计划员工"
            value={owner}
            disabled={busy || review}
            onChange={(e) => assign(e.target.value)}
          >
            {!people.some((s) => s.id === owner) && <option value="">请选择员工</option>}
            {people.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.role}
              </option>
            ))}
          </select>
        </label>
        <label className="ws-field">
          每天执行时间（服务端本地）
          <input
            type="time"
            aria-label="自主计划时间"
            value={time}
            disabled={busy || review}
            onChange={(e) => at(e.target.value)}
          />
        </label>
        <label className="ws-field">
          授权总次数
          <select
            aria-label="自主计划次数"
            value={count}
            disabled={busy || review}
            onChange={(e) => repeat(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n} 次
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="ws-field">
        每次工作目标
        <textarea
          aria-label="自主计划目标"
          rows={2}
          maxLength={orderLimits.goal}
          value={goal}
          disabled={busy || review}
          onChange={(e) => aim(e.target.value)}
        />
      </label>
      <label className="ws-field">
        固定资料（可选）
        <textarea
          aria-label="自主计划资料"
          rows={4}
          maxLength={orderLimits.source}
          value={material}
          disabled={busy || review}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      <button
        className="ws-btn"
        disabled={busy || (!review && incomplete)}
        onClick={() => check(!review)}
      >
        {review ? '返回修改计划' : '核对计划与模型授权'}
      </button>
      {review && (
        <EntryConsent
          c={c}
          owner={owner}
          members={[owner]}
          goal={goal}
          material={material}
          origin={{ kind: 'schedule', id }}
          schedule={{
            summary:
              '计划「' +
              title.trim() +
              '」 · 每天 ' +
              time +
              ' · 最多 ' +
              count +
              ' 次（含手动执行） · 创建后 7 天过期。每次均可能计费。编号 ' +
              id,
            submit,
          }}
          onSubmitted={close}
        />
      )}
    </section>
  )
}

function Plan({
  plan,
  c,
  mutate,
  busy,
  send,
}: Pick<Props, 'c' | 'mutate'> & { plan: AutonomousSchedule; busy: boolean; send: Send }) {
  const [confirm, ask] = useState<'preview' | 'revoke'>()
  const employee = activeStaff(c).find((s) => s.id === plan.owner)
  const paused = plan.next === null
  const expired = plan.expires <= Date.now()
  const available = !!employee && !plan.locked && !expired && plan.remaining > 0
  const phase = expired
    ? '已过期'
    : !plan.remaining
      ? '次数已用完'
      : paused
        ? '已暂停'
        : '下次 ' + stamp(plan.next!)
  async function act(operation: 'preview' | 'pause' | 'resume' | 'revoke') {
    ask(undefined)
    const common = { action: 'schedule' as const, id: plan.id }
    // The counter changes only after the server admits a new run. A lost
    // preview response can be checked or retried under the same id.
    const command: ScheduleCommand =
      operation === 'preview'
        ? { ...common, operation, run: 'preview' + plan.remaining }
        : { ...common, operation }
    try {
      await send(command, '已更新自主计划，请核对执行记录。')
    } catch {
      // The shared sender shows the failure alongside the plan list.
    }
  }
  return (
    <section className="ws-card ws-stack" aria-label={'自主计划 · ' + plan.title}>
      <div className="ws-row">
        <h3>{plan.title}</h3>
        <strong>{phase}</strong>
      </div>
      <p>
        {employee?.name || '员工不可用'} · {repetition(plan)} · 剩余{' '}
        {plan.remaining} / {plan.count} 次 · {stamp(plan.expires)} 过期
      </p>
      <small>
        计划编号 {plan.id}
        {plan.last && ' · 最近工作单 ' + plan.last}
      </small>
      {plan.issue && <p role="status">{plan.issue}</p>}
      <p className="ws-muted">
        暂停或撤销会停止当前未完成工作。已发出的模型请求可能计费，请核对账本。
        恢复后按下次时间执行，不补发暂停期间的工作。
      </p>
      <div className="ws-row">
        {!paused && available && (
          <button className="ws-btn" disabled={busy} onClick={() => ask('preview')}>
            立即执行自主计划
          </button>
        )}
        {(!paused || available) && (
          <button
            className="ws-btn"
            disabled={busy}
            onClick={() => act(paused ? 'resume' : 'pause')}
          >
            {paused ? '恢复自主计划' : '暂停自主计划'}
          </button>
        )}
        <button className="ws-btn" disabled={busy} onClick={() => ask('revoke')}>
          撤销自主计划
        </button>
      </div>
      {confirm && (
        <div className="ws-row">
          <span>
            {confirm === 'preview'
              ? '立即提交真实工作单，消耗一次授权并可能计费。'
              : '撤销后删除计划及授权快照，历史工作单仍可在员工工作台核对。'}
          </span>
          <button
            className="ws-primary"
            disabled={busy || (confirm === 'preview' && (!available || paused))}
            onClick={() => act(confirm)}
          >
            {confirm === 'preview' ? '确认执行一次' : '确认撤销计划'}
          </button>
          <button className="ws-btn" disabled={busy} onClick={() => ask(undefined)}>
            取消
          </button>
        </div>
      )}
      <EntryArchive
        c={c}
        mutate={mutate}
        origin={{ kind: 'schedule', id: plan.id, version: plan.version }}
        versionKey={plan.version}
        blocked={
          !employee || expired || plan.locked || (paused && plan.remaining > 0)
            ? '请核对计划授权和员工状态。'
            : undefined
        }
        owner={plan.owner}
        goal={plan.title}
        readOnly
      />
    </section>
  )
}

export function AutonomousSchedules({ c, duty, notify, mutate, openBudget, canWrite }: Props) {
  const [creating, create] = useState(false)
  const pending = useRef(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const plans = (c.duty?.ledger?.schedules ?? []).filter((p) => p.mode === 'autonomous')
  if (!duty || !supportsEntries()) return null
  const send: Send = async (command, note) => {
    if (pending.current) throw Error('请等待本次请求结束。')
    pending.current = true
    wait(true)
    warn('')
    try {
      if (canWrite && !canWrite()) throw Error('存档已变化，请先重新加载。')
      if (!(await duty.request(c.id, command))) {
        if (command.action === 'schedule') duty.check(true)
        throw Error('未能确认操作。请先核对计划编号、剩余次数和工作单，再决定是否继续。')
      }
      // A preview may first return its durable claim while the employee is
      // acknowledging the order. Refresh once without replaying the command.
      if (command.action === 'schedule' && command.operation === 'preview') {
        if (!(await duty.request(c.id, { action: 'sync' }))) {
          warn('已提交执行请求，暂时无法读取最新状态。请刷新自主计划并核对工作单。')
          return
        }
      }
      notify(note)
    } catch (err) {
      warn((err as Error).message)
      throw err
    } finally {
      pending.current = false
      wait(false)
    }
  }
  return (
    <div className="ws-stack" aria-label="自主周期任务">
      <div className="ws-row">
        {!creating && (
          <button className="ws-btn" disabled={busy} onClick={() => create(true)}>
            新建自主周期计划
          </button>
        )}
        {(plans.length > 0 || error) && (
          <button
            className="ws-btn"
            disabled={busy}
            onClick={() => void send({ action: 'sync' }, '已刷新自主计划').catch(() => {})}
          >
            刷新自主计划
          </button>
        )}
        <button className="ws-btn" onClick={openBudget}>
          核对模型预算
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {creating && <NewSchedule c={c} busy={busy} send={send} close={() => create(false)} />}
      {plans.map((p) => (
        <Plan
          key={p.id + ':' + p.remaining}
          plan={p}
          c={c}
          mutate={mutate}
          busy={busy}
          send={send}
        />
      ))}
    </div>
  )
}
