import { AutonomousSchedules } from './AutonomousSchedules'
import { useState } from 'react'
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Download,
  Pause,
  Play,
  Plus,
  RefreshCw,
} from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { phases } from '../../platform/application/duty'
import { profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import { execute } from '../../../../shared/application/execution'
import { uid } from '../../../../shared/domain/office/journal'
import { sampleText, samplePrompt } from '../../../../shared/domain/platform/work'
import {
  cadence,
  daily,
  day,
  receiveCycle,
  repetition,
  stamp,
  week,
  type ScheduleBase,
  type ScheduleCommand,
} from '../../../../shared/domain/employees/operations'

function saveMarkdown(name: string, body: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([body], { type: 'text/markdown;charset=utf-8' }))
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export default function M12({
  c,
  notify,
  duty,
  mutate,
  openTask,
  openBudget,
  canWrite,
  share,
  seed,
}: ModuleProps) {
  const staff = c.staff.filter((s) => profileOf(s).tools.includes('build_brief'))
  const [page, setPage] = useState(seed ? '周期任务' : '今日计划')
  const [editing, edit] = useState(!!seed)
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<ScheduleBase>(() => ({
    title: seed ? seed.name.slice(0, 60) : '值班交接简报',
    owner: staff[0]?.id || '',
    cadence: 'workdays',
    time: '08:30',
    weekday: 1,
    mode: seed ? 'text' : 'activity',
    prompt: seed ? '提炼资料要点与待跟进事项' : '总结近一天的值班进度和需要跟进的任务',
  }))
  const [text, setText] = useState(seed?.text || '')
  const [authorized, grant] = useState(false)
  const [id, setId] = useState(uid)
  const report = daily(c)
  const ledger = c.duty?.ledger
  const plans = ledger?.schedules || []
  const cycles = (ledger?.jobs || []).filter((r) => r.cycle)
  const person = staff.find((s) => s.id === draft.owner)
  const name = (id: string) => c.staff.find((s) => s.id === id)?.name || '原员工'
  const file = report.today + '-CEO晨报与员工日报.md'
  const today = report.upcoming.filter((s) => day(s.next!) === report.today)
  const next = report.upcoming[0]
  const editDraft = (patch: Partial<ScheduleBase>) => {
    setDraft({ ...draft, ...patch })
    grant(false)
    setId(uid())
    setError('')
  }
  const ready =
    !busy &&
    !!person &&
    !!draft.title.trim() &&
    !!draft.prompt.trim() &&
    !!draft.time &&
    authorized &&
    (draft.mode === 'activity' || (!!text.trim() && text.length <= 8000))
  const update = async (cmd: ScheduleCommand | { action: 'sync' }, message: string) => {
    if (!duty || busy) return
    setBusy(true)
    setError('')
    try {
      if (await duty.request(c.id, cmd)) {
        notify(message)
        setConfirm('')
        if (cmd.action === 'schedule' && cmd.operation === 'create') {
          grant(false)
          edit(false)
          setText('')
          setId(uid())
        }
      } else setError('本机服务未确认，请保留当前输入并刷新计划状态。')
    } finally {
      setBusy(false)
    }
  }
  const submit = async () => {
    if (!person || !ready) return
    const profile = { model: null, system: '', tools: profileOf(person).tools }
    const input = {
      ...draft,
      title: draft.title.trim(),
      prompt: draft.prompt.trim(),
      role: person.role,
      engine: 'extract' as const,
      authorized,
      profile,
      text: draft.mode === 'text' ? text : undefined,
    }
    if (duty)
      return update({ action: 'schedule', operation: 'create', id, input }, '本机已接收周期计划')
    // A standalone page can run the exact local Pi extractor once, but cannot
    // own a clock after the tab is closed. No recurring grant is saved here.
    setBusy(true)
    setError('')
    try {
      validateAccess(profile, 'private', 'extract')
      const now = Date.now(),
        task = uid(),
        attempt = uid()
      const own = c.tasks.filter(
        (t) => t.owner === person.id && t.work && (t.work.finished || t.started) > now - 86400000,
      )
      const source =
        draft.mode === 'text'
          ? { id: uid(), name: '试跑资料.md', text }
          : {
              id: uid(),
              name: '本人任务摘要.md',
              text:
                '本人最近 24 小时更新的任务共 ' +
                own.length +
                ' 项。\n' +
                '完成交付 ' +
                own.filter((t) => t.work?.body).length +
                ' 项，需跟进 ' +
                own.filter((t) => t.state === 'failed' || t.state === 'blocked').length +
                ' 项。',
            }
      const result = await execute(
        {
          id: attempt,
          kind: 'private',
          target: task,
          source,
          role: person.role,
          name: '单次试跑 · 本地 Pi',
          engine: 'extract',
          prompt: input.prompt,
          profile,
          scope: { company: c.id, owner: person.id, source: source.id, task },
        },
        new AbortController().signal,
      )
      if (
        mutate((company) => {
          if (
            company.id !== c.id ||
            !receiveCycle(
              company,
              {
                id: attempt,
                target: task,
                kind: 'private',
                name: '单次试跑 · 本地 Pi',
                owner: person.id,
                status: 'done',
                created: now,
                updated: Date.now(),
                engine: 'extract',
                cycle: {
                  id,
                  slot: now,
                  title: input.title,
                  prompt: input.prompt,
                  manual: true,
                  sourceName: source.name,
                  sourceSize: source.text.length,
                },
              },
              result,
            )
          )
            throw Error('员工或公司已变更，无法写入本次交付')
        }, '试跑完成，已生成待验收文件')
      ) {
        grant(false)
        edit(false)
        setPage('今日计划')
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const newPlan = () => {
    setPage('周期任务')
    edit(true)
    setError('')
    grant(false)
  }
  const rows = (entries: ReturnType<typeof daily>['pending']) =>
    entries.map((a, i) => (
      <div key={i} className="m12-entry">
        <span>{a.text}</span>
        {a.task && (
          <button className="ws-btn" onClick={() => openTask(a.task!)}>
            查看
            <ArrowUpRight />
          </button>
        )}
      </div>
    ))
  return (
    <section className="ws-stack m12">
      <div className="ws-card m12-brief">
        <div className="ws-row">
          <h3>CEO 晨报 · {report.today}</h3>
          <button className="ws-btn" onClick={() => saveMarkdown(file, report.output)}>
            <Download />
            下载日报
          </button>
          <button className="ws-btn" onClick={() => share(18, file, report.output)}>
            转到文档
          </button>
          {duty && (
            <button
              className="ws-btn"
              disabled={busy}
              onClick={() => update({ action: 'sync' }, '已同步本机计划')}
            >
              <RefreshCw />
              同步
            </button>
          )}
        </div>
        <div className="m12-stats">
          <div>
            <b>{report.shipped.length}</b>
            <small>近 24 小时任务交稿</small>
          </div>
          <div>
            <b>{report.pending.length}</b>
            <small>待你处理</small>
          </div>
          <div>
            <b>{today.length}</b>
            <small>今日余下计划</small>
          </div>
          <div>
            <b>{report.calls.length}</b>
            <small>近 24 小时模型请求</small>
          </div>
        </div>
        <p className="ws-muted">
          {next
            ? '下一项 · ' + stamp(next.next!) + '　' + name(next.owner) + ' · ' + next.title
            : duty
              ? '当前没有启用的周期计划。保存后可关闭页面，请保持电脑唤醒且本机服务运行。'
              : '单文件版可查看日报并试跑一次。在运行包目录执行 make start，并在服务页创建计划，才能关页定时执行。'}
        </p>
      </div>
      <div className="ws-row m12-tabs">
        {['今日计划', '周期任务', '员工日报'].map((x) => (
          <button key={x} aria-pressed={x === page} className="ws-btn" onClick={() => setPage(x)}>
            {x}
          </button>
        ))}
        {(!editing || page !== '周期任务') && (
          <button className="ws-primary" onClick={newPlan}>
            <Plus />
            新建周期任务
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="m12-error">
          {error}
        </p>
      )}
      {page === '今日计划' && (
        <>
          <div className="ws-card ws-stack">
            <div className="ws-row">
              <h3>待你处理</h3>
              {duty && (
                <button className="ws-btn" onClick={openBudget}>
                  秘书简报与预算
                </button>
              )}
            </div>
            {!report.pending.length && (
              <p className="ws-muted">当前没有待验收、需决策或执行异常的项目。</p>
            )}
            {rows(report.pending)}
          </div>
          <div className="ws-card ws-stack">
            <h3>今天的工作安排</h3>
            {report.staff.map((s) => (
              <div key={s.id} className="m12-line">
                <b>{s.name}</b>
                <span>
                  {s.entries
                    .filter((a) => a.scheduled)
                    .map((a) => a.text)
                    .join('，') || '暂无待执行工作'}
                </span>
              </div>
            ))}
            {!report.staff.length && <p className="ws-muted">先在员工页招聘一名员工。</p>}
          </div>
          {!!report.shipped.length && (
            <div className="ws-card ws-stack">
              <h3>近 24 小时任务交稿</h3>
              {rows(
                report.shipped.map((t) => ({
                  text: name(t.owner) + ' · ' + t.title,
                  at: t.created,
                  task: t.id,
                })),
              )}
            </div>
          )}
        </>
      )}
      {page === '周期任务' && (
        <>
          <AutonomousSchedules
            key={c.id}
            c={c}
            duty={duty}
            mutate={mutate}
            notify={notify}
            openBudget={openBudget}
            canWrite={canWrite}
          />
          {editing && (
            <div className="ws-card ws-stack">
              <div className="ws-row">
                <h3>{duty ? '设置周期计划' : '单次试跑'}</h3>
                <button
                  className="ws-btn"
                  onClick={() => {
                    setText(sampleText)
                    editDraft({ title: '选题会交接简报', mode: 'text', prompt: samplePrompt })
                  }}
                >
                  载入选题会示例
                </button>
              </div>
              <div className="m12-fields">
                <label>
                  任务名
                  <input
                    value={draft.title}
                    maxLength={60}
                    onChange={(e) => editDraft({ title: e.target.value })}
                  />
                </label>
                <label>
                  执行员工
                  <select
                    value={draft.owner}
                    onChange={(e) => editDraft({ owner: e.target.value })}
                  >
                    {!person && <option value="">请选择员工</option>}
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {s.role}
                      </option>
                    ))}
                  </select>
                </label>
                {duty && (
                  <>
                    <label>
                      执行周期
                      <select
                        value={draft.cadence}
                        onChange={(e) =>
                          editDraft({ cadence: e.target.value as ScheduleBase['cadence'] })
                        }
                      >
                        {Object.entries(cadence).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    {draft.cadence === 'weekly' && (
                      <label>
                        星期
                        <select
                          value={draft.weekday}
                          onChange={(e) => editDraft({ weekday: Number(e.target.value) })}
                        >
                          {week.map((w, n) => (
                            <option key={w} value={n}>
                              星期{w}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      本机时间
                      <input
                        type="time"
                        value={draft.time}
                        onChange={(e) => editDraft({ time: e.target.value })}
                      />
                    </label>
                  </>
                )}
              </div>
              {!person && <p className="m12-error">请先选择开启「私聊摘录」权限的员工。</p>}
              <label>
                任务要求
                <input
                  value={draft.prompt}
                  maxLength={400}
                  onChange={(e) => editDraft({ prompt: e.target.value })}
                />
              </label>
              <label>
                资料范围
                <select
                  value={draft.mode}
                  onChange={(e) => editDraft({ mode: e.target.value as ScheduleBase['mode'] })}
                >
                  <option value="activity">
                    {duty
                      ? '本人近 24 小时的值班状态 · 每次更新，排除周期任务'
                      : '本人近 24 小时的任务统计'}
                  </option>
                  <option value="text">固定文本快照 · 手动填写</option>
                </select>
              </label>
              {draft.mode === 'text' && (
                <label>
                  授权文本 · {text.length} / 8000 字符
                  <textarea
                    rows={4}
                    value={text}
                    maxLength={8000}
                    onChange={(e) => {
                      setText(e.target.value)
                      editDraft({})
                    }}
                  />
                </label>
              )}
              <p className="ws-muted">
                本地 Pi 按要求摘录原句，不调用模型，不对外发送。
                {duty
                  ? '计划与固定资料保存在本机，直到你撤销。暂停保留授权，恢复从下次计划时间开始。'
                  : '只生成一份待验收文件，不会创建定时计划。'}
              </p>
              <label className="m12-consent">
                <input
                  type="checkbox"
                  checked={authorized}
                  onChange={(e) => grant(e.target.checked)}
                />
                允许{person?.name || '该员工'}
                {duty ? '按计划反复读取所选资料，直到撤销' : '只读取本次资料'}
              </label>
              <div className="ws-row">
                <button className="ws-primary" disabled={!ready} onClick={submit}>
                  <Check />
                  {duty ? '保存并启用' : '立即试跑'}
                </button>
                <button
                  className="ws-btn"
                  disabled={busy}
                  onClick={() => {
                    edit(false)
                    grant(false)
                    setError('')
                  }}
                >
                  取消
                </button>
              </div>
            </div>
          )}
          {!plans.length && !editing && (
            <div className="ws-card ws-stack">
              <h3>还没有周期任务</h3>
              <p className="ws-muted">
                可安排员工在每个工作日早晨整理自己的值班记录，或定期摘录一份固定资料。
              </p>
            </div>
          )}
          {plans.filter((p) => p.mode !== 'autonomous').map((p) => {
            const paused = p.next === null
            const last = cycles.find((r) => r.cycle!.id === p.id)
            return (
              <div key={p.id} className="ws-card ws-stack">
                <div className="ws-row">
                  <CalendarClock />
                  <h3>{p.title}</h3>
                  <span>{paused ? '已暂停' : '下次 ' + stamp(p.next!)}</span>
                </div>
                <p>
                  {name(p.owner)} · {repetition(p)} ·{' '}
                  {p.mode === 'text'
                    ? '固定文本'
                    : p.mode === 'watch'
                      ? '自主调度 · 本人异常变化时交稿'
                      : '本人值班记录'}
                </p>
                <p className="ws-muted">{p.prompt}</p>
                {last && (
                  <small>
                    上次{last.cycle!.manual ? '试跑' : '执行'} · {stamp(last.updated)} ·{' '}
                    {phases[last.status]} {last.message}
                  </small>
                )}
                <div className="ws-row">
                  {!paused && (
                    <button
                      className="ws-btn"
                      disabled={busy}
                      onClick={() =>
                        update(
                          { action: 'schedule', id: p.id, operation: 'preview', run: uid() },
                          '已提交试跑，下次时间不变',
                        )
                      }
                    >
                      <Play />
                      立即试跑
                    </button>
                  )}
                  <button
                    className="ws-btn"
                    disabled={busy}
                    onClick={() =>
                      update(
                        { action: 'schedule', id: p.id, operation: paused ? 'resume' : 'pause' },
                        paused ? '计划已恢复' : '计划已暂停',
                      )
                    }
                  >
                    {paused ? <Play /> : <Pause />}
                    {paused ? '恢复计划' : '暂停计划'}
                  </button>
                  {confirm !== p.id && (
                    <button className="ws-btn" disabled={busy} onClick={() => setConfirm(p.id)}>
                      撤销授权
                    </button>
                  )}
                </div>
                {confirm === p.id && (
                  <div className="ws-row">
                    <span>撤销将清除计划和原始快照，已交付的文件保留。</span>
                    <button
                      className="ws-btn"
                      disabled={busy}
                      onClick={() =>
                        update(
                          { action: 'schedule', id: p.id, operation: 'revoke' },
                          '已撤销周期授权',
                        )
                      }
                    >
                      确认撤销
                    </button>
                    <button className="ws-btn" disabled={busy} onClick={() => setConfirm('')}>
                      保留
                    </button>
                  </div>
                )}
              </div>
            )
          })}
          {!!cycles.length && (
            <div className="ws-card ws-stack">
              <h3>最近 20 次执行</h3>
              {rows(
                cycles.slice(0, 20).map((r) => ({
                  text:
                    stamp(r.updated) +
                    ' · ' +
                    r.cycle!.title +
                    (r.cycle!.manual ? '（试跑）' : '') +
                    ' · ' +
                    phases[r.status],
                  task: c.tasks.some((t) => t.id === r.target) ? r.target : undefined,
                  at: r.updated,
                })),
              )}
            </div>
          )}
        </>
      )}
      {page === '员工日报' && (
        <>
          <p className="ws-muted">
            含今日新增或交付的工作、仍在处理的任务与项目，以及今天余下的周期计划。演示任务不计入。
          </p>
          {report.staff.map((s) => (
            <div className="ws-card ws-stack" key={s.id}>
              <h3>
                {s.name} · 今日模型请求 {s.attempts} 次
              </h3>
              {s.entries.length ? rows(s.entries) : <p className="ws-muted">暂无工作记录。</p>}
            </div>
          ))}
          {!report.staff.length && <p>这家公司还没有员工。</p>}
        </>
      )}
    </section>
  )
}
