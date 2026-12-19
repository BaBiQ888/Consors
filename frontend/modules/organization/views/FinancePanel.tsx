import { useMemo, useState } from 'react'
import { Download, Plus, ArrowUpRight, X } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  amountOf,
  csv,
  duration,
  kinds,
  localDay,
  money,
  percent,
  periods,
  record,
  report,
  voidEntry,
  type FinanceEntry,
  type Period,
  type Report,
} from '../../../../shared/domain/organization/finance'

function download(r: Report, company: string) {
  const a = document.createElement('a')
  a.download = '经营分析_' + (r.from || '全部') + '_' + r.to + '.csv'
  a.href = URL.createObjectURL(new Blob([csv(r, company)], { type: 'text/csv;charset=utf-8' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
function Editor({
  r,
  mutate,
  close,
}: {
  r: Report
  mutate: ModuleProps['mutate']
  close: (day?: string) => void
}) {
  const [form, set] = useState({
    kind: 'income' as FinanceEntry['kind'],
    day: r.to,
    amount: '',
    target: '',
    note: '',
  })
  const [confirm, check] = useState(false)
  function edit(p: Partial<typeof form>) {
    check(false)
    set({ ...form, ...p })
  }
  const amount = amountOf(form.amount)
  const ready = !!amount && !!form.day && form.day <= r.to && !!form.note.trim()
  return (
    <form
      className="ws-card ws-stack m19-edit"
      onSubmit={(e) => {
        e.preventDefault()
        if (
          ready &&
          confirm &&
          mutate((c) => {
            record(c, { ...form, amount }, confirm)
          }, '已登记' + kinds[form.kind])
        )
          close(form.day)
      }}
    >
      <div className="ws-row">
        <h3>登记收支</h3>
        <button type="button" className="icon" aria-label="取消登记" onClick={() => close()}>
          <X size={18} />
        </button>
      </div>
      <div className="ws-grid">
        <label>
          收支类型
          <select
            value={form.kind}
            onChange={(e) => edit({ kind: e.target.value as FinanceEntry['kind'] })}
          >
            <option value="income">业务收入</option>
            <option value="expense">其他成本</option>
          </select>
        </label>
        <label>
          发生日期
          <input
            type="date"
            min="1900-01-01"
            max={r.to}
            required
            value={form.day}
            onChange={(e) => edit({ day: e.target.value })}
          />
        </label>
        <label>
          金额（美元）
          <input
            inputMode="decimal"
            required
            placeholder="0.00"
            maxLength={14}
            value={form.amount}
            onChange={(e) => edit({ amount: e.target.value })}
          />
          {form.amount && !amount && (
            <span className="m19-warn">请输入正数，最多 6 位小数，单笔上限 100 万美元。</span>
          )}
        </label>
        <label>
          关联项目或任务
          <select value={form.target} onChange={(e) => edit({ target: e.target.value })}>
            <option value="">公司公共收支</option>
            {[...r.links].map(([id, name]) => (
              <option value={id} key={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        用途或依据
        <input
          required
          value={form.note}
          maxLength={100}
          onChange={(e) => edit({ note: e.target.value })}
          placeholder={form.kind === 'income' ? '例如，客户已确认的稿费' : '例如，外包设计费'}
        />
      </label>
      <p className="ws-muted">
        只记已发生的收支。模型费从秘书简报自动汇总，请勿重复登记。保存后可作废并重新登记。
      </p>
      <div className="ws-row">
        <label>
          <input
            type="checkbox"
            disabled={!ready}
            checked={confirm}
            onChange={(e) => check(e.target.checked)}
          />
          已核对{kinds[form.kind]}
          {amount ? ' ' + money(amount) : ''}
        </label>
        <button className="ws-primary" disabled={!ready || !confirm}>
          确认记账
        </button>
      </div>
    </form>
  )
}

function Team({ r }: { r: Report }) {
  const max = Math.max(1, ...r.personnel.map((p) => p.jobs))
  return (
    <section className="ws-stack ws-card">
      <div className="ws-row">
        <h3>员工绩效</h3>
        <small>多人协作 {r.team} 单</small>
      </div>
      {r.personnel.length ? (
        <div className="m19-scroll">
          <table>
            <thead>
              <tr>
                <th>员工</th>
                <th>验收 / 参与</th>
                <th>负责</th>
                <th>协作</th>
                <th>模型请求</th>
                <th>已核费用</th>
                <th>估算费用</th>
                <th>待核价</th>
              </tr>
            </thead>
            <tbody>
              {r.personnel.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    {!p.active && '（已离职）'}
                    <small>{p.dept}</small>
                  </td>
                  <td>
                    {p.passed} / {p.jobs}
                    <div className="m19-meter">
                      <span style={{ width: (100 * p.jobs) / max + '%' }} />
                      <b style={{ width: (100 * p.passed) / max + '%' }} />
                    </div>
                  </td>
                  <td>{p.led}</td>
                  <td>{p.team}</td>
                  <td>{p.calls}</td>
                  <td>{money(p.actual)}</td>
                  <td>{money(p.estimated)}</td>
                  <td>{p.unknown} 笔</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ws-muted">暂时没有员工。到人才管理招聘第一位成员。</p>
      )}
      <p className="ws-muted">
        深绿色为已验收，浅绿色为参与总数。多人协作每人每单仅记一次。费用计给请求发起者，未平摊给其他成员。
      </p>
    </section>
  )
}

const tabs = ['交付进度', '员工绩效', '收支记录', '模型用量'] as const
export default function M19({ c, mutate, openTask, openBudget, duty }: ModuleProps) {
  const [period, choose] = useState<Period>('week')
  const [edit, editing] = useState(false)
  const [tab, select] = useState<(typeof tabs)[number]>('交付进度')
  const [pending, revoke] = useState('')
  const [size, show] = useState(15)
  const today = localDay(Date.now())
  const r = useMemo(() => report(c, period), [c, period, today])
  const provisional = !!r.estimatedCount
  const n = r.work.length
  const more = (count: number) =>
    count > size && (
      <button className="ws-btn" onClick={() => show(size + 30)}>
        再显示 {Math.min(30, count - size)} 条
      </button>
    )
  return (
    <div className="m19 ws-stack">
      <div className="ws-row m19-filter">
        <div className="ws-row" role="group" aria-label="统计周期">
          {(Object.keys(periods) as Period[]).map((p) => (
            <button
              key={p}
              className="ws-btn"
              aria-pressed={period === p}
              onClick={() => {
                choose(p)
                revoke('')
                show(15)
              }}
            >
              {periods[p]}
            </button>
          ))}
        </div>
        <button className="ws-btn" onClick={() => download(r, c.name)}>
          <Download size={16} />
          导出 CSV
        </button>
        <button
          className="ws-primary"
          disabled={edit}
          onClick={() => {
            editing(true)
            revoke('')
          }}
        >
          <Plus size={16} />
          登记收支
        </button>
      </div>
      {edit && (
        <Editor
          r={r}
          mutate={mutate}
          close={(day) => {
            editing(false)
            if (day) {
              select('收支记录')
              show(15)
              if (day < r.from) choose('all')
            }
          }}
        />
      )}
      <div className="m19-summary">
        <div className="ws-row">
          <h3>经营概览</h3>
          <span>
            {r.from ? r.from + ' 至 ' : '截至 '}
            {r.to} · USD
          </span>
        </div>
        <div className="m19-stats">
          <div>
            <span>已登记收入</span>
            <b>{r.hasIncome ? money(r.revenue) : '—'}</b>
          </div>
          <div>
            <span>{r.unknown ? '已知成本' : provisional ? '成本含估算' : '记录成本'}</span>
            <b>{money(r.totalCost)}</b>
          </div>
          <div>
            <span>{provisional ? '估算' : ''}净收益</span>
            <b>{r.net == null ? '—' : money(r.net)}</b>
          </div>
          <div>
            <span>{provisional ? '估算 ' : ''}ROI</span>
            <b>{percent(r.roi)}</b>
          </div>
        </div>
        <p>
          {r.unknown
            ? '有 ' + r.unknown + ' 笔模型费用未知，请先核账，再计算净收益和 ROI。'
            : !r.hasIncome
              ? '本期未登记收入，净收益和 ROI 暂不计算。'
              : !r.totalCost
                ? '本期记录成本为零，无法计算 ROI。'
                : 'ROI =（已登记收入 − 记录成本）÷ 记录成本。'}
          {provisional && ' 含 ' + money(r.estimated) + ' 未核模型费。'}
        </p>
      </div>
      <div className="m19-stats m19-metrics">
        <div>
          <span>交付单数</span>
          <b>{n}</b>
          <small>协作 {r.team} 单</small>
        </div>
        <div>
          <span>验收占比</span>
          <b>{percent(n ? r.passed / n : null)}</b>
          <small>
            通过 {r.passed} · 待验收 {r.waiting}
          </small>
        </div>
        <div>
          <span>平均交稿用时</span>
          <b>{duration(r.average)}</b>
          <small>有时间记录 {r.shipped} 单</small>
        </div>
        <div>
          <span>返工次数</span>
          <b>{r.returnCount}</b>
          <small>新版与主管退回</small>
        </div>
      </div>
      <div className="ws-row m19-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            className="ws-btn"
            aria-pressed={tab === t}
            onClick={() => {
              select(t)
              revoke('')
              show(15)
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === '交付进度' && (
        <section className="ws-card ws-stack">
          {!n ? (
            <div>
              <h3>本期暂无工作单</h3>
              <p className="ws-muted">
                在团队协作中载入本地示例，授权并开始协作。交付后回到这里查看参与员工和验收进展。
              </p>
            </div>
          ) : (
            <div className="m19-scroll">
              <table>
                <thead>
                  <tr>
                    <th>名称 / 创建日</th>
                    <th>状态</th>
                    <th>参与人数</th>
                    <th>交稿用时</th>
                    <th>返工</th>
                  </tr>
                </thead>
                <tbody>
                  {r.work.slice(0, size).map((w) => (
                    <tr key={w.id}>
                      <td>
                        {c.tasks.some((t) => t.id === w.id) ? (
                          <button className="link" onClick={() => openTask(w.id)}>
                            {w.title}
                            <ArrowUpRight size={14} />
                          </button>
                        ) : (
                          w.title
                        )}
                        <small>{localDay(w.created)}</small>
                      </td>
                      <td>{w.state}</td>
                      <td>{w.people.length}</td>
                      <td>{duration(w.elapsed ?? null)}</td>
                      <td>{w.revisions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {more(n)}
        </section>
      )}
      {tab === '员工绩效' && <Team r={r} />}
      {tab === '收支记录' && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>手工收支</h3>
            <span className="ws-muted">其他成本 {money(r.expenses)}</span>
          </div>
          {!r.entries.length && (
            <p className="ws-muted">尚无登记。点击「登记收支」确认一笔业务收入或其他成本。</p>
          )}
          {r.entries.slice(0, size).map((e) => (
            <div className="m19-entry" key={e.id}>
              <div>
                <b>{e.note}</b>
                <small>
                  {e.day} · {r.links.get(e.target) || '公司公共收支'}
                </small>
              </div>
              <span>
                {kinds[e.kind]} {money(e.amount)}
              </span>
              {e.voided != null ? (
                <small>已作废</small>
              ) : pending === e.id ? (
                <div className="ws-row">
                  <button className="ws-btn" onClick={() => revoke('')}>
                    保留
                  </button>
                  <button
                    className="ws-btn m19-warn"
                    onClick={() => {
                      if (mutate((x) => voidEntry(x, e.id), '记录已作废')) revoke('')
                    }}
                  >
                    确认作废
                  </button>
                </div>
              ) : (
                <button className="ws-btn" onClick={() => revoke(e.id)}>
                  作废
                </button>
              )}
            </div>
          ))}
          {more(r.entries.length)}
        </section>
      )}
      {tab === '模型用量' && (
        <section className="ws-card ws-stack">
          <div className="ws-row">
            <h3>{r.usage.length} 次模型请求</h3>
            <span>
              已报告 {r.tokens.toLocaleString()} Token
              {r.missingTokens ? ' · ' + r.missingTokens + ' 笔用量不全' : ''}
            </span>
            {duty && (
              <button className="ws-btn" onClick={openBudget}>
                前往秘书简报核账
              </button>
            )}
          </div>
          <div className="ws-row">
            <span>已核账 {money(r.actual)}</span>
            <span>估算 {money(r.estimated)}</span>
            <span>未知 {r.unknown} 笔</span>
          </div>
          {!r.usage.length ? (
            <p className="ws-muted">
              本期账本没有已发出的模型请求。未调用模型的本机摘录和预算预留不产生费用。
            </p>
          ) : (
            <div className="m19-scroll">
              <table>
                <thead>
                  <tr>
                    <th>模型 / 调用日</th>
                    <th>员工</th>
                    <th>Token</th>
                    <th>核价</th>
                    <th>费用</th>
                  </tr>
                </thead>
                <tbody>
                  {r.usage.slice(0, size).map((u) => (
                    <tr key={u.id}>
                      <td>
                        {u.model}
                        <small>
                          {localDay(u.at)} · {u.title}
                        </small>
                      </td>
                      <td>{u.owner}</td>
                      <td>{u.tokens ?? '—'}</td>
                      <td>{u.status}</td>
                      <td>{u.status === '未知' ? '—' : money(u.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {more(r.usage.length)}
        </section>
      )}
      <details className="ws-card ws-muted">
        <summary>统计口径与导出范围</summary>
        <p>
          按本机自然日统计，含今天。交付单按创建日筛选真实工作任务和协作项目，分母包含未完成、异常或停止的单据，分子为当前已验收。演示任务不计入。用时从创建到任务交稿或项目首版，缺少交稿时间时不参与平均。返工只统计已生成的返工版本和最近协作中主管退回的轮次。
        </p>
        <p>
          收入与其他成本按手工发生日期、模型费按请求日期计算。实际账单优先于估算，预算预留不计为成本。导入副本不带原服务账本，指标只反映当前存档和可用回执。CSV
          包含当前周期的收支、作废记录、用量与工作统计，不含文件正文。
        </p>
      </details>
      {!c.duty?.ledger && (
        <small>当前没有本机服务账本，收益指标仅涵盖手工登记。原公司模型费不会随存档导入。</small>
      )}
    </div>
  )
}
