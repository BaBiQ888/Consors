import { useState, useEffect, useRef } from 'react'
import { Calculator, ExternalLink, Download, RefreshCw, ReceiptText } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import { enterprise, useTenants, getTenant } from '../hooks/enterprise'
import { cloudToken, currentSession } from '../../platform/application/cloud'
import {
  type Bill61,
  type Plan61,
  defaultPlan61,
  estimate61,
  states61,
  csv61,
  usd61,
  hostedURL61,
} from '../application/billing'

const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
const labels = { checkout: '创建结账链接', cancel: '到期取消续订', sync: '上报超额用量' }
type Action = keyof typeof labels
function Calculator61({ plan = defaultPlan61 }: { plan?: Plan61 }) {
  const [value, write] = useState('')
  const [result, show] = useState<ReturnType<typeof estimate61>>()
  return (
    <section className="ws-card ws-stack">
      <h3>
        <Calculator size={17} /> 用量试算
      </h3>
      <p className="ws-muted">
        团队版每月 {usd61(plan.base)}，含 {plan.included} 个成功任务。超出部分每个{' '}
        {usd61(plan.extra)}。以下试算不会创建订单或上报用量。
      </p>
      <div className="ws-row">
        <label className="ws-field">
          预计每个订阅周期的成功任务数
          <input
            aria-label="试算任务数"
            type="text"
            inputMode="numeric"
            maxLength={8}
            value={value}
            onChange={(e) => {
              write(e.target.value)
              show(undefined)
            }}
          />
        </label>
        <button
          className="ws-btn"
          disabled={!estimate61(value, plan)}
          onClick={() => show(estimate61(value, plan))}
        >
          试算费用
        </button>
      </div>
      {value && !estimate61(value, plan) && <small role="alert">填写最多八位非负整数。</small>}
      {result && (
        <p role="status" className="m61-quote">
          基础费 {usd61(plan.base)} ＋ 超出 {result.over} 个 × {usd61(plan.extra)} ＝{' '}
          <b>{usd61(result.cents)} / 月</b>
        </p>
      )}
    </section>
  )
}

