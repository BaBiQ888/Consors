import { useState } from 'react'
import { ArrowUpRight, ChevronRight, NotebookTabs, RefreshCw, ShieldCheck } from 'lucide-react'
import type { Company } from './model'
import { phases, kinds, remaining, type Command, type Receipt } from './duty'
import { stages, cases } from './project'
import { gateway } from './pi'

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
    c.projects?.find((p) => p.id === target)?.title ||
    c.tasks.find((t) => t.id === target)?.title ||
    '执行记录'
  )
}
const name = (c: Company, id: string) => c.staff.find((x) => x.id === id)?.name || '原员工'
const count = (c: Company) =>
  c.duty?.ledger?.jobs.filter(
    (j) =>
      j.updated > (c.duty?.seen || 0) &&
      ['done', 'needsInput', 'failed', 'budget', 'uncertain'].includes(j.status),
  ).length || 0
export function BriefButton({ c, error, open }: { c: Company; error: string; open: () => void }) {
  const n = count(c)
  const pending = c.duty?.pending || []
  const jobs = c.duty?.ledger?.jobs || []
  const waiting = jobs.find((r) => r.status === 'budget')
  const sending = pending.some((x) => !jobs.some((r) => r.id === x.id))
  const label =
    error ||
    (waiting
      ? '额度不足，点击处理'
      : sending
        ? '正在确认接单，请勿关页'
        : pending.length
          ? pending.length + ' 项后台执行中'
          : n
            ? n + ' 条新进展'
            : '本机值班中')
  return (
    <button
      type="button"
      aria-label="秘书简报"
      className={'duty-link' + (error || waiting ? ' alert' : '')}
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
function cost(r: Receipt) {
  if (r.actual != null) return '账单 ' + money(r.actual)
  if (r.estimate != null) return '估算 ' + money(r.estimate)
  if (r.called) return '费用未知' + (r.reserveUSD == null ? '' : ' · 暂留 ' + money(r.reserveUSD))
  if (r.reserved || r.status === 'budget')
    return r.reserveUSD == null ? '单价未知' : (r.reserved ? '预留 ' : '需预留 ') + money(r.reserveUSD)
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
  c: Company
  error: string
  now: number
  command: (cmd: Command) => Promise<boolean>
  jump: (target: string) => void
  mark: () => void
}
export function DutyPanel({ c, error, now, command, jump, mark }: Props) {
  const [costs, showCosts] = useState(false)
  const [target, select] = useState('')
  const [person, filter] = useState('')
  const [busy, setBusy] = useState(false)
  const ledger = c.duty?.ledger
  const limits = ledger?.limits
  const cap = limits?.[target] || limits?.['']
  const all = ledger?.jobs || []
  const jobs = all.filter(
    (r) =>
      (!target || r.target === target) &&
      (!person || r.owner === person || r.designer === person || r.team?.includes(person)),
  )
  const billed = jobs.filter((r) => r.called && (!person || r.owner === person))
  const actual = billed.reduce((s, r) => s + (r.actual || 0), 0)
  const estimated = billed.reduce((s, r) => s + (r.actual == null ? r.estimate || 0 : 0), 0)
  const unknown = billed.filter((r) => r.actual == null && r.estimate == null).length
  const targets = [...(c.projects || []), ...c.tasks.filter((t) => t.work)]
  const run = async (cmd: Command) => {
    setBusy(true)
    try {
      await command(cmd)
    } finally {
      setBusy(false)
    }
  }
  const waiting = all.filter((r) => r.status === 'budget')
  const missing = c.duty?.pending.filter((x) => !all.some((r) => r.id === x.id)) || []
  const decisions = c.projects?.filter((x) => x.stage === 'decision') || []
  return (
    <section className="duty-panel">
      <div className="duty-tabs">
        <button aria-pressed={!costs} onClick={() => showCosts(false)}>
          工作简报
        </button>
        <button aria-pressed={costs} onClick={() => showCosts(true)}>
          预算与用量
        </button>
        <button
          className="icon"
          aria-label="刷新简报"
          disabled={busy}
          onClick={() => run({ action: 'sync' })}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}。请保留当前存档，不要重复派工。
        </p>
      )}
      {!costs ? (
        <>
          <div className="duty-lead">
            <strong>
              {c.name} · {count(c) ? count(c) + ' 条新进展' : '值班记录'}
            </strong>
            <p>
              本机服务保持运行时，关页后会继续已接单的工作。需你拍板、补资料或验收时，员工会等你回来。
            </p>
            {count(c) > 0 && (
              <button className="link" onClick={mark}>
                标为已读
              </button>
            )}
          </div>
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
                  {!cases(p).length ? '待拍板 · 故事方案还需要案例与出处' : '待拍板 · 请决定开场方向'}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {!all.length && !decisions.length && !missing.length && (
            <p className="description">
              从“新建协作项目”开始，确认派工后，编辑和设计师的交接记录会出现在这里。你也可以给一名员工发送私聊任务。
            </p>
          )}
        </>
      ) : (
        <>
          <div className="duty-select">
            <select aria-label="按项目查看" value={target} onChange={(e) => select(e.target.value)}>
              <option value="">全公司</option>
              {targets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <select aria-label="按员工查看" value={person} onChange={(e) => filter(e.target.value)}>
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
              模型请求<b>{billed.length} 次</b>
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
      {waiting.length > 0 && (
        <small className="duty-warning">
          有 {waiting.length} 项等待额度。调整预算后，请逐项确认继续。
        </small>
      )}
      {(costs ? jobs : [...waiting, ...all.filter((r) => r.status !== 'budget')]).map((r) => {
        const onlyDesigner = !!person && r.designer === person && r.owner !== person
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
                {kinds[r.kind]} · {name(c, r.owner)}
                {r.designer ? ' → ' + name(c, r.designer) : r.team ? '等 ' + r.team.length + ' 人' : ''}
              </b>
              <small className={'duty-phase ' + r.status}>{phases[r.status]}</small>
            </div>
            <button className="link" onClick={() => jump(r.target)}>
              {title(c, r.target)}
              <ArrowUpRight size={14} />
            </button>
            <small>
              {stamp(r.updated)} · {onlyDesigner ? '本地排版 · 未调用模型' : r.name + ' · ' + cost(r)}
              {r.status === 'done' && r.kind !== 'reply' ? ' · ' + state : ''}
            </small>
            {r.message && <p>{r.message}</p>}
            {r.status === 'budget' && (
              <div className="duty-ops">
                {!costs && (
                  <button
                    className="link"
                    onClick={() => {
                      select('')
                      showCosts(true)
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
