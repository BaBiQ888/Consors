import { AutonomousSchedules } from './AutonomousSchedules'
import { researchRoute } from '../../../contracts/navigation'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Clock3, ListChecks, RefreshCw, Square } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import type { Command } from '../../platform/application/duty'
import { stamp } from '../../../../shared/domain/employees/operations'
import { saveRun } from '../../../../shared/domain/collaboration/teamwork'
import { runTeam, type TeamTicket } from '../../../../shared/domain/platform/backgroundTeams'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { uid } from '../../../../shared/domain/office/journal'
import { supervisors } from '../../../../shared/domain/employees/supervision'
import { skills } from '../../../../shared/domain/office/people'
import { sampleText } from '../../../../shared/domain/platform/work'
import {
  authorize,
  focuses,
  poolFor,
  propose,
  scan,
  stateOf,
  watchOrder,
  type Brief,
  type Focus,
} from '../../../../shared/domain/employees/scheduling'

type Send = (cmd: Command, note: string) => Promise<void>
function Watch({
  c,
  duty,
  send,
  busy,
}: Pick<ModuleProps, 'c' | 'duty'> & { send: Send; busy: boolean }) {
  const possible = c.staff.filter((s) => profileOf(s).tools.includes('build_brief'))
  const [owner, choose] = useState(possible[0]?.id || '')
  const [time, change] = useState('08:30')
  const [id, newId] = useState(uid)
  const [revoke, confirm] = useState('')
  const watches = c.duty?.ledger?.schedules?.filter((p) => p.mode === 'watch') || []
  const exists = watches.some((p) => p.owner === owner)
  const [consent, grant] = useState(false)
  function edit() {
    grant(false)
    newId(uid())
  }
  return (
    <section className="ws-stack ws-card" aria-label="持续巡检">
      <h3>每天检查值班异常</h3>
      <p className="ws-muted">
        只看所选员工在本机的值班回执状态，不读原文，不调用模型。遇到待核账、预算不足、补资料或失败，按优先级列出前
        4 条。没有异常或结果不变时不派单。
      </p>
      {!duty ? (
        <p>启动本机服务后可开启关页巡检。</p>
      ) : (
        <>
          <div className="ws-row">
            <label className="ws-field">
              授权员工
              <select
                value={owner}
                onChange={(e) => {
                  choose(e.target.value)
                  edit()
                }}
              >
                {!possible.some((s) => s.id === owner) && (
                  <option value="">需有私聊摘录权限的员工</option>
                )}
                {possible.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.role}
                  </option>
                ))}
              </select>
            </label>
            <label className="ws-field">
              每天 · 服务所在电脑时间
              <input
                type="time"
                value={time}
                onChange={(e) => {
                  change(e.target.value)
                  edit()
                }}
              />
            </label>
          </div>
          {!exists ? (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => grant(e.target.checked)}
                />
                同意每天本机巡检，直到暂停或撤销。电脑需唤醒且服务运行。
              </label>
              <div className="ws-row">
                <button
                  className="ws-primary"
                  disabled={
                    busy ||
                    !consent ||
                    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
                    !possible.some((s) => s.id === owner)
                  }
                  onClick={() => {
                    const cmd = watchOrder(c, owner, time, id, consent)
                    grant(false)
                    void send(cmd, '巡检已开启')
                  }}
                >
                  授权每日巡检
                </button>
              </div>
            </>
          ) : (
            <p className="ws-muted">该员工已有巡检。需要调整时间时，请先撤销旧授权。</p>
          )}
          {watches.map((w) => {
            const op = (operation: 'pause' | 'resume' | 'revoke', message: string) =>
              send({ action: 'schedule', id: w.id, operation }, message)
            return (
              <div key={w.id} className="m35-line ws-stack">
                <strong>
                  {c.staff.find((s) => s.id === w.owner)?.name || '原员工'} · 每天 {w.time} ·{' '}
                  {w.next ? '下次 ' + stamp(w.next) : '已暂停'}
                </strong>
                <div className="ws-row">
                  <button
                    className="ws-btn"
                    disabled={busy}
                    onClick={() => op(w.next ? 'pause' : 'resume', '巡检状态已更新')}
                  >
                    {w.next ? '暂停巡检' : '恢复巡检'}
                  </button>
                  <button
                    className="ws-btn"
                    disabled={busy}
                    onClick={() => {
                      if (revoke !== w.id) return confirm(w.id)
                      confirm('')
                      edit()
                      void op('revoke', '巡检授权已撤销')
                    }}
                  >
                    {revoke === w.id ? '确认撤销巡检' : '撤销巡检'}
                  </button>
                  {revoke === w.id && (
                    <button className="ws-btn" onClick={() => confirm('')}>
                      保留
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}

export default function M35Panel(props: ModuleProps) {
  const { c, seed, duty, notify, mutate, openTask, share, canWrite, navigate, openBudget } = props
  const managers = supervisors(c)
  const [lead, choose] = useState(seed?.lead || managers[0]?.id || '')
  const [cross, broaden] = useState(false)
  const [view, switchTo] = useState<'signals' | 'notes' | 'watch' | 'log'>(
    seed ? 'notes' : 'signals',
  )
  const [focus, change] = useState<Focus>('urgent')
  const [now, update] = useState(Date.now)
  const [count, show] = useState(6)
  const [chosen, select] = useState<string[]>([])
  const [text, write] = useState(seed?.text || '')
  const [goal, aim] = useState(seed?.goal || '')
  const [name, rename] = useState(seed?.name || '经营资料.md')
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [status, report] = useState('')
  const [approval, approve] = useState('')
  const [current, pick] = useState('')
  const session = useRef<AbortController | null>(null)
  const pending = useRef(false)
  const alive = useRef(true)
  const top = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      session.current?.abort()
    }
  }, [c.id])
  useEffect(() => {
    const timer = window.setInterval(() => update(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])
  const signals = scan(c, focus, now)
  const selected = chosen.filter((id) => signals.some((s) => s.id === id))
  const input: Brief = {
    focus,
    lead,
    cross,
    selected,
    notes: view === 'notes' ? { text, name, goal } : undefined,
  }
  const receipts = c.m35?.receipts ?? []
  const cycles = (c.duty?.ledger?.jobs || []).filter(
    (r) => r.cycle?.sourceName === '本人异常巡检.md' && c.tasks.some((t) => t.id === r.target),
  )
  const people = poolFor(c, lead, cross)
  let shown: ReturnType<typeof propose> | undefined
  let reason = ''
  if ((view === 'signals' && selected.length) || (view === 'notes' && text.trim())) {
    try {
      shown = propose(c, input, now)
    } catch (e) {
      reason = (e as Error).message
    }
  }
  const signature = shown ? JSON.stringify(shown) : ''
  const approved = !!signature && signature === approval
  const previous = shown && receipts.find((r) => r.mark === shown.mark)
  const prior = previous && stateOf(c, previous.id)
  const repeat = previous && (prior?.team || prior?.task)
  function reset() {
    approve('')
    warn('')
  }
  function go(next: typeof view) {
    reset()
    switchTo(next)
    top.current?.scrollIntoView?.({ block: 'start' })
  }
  function demo() {
    rename('首发准备会（虚构示例）.md')
    write(sampleText)
    aim('整理首发文章要点、行动清单和风险')
    go('notes')
  }
  async function protect(work: () => Promise<void>) {
    if (pending.current || !alive.current) return
    if (canWrite && !canWrite()) {
      reset()
      return warn('存档已过期，请核对版本后再授权。')
    }
    pending.current = true
    wait(true)
    reset()
    try {
      await work()
    } catch (e) {
      if (alive.current) warn((e as Error).message)
    } finally {
      pending.current = false
      session.current = null
      if (alive.current) {
        wait(false)
        report('')
      }
    }
  }
  const send: Send = (cmd, note) =>
    protect(async () => {
      if (!duty || !(await duty.request(c.id, cmd))) throw Error('未确认操作，请同步后核对。')
      if (alive.current) notify(note)
    })
  async function dispatch() {
    const snapshot = shown
    if (!snapshot || !approved) return
    await protect(async () => {
      let ticket: TeamTicket | undefined
      const ok = mutate((live) => {
        ticket = authorize(live, input, snapshot, approved)
      })
      if (!ok || !ticket || (canWrite && !canWrite()))
        throw Error('记录或分工已变化，请先核对本机存档，未派工。')
      pick(ticket.id)
      if (duty) {
        report('向本机确认接单')
        if (!(await duty.request(c.id, { action: 'team', operation: 'create', ticket }))) {
          duty.check(true)
          throw Error('请先同步核对。未收到接单确认时，按原计划重新授权会沿用相同编号。')
        }
        if (alive.current) notify('已接单，可关页。请保持电脑唤醒和本机服务运行。')
      } else {
        const controller = (session.current = new AbortController())
        const result = await runTeam(
          ticket,
          Date.now(),
          controller.signal,
          async () => {
            throw Error('本轮禁止调用模型。')
          },
          (_, phase) => {
            if (alive.current) report(phase)
          },
        )
        if (!alive.current) return
        if ((canWrite && !canWrite()) || !mutate((live) => saveRun(live, result)))
          throw Error('未能保存结果，请检查存档。')
      }
      if (!alive.current) return
      go('log')
    })
  }
  const tabs = [
    ['signals', '公司待办'],
    ['notes', '指定资料'],
    ['watch', '持续巡检'],
    ['log', '调度记录'],
  ] as const
  return (
    <div className="m35 ws-stack" ref={top}>
      <div className="m35-head">
        <div>
          <strong>今天先处理什么？</strong>
          <p>
            发现 {signals.length} 条待办 ·{' '}
            {receipts.filter((r) => stateOf(c, r.id).task?.state === 'review').length}{' '}
            单调度成果待验收
          </p>
        </div>
        <button
          className="ws-btn"
          disabled={busy}
          onClick={() => {
            update(Date.now())
            if (duty) void send({ action: 'sync' }, '已同步本机回执')
          }}
        >
          <RefreshCw size={15} />
          {duty ? '同步并扫描' : '重新扫描'}
        </button>
      </div>
      <div className="ws-row" aria-label="自主调度工具">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            className="ws-btn"
            aria-pressed={view === id}
            disabled={busy}
            onClick={() => go(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="m35-warn">
          {error}
        </p>
      )}
      {busy && (
        <div className="ws-row" role="status">
          <span>{status || '正在同步'}</span>
          {session.current && (
            <button className="ws-btn" onClick={() => session.current?.abort()}>
              <Square size={14} />
              停止本单
            </button>
          )}
        </div>
      )}
      {view === 'signals' && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>经营目标</h3>
            {Object.entries(focuses).map(([k, v]) => (
              <button
                key={k}
                className="ws-btn"
                aria-pressed={focus === k}
                disabled={busy}
                onClick={() => {
                  change(k as Focus)
                  select([])
                  show(6)
                  reset()
                }}
              >
                {v}
              </button>
            ))}
          </div>
          <p className="ws-muted">
            按费用不确定性、期限、状态和目标排序。只用待办标题和状态编排跟进稿，不读取工作正文，也不会替你批准或重试原单。
          </p>
          {signals.slice(0, count).map((s) => (
            <article className="m35-signal" key={s.id}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(s.id)}
                  disabled={busy || (selected.length >= 4 && !selected.includes(s.id))}
                  onChange={() => {
                    select(
                      selected.includes(s.id)
                        ? selected.filter((x) => x !== s.id)
                        : [...selected, s.id],
                    )
                    reset()
                  }}
                />
                <span>
                  <b>{s.title}</b>
                  <small>{s.reason}</small>
                  <span>{s.next}</span>
                </span>
              </label>
              {s.origin !== 'project' && (
                <button
                  className="ws-btn"
                  onClick={() => {
                    if (s.origin === 'task') openTask(s.target)
                    else if (s.origin === 'receipt') openBudget()
                    else navigate?.(s.origin === 'team' ? 13 : 16)
                  }}
                >
                  查看来源
                </button>
              )}
            </article>
          ))}
          {!signals.length && <p>暂无待办。可以从指定资料开始，或先用虚构资料试跑。</p>}
          <div className="ws-row">
            {!!signals.length && (
              <button
                className="ws-btn"
                disabled={busy}
                onClick={() => {
                  select(signals.slice(0, 4).map((s) => s.id))
                  reset()
                }}
              >
                选取前 {Math.min(4, signals.length)} 项
              </button>
            )}
            {signals.length > count && (
              <button className="ws-btn" onClick={() => show(count + 6)}>
                更多待办
              </button>
            )}
            <button className="ws-btn" disabled={busy} onClick={demo}>
              载入首发示例
            </button>
          </div>
        </section>
      )}
      {view === 'notes' && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>指定资料</h3>
            {!text && (
              <button className="ws-btn" onClick={demo}>
                载入首发示例
              </button>
            )}
          </div>
          <label>
            本单目标
            <input
              placeholder="如整理要点、行动和风险"
              maxLength={250}
              value={goal}
              disabled={busy}
              onChange={(e) => {
                aim(e.target.value)
                reset()
              }}
            />
          </label>
          <label>
            资料名称
            <input
              maxLength={150}
              value={name}
              disabled={busy}
              onChange={(e) => {
                rename(e.target.value)
                reset()
              }}
            />
          </label>
          <label>
            授权正文 · {text.length} / 30000
            <textarea
              rows={6}
              maxLength={30000}
              value={text}
              disabled={busy}
              onChange={(e) => {
                write(e.target.value)
                reset()
              }}
            />
          </label>
          <p className="ws-muted">
            按关键词和行号生成要点、行动、风险、标题。未指定类别时，按材料自动推荐。切换其他模块前请自行保留原文。
          </p>
        </section>
      )}
      {(view === 'notes' || view === 'signals') &&
        (input.notes?.text.trim() || selected.length > 0) && (
          <section className="ws-stack ws-card">
            <div className="ws-row">
              <h3>本单计划</h3>
              <select
                aria-label="本单主管"
                value={lead}
                disabled={busy}
                onChange={(e) => {
                  choose(e.target.value)
                  reset()
                }}
              >
                {!managers.some((s) => s.id === lead) && <option value="">请选择空闲主管</option>}
                {managers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.dept}
                  </option>
                ))}
              </select>
              <label>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={cross}
                  onChange={(e) => {
                    broaden(e.target.checked)
                    reset()
                  }}
                />
                允许跨部门
              </label>
            </div>
            {!people.length ? (
              <p className="m35-warn">
                需要一名有分工权限的空闲主管和至少一名有摘录权限的员工。也可尝试允许跨部门。
              </p>
            ) : (
              <p className="ws-muted">授权候选 · {people.map((p) => p.member.name).join('、')}</p>
            )}
            {reason && (
              <p role="alert" className="m35-warn">
                {reason}
              </p>
            )}
            {shown && (
              <>
                <strong>{shown.order.goal}</strong>
                <ol className="m35-steps">
                  <li>
                    <ListChecks size={15} />
                    {shown.plan.lead.name} 分配工作
                  </li>
                  {shown.plan.parts.map((p) => (
                    <li key={p.kind}>
                      <ArrowRight size={15} />
                      {p.member.name} · {skills[p.kind]}
                    </li>
                  ))}
                  <li>
                    <Check size={15} />
                    {shown.plan.lead.name} 核对行号并提交一份待验收稿
                  </li>
                </ol>
                {view === 'signals' && <pre className="m35-preview">{shown.order.source.text}</pre>}
                <p className="ws-muted">
                  本地 Pi · 每单最多 4 项分工 · 0 次模型调用 · 不发往外部应用。
                  {duty ? '本机接单后可关页，需保持电脑唤醒和服务运行。' : '当前需保持页面打开。'}
                </p>
                {repeat ? (
                  <button
                    className="ws-btn"
                    onClick={() => {
                      pick(previous!.id)
                      go('log')
                    }}
                  >
                    已有同一份计划，查看原单
                  </button>
                ) : (
                  <div className="ws-row">
                    <label>
                      <input
                        type="checkbox"
                        checked={approved}
                        disabled={busy}
                        onChange={(e) => approve(e.target.checked ? signature : '')}
                      />
                      仅授权以上团队处理本单资料一次
                    </label>
                    <button className="ws-primary" disabled={!approved || busy} onClick={dispatch}>
                      {previous && !prior?.run ? '按原编号重试' : '按计划派工'}
                    </button>
                  </div>
                )}
                <div className="ws-row">
                  <button
                    className="ws-btn"
                    disabled={busy}
                    onClick={() =>
                      share(
                        13,
                        shown!.order.source.name,
                        shown!.order.source.text,
                        shown!.order.goal,
                      )
                    }
                  >
                    转交团队协作另行授权
                  </button>
                </div>
              </>
            )}
          </section>
        )}
      {view === 'watch' && (
        <>
          <Watch c={c} duty={duty} send={send} busy={busy} />
          <AutonomousSchedules key={c.id} {...props} />
          <div className="ws-row">
            <button className="ws-btn" onClick={() => navigate?.(12)}>
              <Clock3 size={15} />
              周期任务与试跑
            </button>
          </div>
          {cycles.slice(0, 12).map((r) => (
            <button className="ws-btn" key={r.id} onClick={() => openTask(r.target)}>
              查看巡检 · {stamp(r.updated)}
            </button>
          ))}
        </>
      )}
      {view === 'log' && (
        <>
          {!receipts.length && (
            <p className="ws-card">暂无调度记录，选择一条待办或载入示例开始。</p>
          )}
          {receipts.map(({ id, at }) => {
            const { task, team, run } = stateOf(c, id)
            const title = task?.title || team?.goal || run?.goal || '等待核对'
            return (
              <section
                key={id}
                className={'ws-stack ws-card' + (id === current ? ' m35-current' : '')}
              >
                <small>
                  {stamp(at)} · {id.slice(-8)} ·{' '}
                  {task
                    ? task.state === 'done'
                      ? '已验收'
                      : '待验收'
                    : team?.phase || run?.message || '请同步核对，或用原资料和编号重试'}
                </small>
                <h3>{title}</h3>
                {team && (
                  <div className="ws-row">
                    <button
                      className="ws-btn"
                      disabled={busy}
                      onClick={() =>
                        send({ action: 'team', operation: 'stop', id }, '已核对停止请求')
                      }
                    >
                      <Square size={14} />
                      停止本单
                    </button>
                    <button className="ws-btn" onClick={() => navigate?.(13)}>
                      查看团队进度
                    </button>
                  </div>
                )}
                {task?.work?.body && (
                  <>
                    <details>
                      <summary>展开交付正文</summary>
                      <pre>{task.work.body}</pre>
                    </details>
                    <div className="ws-row">
                      <button className="ws-primary" onClick={() => openTask(id)}>
                        {task.state === 'done' ? '查看工作单' : '打开验收'}
                      </button>
                      {task.state === 'done' && (
                        <button
                          className="ws-btn"
                          onClick={() => share(researchRoute, task.title, task.work!.body!)}
                        >
                          转交调研交付
                        </button>
                      )}
                    </div>
                  </>
                )}
              </section>
            )
          })}
        </>
      )}
    </div>
  )
}
