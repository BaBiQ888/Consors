import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import { profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import { money } from '../../../../shared/domain/organization/finance'
import { phases, remaining, type Receipt } from '../../platform/application/duty'
import { gateway } from '../../employees/application/pi'
import type { ModuleProps } from '../../platform/application/workspace'
import { activeStaff } from '../../../../shared/domain/office/journal'

function expense(receipt: Receipt) {
  if (!receipt.called) return '未调用'
  if (receipt.actual != null) return '已核 ' + money(receipt.actual)
  return receipt.estimate != null ? '估算 ' + money(receipt.estimate) : '费用未知'
}

function download(records: Receipt[]) {
  const results = records.map(({ name, status, updated, called, usage, estimate, actual }) => ({
    model: name,
    status,
    updated: new Date(updated).toISOString(),
    called: !!called,
    input: usage?.input ?? null,
    output: usage?.output ?? null,
    estimate: estimate ?? null,
    actual: actual ?? null,
  }))
  const data = JSON.stringify({ units: 'USD × 0.000001', results }, null, 2)
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'Consors-模型回执.json'
  try {
    a.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

// This panel only reads configuration and ledger summaries. The employee's
// own order form is responsible for reviewing and authorizing actual work.
export default function ModelCheckPanel({ c, duty, openBudget, openStaff, navigate }: ModuleProps) {
  const staff = activeStaff(c)
  const [owner, select] = useState(
    () => staff.find((s) => gateway(s, 'draft_markdown'))?.id || staff[0]?.id || '',
  )
  const person = staff.find((s) => s.id === owner)
  const endpoint = person && gateway(person)
  const ledger = c.duty?.ledger
  const budget = ledger?.limits['']
  const records = person
    ? (ledger?.jobs ?? [])
        .filter((job) => job.engine === 'model' && job.owner === person.id)
        .sort((a, b) => b.updated - a.updated)
        .slice(0, 10)
    : []
  function problem() {
    if (!person) return '请先选择一名在岗员工。'
    if (!endpoint) return '这名员工仅允许本地处理，或选定模型已不可用。请检查 AI 设置。'
    try {
      validateAccess(profileOf(person), 'private', 'model')
    } catch (error) {
      return (error as Error).message
    }
    if (budget && !remaining(c)) return '公司调用额度不足。请先在秘书简报调整预算。'
    return ''
  }
  const issue = problem()
  return (
    <div className="ws-stack m30">
      {!duty || !gateway() ? (
        <section className="ws-card ws-stack">
          <h3>{duty ? '尚未配置模型' : '请从本机服务打开模型验收'}</h3>
          <p className="ws-muted">
            在模型中心选择协议，填写 Base URL 和模型信息。保存后刷新页面，在秘书简报中核对预算。
          </p>
          {duty && navigate && (
            <button className="ws-btn" onClick={() => navigate(33)}>
              前往模型中心配置
            </button>
          )}
        </section>
      ) : (
        <section className="ws-card ws-stack m30-head">
          <h3>员工模型与预算</h3>
          <div className="ws-row">
            <label className="ws-field">
              员工
              <select
                aria-label="验收员工"
                value={person?.id ?? ''}
                onChange={(e) => select(e.target.value)}
              >
                {!person && <option value="">请选择员工</option>}
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {gateway(s)?.model ?? '模型不可用'}
                  </option>
                ))}
              </select>
            </label>
            <div className="m30-target">
              <small>当前模型</small>
              <b>{endpoint?.model || '暂无可用模型'}</b>
              <small>{endpoint?.destination || '请选择有模型权限的员工'}</small>
            </div>
            <div className="m30-target">
              <small>公司剩余额度</small>
              <b>{budget ? remaining(c) + ' 次' : '同步中'}</b>
              {budget && (
                <small>
                  {budget.usd == null ? '未设金额上限' : '上限 $' + (budget.usd / 1e6).toFixed(6)}
                </small>
              )}
            </div>
          </div>
          {issue && <p className="ws-alert">{issue}</p>}
          <p className="ws-muted">
            查看配置不会调用模型。可向员工交代工作，核对资料和费用后再授权。
          </p>
          <div className="ws-row">
            {person && (
              <button className="ws-primary" onClick={() => openStaff(person.id)}>
                找{person.name} <ArrowRight size={15} />
              </button>
            )}
            {navigate && (
              <button className="ws-btn" onClick={() => navigate(33)}>
                模型中心
              </button>
            )}
            <button className="ws-btn" onClick={openBudget}>
              查看预算与账单
            </button>
          </div>
        </section>
      )}
      {duty && person && (
        <section className="ws-card ws-stack" aria-label="近期模型回执">
          <div className="ws-row">
            <h3>{person.name}的近期模型回执</h3>
            {!!records.length && (
              <button className="ws-btn" onClick={() => download(records)}>
                <Download size={15} />
                下载脱敏回执
              </button>
            )}
          </div>
          <p className="ws-muted">
            {records.length
              ? '仅列出该员工最近十条值班记录，可能包含切换模型前的请求。费用以账单为准。'
              : '当前值班账本中暂无该员工的模型回执。'}
          </p>
          {records.map((item) => (
            <article key={item.id} className="m30-record">
              <div className="ws-row">
                <b>{item.name}</b>
                <span>{phases[item.status]}</span>
                <small>{expense(item)}</small>
              </div>
              <small className="ws-muted">
                {new Date(item.updated).toLocaleString()} · 输入 {item.usage?.input ?? '未知'} /
                输出 {item.usage?.output ?? '未知'} Token
              </small>
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
