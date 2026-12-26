import { staffRecord } from '../../../../shared/domain/office/journal'
import { useEffect, useMemo, useState } from 'react'
import { briefPage, historyPage, type HistoryPage } from '../application/briefing'
import { ArrowUpRight, ChevronRight, NotebookTabs, RefreshCw, ShieldCheck } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import {
  phases,
  kinds,
  remaining,
  uncertainCallCost,
  type Command,
  type Receipt,
} from '../application/duty'
import { stages, cases } from '../../../../shared/domain/collaboration/project'
import { gateway } from '../../employees/application/pi'

const money = (n: number) => '$' + (n / 1e6).toFixed(6).replace(/0{1,4}$/, '')
const stamp = (t: number) =>
  new Date(t).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
const elapsed = (ms: number) =>
  ms < 1000
    ? '不足 1 秒'
    : ms < 60000
      ? Math.floor(ms / 1000) + ' 秒'
      : ms < 36e5
        ? Math.floor(ms / 60000) + ' 分钟'
        : (ms / 36e5).toFixed(1) + ' 小时'
function title(c: Company, target: string) {
  return (
    c.goalProjects?.find((p) => p.id === target)?.title ||
    c.projects?.find((p) => p.id === target)?.title ||
    c.tasks.find((t) => t.id === target)?.title ||
    c.m16?.meetings.find((m) => m.id === target)?.title ||
    c.m13?.runs.find((r) => r.id === target)?.goal ||
    c.duty?.ledger?.teams?.find((r) => r.id === target)?.goal ||
    (target.startsWith('m30') ? '模型验收' : '工作台执行记录')
  )
}
const name = (c: Company, id: string) => staffRecord(c, id)?.name || '原员工'
const reportable = new Set(['done', 'needsInput', 'failed', 'budget', 'uncertain'])
function count(c: Company) {
  const seen = c.duty?.seen || 0
  const tasks = new Set(c.tasks.map((t) => t.id))
  return (
    c.duty?.ledger?.jobs.reduce(
      (n, j) => {
        if (j.updated <= seen || !reportable.has(j.status)) return n
        if (j.status === 'done' && ['private', 'agent', 'reply'].includes(j.kind) && !tasks.has(j.target))
          return n
        return n + 1
      },
      0,
    ) || 0
  )
}
export function BriefButton({ c, error, open }: { c: Company; error: string; open: () => void }) {
  const n = count(c)
  const pending = c.duty?.pending || []
  const jobs = c.duty?.ledger?.jobs || []
  const teams = c.duty?.ledger?.teams || []
  const running = pending.length + teams.length
  const waiting =
    jobs.find((r) => r.status === 'budget') || teams.some((t) => t.status === 'budget')
  const interrupted = teams.some((t) => t.status === 'interrupted')
  const sending = pending.some((x) => !jobs.some((r) => r.id === x.id))
  const label =
    error ||
    (waiting
      ? '额度不足，点击处理'
      : interrupted
        ? '协作中断，请核对'
        : sending
          ? '正在确认接单，请勿关页'
          : running
            ? running + ' 项后台执行中'
            : n
              ? n + ' 条新进展'
              : '本机值班中')
  return (
    <button
      type="button"
      aria-label="秘书简报"
      className={'duty-link' + (error || waiting || interrupted ? ' alert' : '')}
      onClick={open}
    >
      <NotebookTabs size={17} />
      <b>秘书简报</b>
      <span>{label}</span>
      <ChevronRight size={15} />
    </button>
  )
}
export function BudgetNote({ c, target }: { c: Company; target?: string }) {
  return (
    <small className="budget-note">
      <ShieldCheck size={15} />
      本机接单后可关页 ·{' '}
      {gateway()
        ? '模型可用 ' + remaining(c, target) + ' 次，预算在秘书简报中设置'
        : '本地执行，不调用模型'}
    </small>
  )
}
function cost(
  r: Pick<Receipt, 'actual' | 'estimate' | 'called' | 'reserveUSD' | 'reserved' | 'status'>,
) {
  if (r.actual != null) return '账单 ' + money(r.actual)
  if (r.estimate != null) return '估算 ' + money(r.estimate)
  if (r.called) return '费用未知' + (r.reserveUSD == null ? '' : ' · 暂留 ' + money(r.reserveUSD))
  if (r.reserved || r.status === 'budget')
    return r.reserveUSD == null
      ? '单价未知'
      : (r.reserved ? '预留 ' : '需预留 ') + money(r.reserveUSD)
  return '未调用模型'
}
function stats(c: Company, id: string, now: number) {
  const p = c.projects?.find((x) => x.id === id)
  if (!p) return null
  const review = p.review
  const approval = review?.approvals.at(-1)
  const end =
    p.stage === 'archived' ? approval?.at : p.stage === 'cancelled' ? p.posts.at(-1)?.time : now
  const last = review?.versions.at(-1)
  const wait =
    last && end && (p.stage === 'review' || p.stage === 'archived') && !review?.pending
      ? ' · 等待验收 ' + elapsed(end - last.at)
      : ''
  return (
    <p className="description">
      {stages[p.stage]}
      {p.stage === 'archived' ? ' V' + approval?.version : ''} · 总耗时{' '}
      {elapsed((end || now) - p.created)}
      {wait} · 返工 {review?.versions.filter((v) => v.kind === 'revision').length || 0} 次
    </p>
  )
}
type Props = {
  budgetFirst?: boolean
  budgetTarget?: string
  c: Company
  error: string
  now: number
  command: (cmd: Command) => Promise<boolean>
  jump: (target: string) => void
  mark: () => void
}
export function DutyPanel({ c, error, now, command, jump, mark, budgetFirst, budgetTarget }: Props) {
  const [tab, setTab] = useState<'work' | 'costs' | 'history'>(budgetFirst ? 'costs' : 'work')
  const [index, setIndex] = useState(0)
  const costs = tab === 'costs'
  const openTab = (next: typeof tab) => {
    setTab(next)
    setIndex(0)
  }
  const [target, select] = useState(() => budgetFirst &&
    c.goalProjects?.some((p) => p.id === budgetTarget) ? budgetTarget || '' : '')
  const [person, filter] = useState('')
  const [busy, setBusy] = useState(false)
  const ledger = c.duty?.ledger
  const limits = ledger?.limits
  const cap = limits?.[target] || limits?.['']
  const all = ledger?.jobs || []
  const page = useMemo(
    () => (tab === 'history' ? null : briefPage(all, costs, target, person, index)),
    [all, costs, target, person, index, tab],
  )
  const run = async (cmd: Command) => {
    setBusy(true)
    try {
      await command(cmd)
    } finally {
      setBusy(false)
    }
  }
  const tabs = (
    <div className="duty-tabs">
      <button aria-pressed={tab === 'work'} onClick={() => openTab('work')}>
        工作简报
      </button>
      <button aria-pressed={costs} onClick={() => openTab('costs')}>
        预算与用量
      </button>
      <button aria-pressed={tab === 'history'} onClick={() => openTab('history')}>
        历史回执
      </button>
      {tab !== 'history' && (
        <button
          className="icon"
          aria-label="刷新简报"
          disabled={busy}
          onClick={() => run({ action: 'sync' })}
        >
          <RefreshCw size={16} />
        </button>
      )}
    </div>
  )
  if (!page)
    return (
      <section className="duty-panel">
        {tabs}
        <DutyHistory key={c.id} c={c} />
      </section>
    )
  const { waiting, jobs, billed, actual, estimated, unknown } = page
  const unread = costs ? 0 : count(c)
  const targets = [
    ...(c.goalProjects || []),
    ...(c.projects || []),
    ...c.tasks.filter((t) => t.work),
    ...(c.m16?.meetings || []),
    ...(ledger?.teams || []).map((t) => ({ id: t.id, title: t.goal })),
    ...(c.m13?.runs || [])
      .filter((r) => !c.tasks.some((t) => t.id === r.id))
      .map((r) => ({ id: r.id, title: r.goal })),
  ]
  const missing = c.duty?.pending.filter((x) => !all.some((r) => r.id === x.id)) || []
  const decisions = c.projects?.filter((x) => x.stage === 'decision') || []
  return (
    <section className="duty-panel">
      {tabs}
      {error && (
        <p className="error" role="alert">
          {error}。请保留当前存档，不要重复派工。
        </p>
      )}
      {!costs ? (
        <>
          <div className="duty-lead">
            <strong>
              {c.name} · {unread ? unread + ' 条新进展' : '值班记录'}
            </strong>
            <p>
              本机服务保持运行时，关页后会继续已接单的工作。需你拍板、补资料或验收时，员工会等你回来。
            </p>
            {unread > 0 && (
              <button className="link" onClick={mark}>
                标为已读
              </button>
            )}
          </div>
          {ledger?.teams?.map((team) => (
            <div className="duty-row" key={team.id}>
              <strong>{team.goal}</strong>
              <p>
                团队协作 ·{' '}
                {team.status === 'budget'
                  ? '等待额度'
                  : team.status === 'interrupted'
                    ? '执行中断，请核对'
                    : team.phase}{' '}
                · 已请求 {team.calls} 次
              </p>
              <small>
                {team.members.map((id) => name(c, id)).join('、')} · 可在工作台「团队协作」查看进度
              </small>
            </div>
          ))}
          {missing.map((x) => (
            <div className="duty-row" key={x.id}>
              <strong>{title(c, x.target)}</strong>
              <p>还未确认接单，请保持页面打开并刷新简报。不会自动重发。</p>
              {now - x.sent > 5000 && (
                <button
                  className="link danger"
                  disabled={busy}
                  onClick={() => run({ action: 'stop', id: x.id })}
                >
                  停止并核对本次请求
                </button>
              )}
            </div>
          ))}
          {decisions.map((p) => (
            <button className="duty-action" onClick={() => jump(p.id)} key={p.id}>
              <span>
                {p.title}
                <small>
                  {!cases(p).length
                    ? '待拍板 · 故事方案还需要案例与出处'
                    : '待拍板 · 请决定开场方向'}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {!all.length && !decisions.length && !missing.length && !ledger?.teams?.length && (
            <p className="description">
              从“新建协作项目”开始，确认派工后，编辑和设计师的交接记录会出现在这里。你也可以给一名员工发送私聊任务。
            </p>
          )}
        </>
      ) : (
        <>
          <div className="duty-select">
            <select
              aria-label="按项目查看"
              value={target}
              onChange={(e) => {
                select(e.target.value)
                setIndex(0)
              }}
            >
              <option value="">全公司</option>
              {targets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <select
              aria-label="按员工查看"
              value={person}
              onChange={(e) => {
                filter(e.target.value)
                setIndex(0)
              }}
            >
              <option value="">全部员工</option>
              {c.staff.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {target && stats(c, target, now)}
          <div className="duty-totals">
            <span>
              模型请求<b>{billed} 次</b>
            </span>
            <span>
              已核账<b>{money(actual)}</b>
            </span>
            <span>
              未核估算<b>{money(estimated)}</b>
            </span>
            <span>
              未知费用<b>{unknown} 笔</b>
            </span>
          </div>
          {cap && (
            <form
              key={target + ':' + cap.calls + ':' + cap.usd}
              className="duty-budget"
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                void run({
                  action: 'limit',
                  target,
                  calls: Number(data.get('calls')),
                  usd: data.get('usd') === '' ? null : Math.round(Number(data.get('usd')) * 1e6),
                })
              }}
            >
              <b>
                {target ? '项目' : '公司'}累计预算 · 可用 {remaining(c, target)} 次
              </b>
              <small>
                全公司已用 {ledger?.totals.used} 次，预留 {ledger?.totals.held} 次。
                {target ? '项目和公司限额同时生效。' : ''}员工筛选仅用于查看记录。
              </small>
              <div className="duty-select">
                <label>
                  模型调用上限
                  <input
                    name="calls"
                    type="number"
                    required
                    min="0"
                    max="100000"
                    defaultValue={cap.calls}
                  />
                </label>
                <label>
                  预估上限（美元）
                  <input
                    name="usd"
                    type="number"
                    min="0"
                    max="1000000"
                    step="0.000001"
                    placeholder="不限金额"
                    defaultValue={cap.usd == null ? '' : cap.usd / 1e6}
                  />
                </label>
              </div>
              <small>
                {ledger?.prices
                  ? '默认模型每百万 Token 输入 $' +
                    ledger.prices[0] +
                    '，输出 $' +
                    ledger.prices[1] +
                    '。金额按输入字节和最大输出预留，实际以账单为准。'
                  : '未配置默认模型单价。设置金额上限后，未知价格的调用会暂停。'}{' '}
                本地任务免费，已发出的请求可能计费。修改上限只影响新预留。
              </small>
              <button className="primary wide" disabled={busy}>
                保存预算
              </button>
            </form>
          )}
        </>
      )}
      {waiting > 0 && (
        <small className="duty-warning">
          有 {waiting} 项等待额度。调整预算后，请逐项确认继续。
        </small>
      )}
      {page.last > 0 && (
        <div role="group" className="duty-pager" aria-label="简报回执翻页">
          <button
            className="secondary"
            disabled={!page.current}
            onClick={() => setIndex(page.current - 1)}
          >
            上一页
          </button>
          <small aria-live="polite">
            第 {page.current + 1} / {page.last + 1} 页 · 共 {page.total} 条
          </small>
          <button
            className="secondary"
            disabled={page.current === page.last}
            onClick={() => setIndex(page.current + 1)}
          >
            下一页
          </button>
        </div>
      )}
      {jobs.map((r) => {
        const onlyDesigner = !!person && r.designer === person && r.owner !== person
        const billing = costs && !onlyDesigner ? uncertainCallCost(r) : undefined
        const showBill =
          costs &&
          r.called &&
          !onlyDesigner &&
          ['done', 'needsInput', 'uncertain', 'cancelled', 'failed'].includes(r.status)
        const p = c.projects?.find((x) => x.id === r.target)
        const state = p
          ? stages[p.stage]
          : c.tasks.find((t) => t.id === r.target)?.state === 'done'
            ? '已验收'
            : '待验收'
        return (
          <article key={r.id} className="duty-row">
            <div className="line">
              <b>
                {r.kind === 'private' && !targets.some((t) => t.id === r.target) ? '员工聊天' : kinds[r.kind]} · {name(c, r.owner)}
                {r.designer
                  ? ' → ' + name(c, r.designer)
                  : r.team
                    ? '等 ' + r.team.length + ' 人'
                    : ''}
              </b>
              <small className={'duty-phase ' + r.status}>
                {r.status === 'done' ? '调用完成' : billing?.label ?? phases[r.status]}
              </small>
            </div>
            {targets.some((t) => t.id === r.target) ? (
              <button className="link" onClick={() => jump(r.target)}>
                {title(c, r.target)}
                <ArrowUpRight size={14} />
              </button>
            ) : (
              <p>{title(c, r.target)}</p>
            )}
            <small>
              {stamp(r.updated)} ·{' '}
              {onlyDesigner ? '本地排版 · 未调用模型' : r.name + ' · ' + cost(r)}
              {r.status === 'done' &&
              r.kind !== 'reply' &&
              (p || c.tasks.some((t) => t.id === r.target))
                ? ' · ' + state
                : ''}
            </small>
            {r.message && <p>{r.message}</p>}
            {r.status === 'budget' && (
              <div className="duty-ops">
                {!costs && (
                  <button
                    className="link"
                    onClick={() => {
                      select('')
                      openTab('costs')
                    }}
                  >
                    调整预算
                  </button>
                )}
                <button
                  className="link"
                  disabled={busy || !remaining(c, r.target)}
                  onClick={() => run({ action: 'resume', id: r.id })}
                >
                  继续本次授权
                </button>
                <button
                  className="link danger"
                  disabled={busy}
                  onClick={() => run({ action: 'stop', id: r.id })}
                >
                  停止本次执行
                </button>
              </div>
            )}
            {costs && (
              <details>
                <summary>执行明细{showBill ? '与核账' : ''}</summary>
                <small>
                  执行编号 {r.id} · 提交于 {stamp(r.created)}
                  {r.started
                    ? ' · 用时 ' +
                      elapsed(
                        (['calling', 'running', 'designing'].includes(r.status) ? now : r.updated) -
                          r.started,
                      )
                    : ''}
                </small>
                {r.called && !onlyDesigner && (
                  <small>
                    输入 {r.usage?.input ?? '未知'} / 输出 {r.usage?.output ?? '未知'} Token ·{' '}
                    {r.reserveUSD == null ? '单价未知' : '原预留 ' + money(r.reserveUSD)}
                  </small>
                )}
                {!!showBill && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      void run({
                        action: 'bill',
                        id: r.id,
                        usd: Math.round(Number(new FormData(e.currentTarget).get('bill')) * 1e6),
                      })
                    }}
                  >
                    <label>
                      实际账单（美元）
                      <input
                        name="bill"
                        type="number"
                        required
                        min="0"
                        max="1000000"
                        step="0.000001"
                        defaultValue={r.actual == null ? '' : r.actual / 1e6}
                      />
                    </label>
                    <button disabled={busy} className="secondary">
                      确认金额
                    </button>
                  </form>
                )}
              </details>
            )}
          </article>
        )
      })}
    </section>
  )
}