function Ledger({ tenant, name }: { tenant: string; name: string }) {
  const [bill, show] = useState<Bill61>()
  const [pending, prompt] = useState<Action>()
  const [approved, allow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const [link, setLink] = useState('')
  const [note, tell] = useState('')
  const inFlight = useRef<AbortController | null>(null)
  const plan = bill?.plan ?? defaultPlan61
  const expected = Math.min(10, bill?.ready ?? 0)
  function decline() {
    prompt(undefined)
    allow(false)
  }
  function select(op: Action) {
    decline()
    setLink('')
    warn('')
    tell('')
    prompt(op)
  }
  async function run(op: Action | 'summary') {
    if (inFlight.current || getTenant() !== tenant) return
    if (op !== 'summary' && (!approved || !bill || pending !== op)) return
    const controller = new AbortController()
    inFlight.current = controller
    setBusy(true)
    warn('')
    tell('')
    decline()
    setLink('')
    try {
      const command =
        op === 'summary'
          ? { op, tenant }
          : {
              op,
              tenant,
              revision: bill!.revision,
              approved: true,
              ...(op === 'sync' ? { quote: bill!.quote } : {}),
            }
      const response = await enterprise<Bill61 | { url: string }>(61, command, controller.signal)
      if (controller.signal.aborted || getTenant() !== tenant) return
      if (op === 'checkout' && 'url' in response) {
        setLink(hostedURL61(response.url))
        show(undefined)
      } else if ('tenant' in response && response.tenant === tenant) {
        show(response)
        if (op === 'sync') tell('上报完毕。最终计费请核对支付平台账单。')
        if (op === 'cancel') tell('已收到取消续订确认。')
      } else throw Error('账单来源已变化，请刷新。')
    } catch (e) {
      if (!controller.signal.aborted) {
        show(undefined)
        warn(e instanceof Error ? e.message : '账单不可用。')
      }
    } finally {
      if (inFlight.current === controller) {
        inFlight.current = null
        setBusy(false)
      }
    }
  }
  useEffect(() => {
    void run('summary')
    return () => {
      inFlight.current?.abort()
      inFlight.current = null
    }
  }, [tenant])
  function download() {
    if (!bill || getTenant() !== tenant) return
    try {
      const url = URL.createObjectURL(
        new Blob(['\ufeff' + csv61(bill)], { type: 'text/csv;charset=utf-8' }),
      )
      const a = document.createElement('a')
      a.href = url
      a.download = 'consors-usage-' + bill.period + '.csv'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      warn('无法导出，请检查浏览器下载设置。')
    }
  }
  return (
    <>
      <section className="ws-card ws-stack" aria-label="组织账单">
        <div className="ws-row">
          <h3>
            <ReceiptText size={18} /> {name}
          </h3>
          <button className="ws-btn m61-push" disabled={busy} onClick={() => run('summary')}>
            <RefreshCw size={15} /> 刷新账单
          </button>
        </div>
        {busy && <p role="status">正在核对账单…</p>}
        {error && (
          <p role="alert" className="ws-alert">
            {error}
          </p>
        )}
        {note && <p role="status">{note}</p>}
        {link && (
          <div className="m61-confirm" role="status">
            <p>
              结账链接已生成。确认套餐、商户和支付金额后再在 Stripe
              页面完成付款。返回后请刷新账单，到账以签名回调核验为准。
            </p>
            <a href={link} target="_blank" rel="noreferrer noopener" referrerPolicy="no-referrer">
              打开 Stripe 托管结账页 <ExternalLink size={14} />
            </a>
          </div>
        )}
        {bill && (
          <>
            <div className="m61-grid">
              <div>
                <span>订阅状态</span>
                <strong>{states61[bill.status]}</strong>
                <small>
                  {bill.cancelAtEnd
                    ? '到期将停止续订'
                    : bill.mode === 'live'
                      ? '正式支付'
                      : bill.mode === 'test'
                        ? 'Stripe 测试环境'
                        : '支付未启用'}
                </small>
              </div>
              <div>
                <span>{bill.period} · UTC</span>
                <strong>{bill.units} 个</strong>
                <small>本月首次成功交付</small>
              </div>
              <div>
                <span>当前订阅周期估算</span>
                <strong>
                  {bill.status === 'active' || bill.status === 'trial' || bill.status === 'expired'
                    ? usd61(bill.estimateCents)
                    : '待核对'}
                </strong>
                <small>美元 · 未含税费和调整</small>
              </div>
            </div>
            {bill.status === 'trial' && (
              <p>14 天试用至 {utc(bill.trialEnds)}，到期不会自动订阅或补扣费用。</p>
            )}
            {bill.status === 'expired' && (
              <p>试用已结束。未订阅期间只统计成功任务，不会追溯扣费。</p>
            )}
            {bill.status === 'pending' && <p>请完成原订单或等待回调。再次申请链接会核对原订单。</p>}
            {bill.starts && bill.ends && (
              <div className="m61-cycle">
                <div className="ws-row">
                  <span>
                    订阅周期 · {utc(bill.starts)} 至 {utc(bill.ends)}
                  </span>
                  <b>
                    {bill.cycleUnits} / {plan.included} 个
                  </b>
                </div>
                <progress
                  aria-label="周期内已用额度"
                  value={Math.min(bill.cycleUnits, plan.included)}
                  max={plan.included}
                />
                <p>
                  当前可上报 {bill.ready} 个超额任务。
                  {bill.pending > bill.ready &&
                    '另有 ' +
                      (bill.pending - bill.ready) +
                      ' 个不在安全重试范围，请向支付平台人工核账。'}
                </p>
              </div>
            )}
            <p className="ws-muted">
              每个分布式任务仅首次成功时计一次。用量按 UTC 自然月汇总，团队版按 Stripe
              订阅周期计算超额。模型供应商费用另计。
            </p>
            {bill.mode === 'off' ? (
              <p className="ws-muted">
                此站点未启用支付或配置不匹配，仍可核对本地用量和试算。已在 Stripe
                开通的订阅请联系管理员核实状态。
              </p>
            ) : (
              <>
                <div className="ws-row">
                  {['trial', 'expired', 'pending', 'canceled', 'incomplete_expired'].includes(
                    bill.status,
                  ) && (
                    <button
                      className="ws-primary"
                      disabled={busy}
                      onClick={() => select('checkout')}
                    >
                      {bill.status === 'pending' ? '继续原订单' : '订阅团队版'}
                    </button>
                  )}
                  {bill.ready > 0 && (
                    <button className="ws-primary" disabled={busy} onClick={() => select('sync')}>
                      上报超额用量
                    </button>
                  )}
                  {['active', 'past_due', 'paused', 'unpaid', 'trialing', 'renewal'].includes(
                    bill.status,
                  ) &&
                    !bill.cancelAtEnd && (
                      <button className="ws-btn" disabled={busy} onClick={() => select('cancel')}>
                        取消续订
                      </button>
                    )}
                </div>
                {pending && (
                  <div className="m61-confirm ws-stack">
                    <strong>
                      {bill.mode === 'test' ? '测试环境' : '正式支付环境'} · {name}
                    </strong>
                    <p>
                      {pending === 'checkout'
                        ? 'Stripe 每月自动续订，基础费 ' +
                          usd61(plan.base) +
                          ' 含 ' +
                          plan.included +
                          ' 个成功任务，超出每个 ' +
                          usd61(plan.extra) +
                          '。在 Stripe 页面确认付款后可能产生真实费用。'
                        : pending === 'cancel'
                          ? '将向 Stripe 提交停止自动续订的请求，现有订阅在周期结束时终止。已产生的用量和费用仍需核对。'
                          : '本次向 Stripe 上报 ' +
                            expected +
                            ' 个成功任务，预估超额费用 ' +
                            usd61(expected * plan.extra) +
                            '。仅发送客户标识、随机事件编号、时间和数量。'}
                    </p>
                    <label>
                      <input
                        type="checkbox"
                        aria-label="确认本次计费操作"
                        checked={approved}
                        onChange={(e) => allow(e.target.checked)}
                      />
                      我已核对组织、环境及本次操作
                    </label>
                    <div className="ws-row">
                      <button
                        className="ws-primary"
                        disabled={!approved || busy}
                        onClick={() => run(pending)}
                      >
                        确认{labels[pending]}
                      </button>
                      <button className="ws-btn" onClick={decline}>
                        返回
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>
      {bill && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>月度用量</h3>
            <button
              className="ws-btn m61-push"
              disabled={busy || !bill.history.length}
              onClick={download}
            >
              <Download size={15} /> 导出用量
            </button>
          </div>
          {!bill.history.length ? (
            <p className="ws-muted">组织还没有成功交付的分布式任务。</p>
          ) : (
            <>
              <div className="m61-table">
                <table>
                  <thead>
                    <tr>
                      <th>月份</th>
                      <th>成功任务</th>
                      <th>超额估算</th>
                      <th>已上报</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bill.history.map((h) => (
                      <tr key={h.period}>
                        <td>{h.period}</td>
                        <td>{h.units}</td>
                        <td>{usd61(h.excessCents)}</td>
                        <td>{h.sent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="ws-muted">
                最近 24 个有交付的月份。超额估算不含月费。已上报表示 Stripe
                接收事件，实际扣款请核对支付平台账单。
              </p>
            </>
          )}
        </section>
      )}
      {!!bill?.receipts.length && (
        <section className="ws-card ws-stack">
          <h3>已付账单</h3>
          <p className="ws-muted">
            最近 12 笔 Stripe 标记为已付的美元账单。退款和冲账请在支付平台核对。
          </p>
          {bill.receipts.map((r, i) => (
            <div className="ws-row" key={i}>
              <span>{utc(r.paid)}</span>
              <strong className="m61-push">{usd61(r.cents)}</strong>
            </div>
          ))}
        </section>
      )}
      <Calculator61 plan={plan} />
    </>
  )
}
export default function M61Panel({ navigate }: ModuleProps) {
  const { tenant, tenants, select, refresh, loading, error } = useTenants()
  const found = tenants.find((t) => t.id === tenant)
  const account = currentSession()
  return (
    <div className="m61 ws-stack">
      <div className="ws-card ws-stack">
        <div className="ws-row">
          <h3>组织与用量</h3>
          {account && (
            <button className="ws-btn m61-push" onClick={refresh} disabled={loading}>
              刷新组织
            </button>
          )}
        </div>
        {account && tenants.length > 0 && (
          <label className="ws-field">
            核账组织
            <select value={tenant} disabled={loading} onChange={(e) => select(e.target.value)}>
              <option value="">选择组织</option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!account ? (
          <p className="ws-muted">
            {cloudToken()
              ? '登录云端同步后可核对组织用量。'
              : '从本机服务或同步站登录后可使用正式账本。'}
            现在可使用下方试算。
          </p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : loading ? (
          <p role="status">正在读取组织…</p>
        ) : !found ? (
          <p>请先创建或选择组织。</p>
        ) : !found.permissions.includes('bill') ? (
          <p>仅组织所有者和财务可读写账单。</p>
        ) : null}
        <div className="ws-row">
          {!account && cloudToken() && (
            <button className="ws-btn" onClick={() => navigate?.(22)}>
              前往云端同步
            </button>
          )}
          <button className="ws-btn" onClick={() => navigate?.(59)}>
            查看组织权限
          </button>
          <button className="ws-btn" onClick={() => navigate?.(60)}>
            查看调度任务
          </button>
        </div>
      </div>
      {account && found?.permissions.includes('bill') && !loading && !error ? (
        <Ledger key={tenant} tenant={tenant} name={found.name} />
      ) : (
        <Calculator61 />
      )}
    </div>
  )
}