// Keep only the current page of summaries. Older cursors expire locally too,
// so a very long session never retains an unbounded navigation stack.
const maxPrevious = 64
type Location = { number: number; cursors: (string | undefined)[] }
const firstPage = (): Location => ({ number: 1, cursors: [undefined] })
function DutyHistory({ c }: { c: Company }) {
  const [location, setLocation] = useState(firstPage)
  const [page, setPage] = useState<HistoryPage>()
  const [error, setError] = useState('')
  const { cursors, number } = location
  const loading = !page && !error
  function visit(next: Location) {
    setPage(undefined)
    setError('')
    setLocation(next)
  }
  useEffect(() => {
    const request = new AbortController()
    historyPage(c.id, location.cursors.at(-1), request.signal).then(
      (next) => {
        if (!request.signal.aborted) setPage(next)
      },
      (err) => {
        if (request.signal.aborted) return
        setError(
          err instanceof Error && /^(页面授权|翻页信息|回执分页)/.test(err.message)
            ? err.message
            : '暂时无法读取历史回执，请检查本机服务后刷新。',
        )
      },
    )
    return () => request.abort()
  }, [c.id, location])
  return (
    <>
      <div className="duty-lead">
        <div className="line">
          <strong>{c.name} · 历史回执</strong>
          <button className="link" onClick={() => visit(firstPage())}>
            <RefreshCw size={14} /> 刷新至首页
          </button>
        </div>
        <p>按入队时间从新到旧排列。这里仅供查阅，核账请到「预算与用量」。</p>
      </div>
      <div role="group" className="duty-pager" aria-label="历史回执翻页">
        <button
          className="secondary"
          disabled={loading || cursors.length < 2}
          onClick={() => visit({ number: number - 1, cursors: cursors.slice(0, -1) })}
        >
          上一页
        </button>
        <small role="status">{loading ? '正在读取回执…' : '第 ' + number + ' 页'}</small>
        <button
          className="secondary"
          disabled={!page?.nextCursor}
          onClick={() => {
            if (page?.nextCursor)
              visit({
                number: number + 1,
                cursors: [...cursors.slice(-maxPrevious), page.nextCursor],
              })
          }}
        >
          下一页
        </button>
      </div>
      {number > 1 && cursors.length === 1 && (
        <small>已到本次保留的翻页起点。可刷新至首页查看最新记录。</small>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {page && !page.jobs.length && <p className="description">当前公司暂无历史回执。</p>}
      {page?.jobs.map((r) => (
        <article className="duty-row" key={r.id}>
          <div className="line">
            <b>
              {r.kind ? kinds[r.kind] : '执行记录'}
              {r.owner && ' · ' + name(c, r.owner)}
            </b>
            <small className={'duty-phase ' + r.status}>{phases[r.status]}</small>
          </div>
          {r.target && <p>{title(c, r.target)}</p>}
          <small>
            {stamp(r.updated)} 更新 · {cost(r)}
          </small>
          <small>执行编号 {r.id}</small>
        </article>
      ))}
    </>
  )
}
