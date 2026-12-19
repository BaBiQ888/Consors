import { useState, useRef, useLayoutEffect } from 'react'
import { Download, FileCheck2, ReceiptText, Store, UsersRound, WalletCards } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import Avatar from '../../office/views/Avatar'
import { freeSeats, interviews, roster } from '../../../../shared/domain/office/talent'
import { personalities } from '../../../../shared/domain/office/people'
import { money } from '../../../../shared/domain/organization/finance'
import {
  availability,
  billCsv,
  checkout,
  cycle,
  isPlan,
  label,
  plans,
  products,
  quote,
  stamp,
  statement,
  usageCost,
  type Bill,
  type Plan,
  type Quote,
  type Sku,
} from '../../../../shared/domain/organization/marketplace'

const tabs = [
  { name: '套餐与用量', Icon: WalletCards },
  { name: '员工市场', Icon: UsersRound },
  { name: '技能市场', Icon: Store },
  { name: '账单明细', Icon: ReceiptText },
]
type PickItem = (key: Plan | Sku) => void

function Plans({ bill: b, pick }: { bill: Bill; pick: PickItem }) {
  const [forecast, setForecast] = useState('')
  const count = forecast === '' ? b.calls.length : Number(forecast)
  const p = plans[b.current]
  return (
    <>
      <section className="m24-summary">
        <div>
          <span>
            {b.period} · 当前{p.name}
          </span>
          <strong>{money(b.total)}</strong>
          <span>本月模拟合计 · 含商店 {money(b.purchases)}</span>
        </div>
        <div>
          <div className="m24-line">
            <b>平台请求</b>
            <span>
              {b.ledger ? b.calls.length : '—'} / {p.included} 次
            </span>
          </div>
          <progress
            aria-label="套餐内用量"
            value={Math.min(b.calls.length, p.included)}
            max={p.included}
          />
          <p>
            {b.ledger
              ? '超出 ' + b.usage.excess + ' 次 · ' + money(b.usage.amount)
              : '未读取到模型账本，仅列已知费用'}
          </p>
          <p>
            下月 {plans[b.renewal].name} · {money(plans[b.renewal].fee)} / 月
          </p>
        </div>
      </section>
      <div className="m24-line">
        <h3>比较月费与用量</h3>
        <label className="m24-trial">
          试算每月请求
          <input
            type="text"
            inputMode="numeric"
            aria-label="试算请求次数"
            placeholder={String(b.calls.length)}
            value={forecast}
            onChange={(e) => {
              if (/^\d{0,6}$/.test(e.target.value)) setForecast(e.target.value)
            }}
          />
          次
        </label>
      </div>
      <div className="m24-plans">
        {(Object.keys(plans) as Plan[]).map((key) => {
          const plan = plans[key]
          const current = b.current === key
          const next = b.renewal === key
          const action = next
            ? current
              ? '当前套餐'
              : '下月生效'
            : current
              ? '恢复续订'
              : plan.fee > p.fee
                ? '升级到' + plan.name
                : key === 'basic'
                  ? '取消订阅'
                  : '降为' + plan.name
          return (
            <article key={key} className={'ws-card m24-plan' + (current ? ' selected' : '')}>
              <div className="m24-line">
                <h3>{plan.name}</h3>
                {current && <span className="m24-tag">使用中</span>}
              </div>
              <div>
                <strong>{money(plan.fee)}</strong> / 月
              </div>
              <p>
                含 {plan.included} 次平台请求
                <br />
                超出 {money(plan.extra)} / 次
              </p>
              <div className="m24-prediction">
                {count} 次试算 <b>{money(usageCost(key, count).subtotal)}</b>
              </div>
              <button
                className={current || next ? 'ws-btn' : 'ws-primary'}
                disabled={next}
                onClick={() => pick(key)}
              >
                {action}
              </button>
            </article>
          )
        })}
      </div>
      <p className="ws-muted">
        每笔已发出的模型请求计一次，含上游失败，不计本机执行或额度预留。试算只含月费和超出费用，按北京时间自然月重置。升级当月补月费差额，全月按新档重算。降级和取消下月生效。模型供应商另计费。
      </p>
    </>
  )
}

function Market({ host, staff, pick }: { host: ModuleProps; staff: boolean; pick: PickItem }) {
  const { c, navigate, openStaff } = host
  return (
    <>
      <div className="m24-line">
        <h3>{staff ? '员工模板' : '技能指令包'}</h3>
        {navigate && (
          <button className="ws-btn" onClick={() => navigate(staff ? 17 : 14)}>
            {staff ? '打开人才管理' : '管理已装技能'}
          </button>
        )}
      </div>
      <p className="ws-muted">
        {staff
          ? '每份模板可录用一位在职员工，离职后可再次使用。入职需要工位，默认只开放本机摘录和核查。'
          : '每份指令包只需购买一次，卸载后可以免费重装。在 M14 逐人授权后即可本机组装指令，使用模型需另行确认。'}
      </p>
      <div className="ws-grid m24-market">
        {(Object.keys(products) as Sku[])
          .filter((k) => (products[k].kind === 'staff') === staff)
          .map((key) => {
            const item = products[key]
            const data = availability(c, key)
            const person = item.kind === 'staff' ? roster[item.candidate] : null
            return (
              <article className="ws-card" key={key}>
                <div className="ws-row">
                  {person ? (
                    <Avatar look={person.look} size={46} />
                  ) : (
                    <span className="m24-art">
                      <FileCheck2 />
                    </span>
                  )}
                  <div>
                    <h3>{item.name}</h3>
                    <p className="ws-muted">
                      {item.kind === 'staff'
                        ? item.role + ' · ' + personalities[roster[item.candidate].persona].name
                        : '文本指令 · 可预览'}
                    </p>
                  </div>
                </div>
                <p>{item.about}</p>
                <div className="m24-line">
                  <b>
                    {data.licensed ? (data.reason ? '已购' : '已购 · 免费复用') : money(item.price)}
                  </b>
                  {data.active ? (
                    <button className="ws-btn" onClick={() => openStaff(data.active!.id)}>
                      {data.reason}
                    </button>
                  ) : data.reason ? (
                    <span className="ws-muted">{data.reason}</span>
                  ) : (
                    <button className="ws-btn" onClick={() => pick(key)}>
                      {staff ? '查看并录用' : '预览并安装'}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
      </div>
    </>
  )
}

function Review({
  host,
  q,
  bill,
  cancel,
}: {
  host: ModuleProps
  q: Quote
  bill: Bill
  cancel: () => void
}) {
  const { c, mutate } = host
  const item = isPlan(q.key) ? null : products[q.key]
  const seats = freeSeats(c)
  const [name, setName] = useState<string>(item?.name || '')
  const [dept, setDept] = useState(c.depts[0] || '总经办')
  const [seat, setSeat] = useState(seats[0]?.id || '')
  const [expand, setExpand] = useState(false)
  const [rating, setRating] = useState(3)
  const [error, warn] = useState('')
  const person = item?.kind === 'staff' ? roster[item.candidate] : undefined
  const usage = usageCost(q.current, bill.calls.length)
  function confirm() {
    let detail = ''
    const ok = mutate(
      (company) => {
        try {
          checkout(company, q, true, { name, dept, seat, rating, expand })
        } catch (e) {
          detail = (e as Error).message
          throw e
        }
      },
      person ? name + ' 已入职' : item ? '已安装，需单独授予使用权限' : '已更新模拟订阅',
    )
    if (ok) cancel()
    else warn(detail || '未能确认，请重新选择')
  }
  return (
    <section className="ws-card ws-stack m24-review">
      <div className="m24-line">
        <h3>{item ? item.name : '确认套餐变更'}</h3>
        <span className="m24-tag">
          {c.name} · {q.period}
        </span>
      </div>
      {person && item?.kind === 'staff' ? (
        <>
          <div className="ws-row">
            <Avatar look={person.look} size={53} />
            <div>
              <b>
                {item.role} · {personalities[person.persona].name}
              </b>
              <p>{item.about}</p>
            </div>
          </div>
          <div className="m24-box">
            <b>模拟面试 · {interviews[0].question}</b>
            <p>{interviews[0].answers[person.persona]}</p>
          </div>
          <div className="ws-grid">
            <label>
              入职姓名
              <input value={name} maxLength={10} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              部门
              <select value={dept} onChange={(e) => setDept(e.target.value)}>
                {(c.depts.length ? c.depts : ['总经办']).map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label>
              工位
              <select
                value={seat}
                onChange={(e) => {
                  setSeat(e.target.value)
                  setExpand(false)
                }}
              >
                {seats.map((s) => (
                  <option key={s.id}>{s.id}</option>
                ))}
                <option value="">自动增设工位</option>
              </select>
            </label>
            <label>
              面试评价
              <select value={rating} onChange={(e) => setRating(+e.target.value)}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} / 5
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!seat && !c.layout?.expanded && (
            <label className="m24-box">
              <input
                type="checkbox"
                checked={expand}
                onChange={(e) => setExpand(e.target.checked)}
              />
              空间不足时可勾选，入职时同时向南扩建 84 平方米，不另计费
            </label>
          )}
          <p className="ws-muted">
            将实际添加一名员工，直接向 CEO 汇报。默认关闭模型，不分配商店技能。
          </p>
        </>
      ) : item?.kind === 'skill' ? (
        <>
          <pre className="m24-box">{item.body}</pre>
          <p className="ws-muted">安装后由「技能市场」管理。使用时才会填入资料，默认无人有权限。</p>
        </>
      ) : (
        <>
          <div className="m24-box ws-stack">
            <div className="m24-line">
              <span>本月套餐</span>
              <b>
                {plans[q.current].name} · {money(plans[q.current].fee)}
              </b>
            </div>
            {bill.ledger && (
              <div className="m24-line">
                <span>
                  本月 {bill.calls.length} 次平台请求，超出 {usage.excess} 次
                </span>
                <b>{money(usage.amount)}</b>
              </div>
            )}
            <div className="m24-line">
              <span>下月套餐</span>
              <b>
                {plans[q.renewal].name} · {money(plans[q.renewal].fee)} / 月
              </b>
            </div>
          </div>
          <p>
            {q.amount ? '升级后按新档重算当月平台请求费用，已计月费抵扣。' : '本月套餐及费用不变。'}{' '}
            下月起按新选择逐月模拟续订，可随时更改。
          </p>
          {!bill.ledger && <p className="ws-muted">未读取到模型账本，本次只核对月费。</p>}
        </>
      )}
      <div className="m24-checkout">
        <div>
          <b>
            本次{item ? '模拟金额' : '模拟月费差额'} {money(q.amount)}
          </b>
          <p className="ws-muted">无需付款</p>
        </div>
        <div className="ws-row">
          <button className="ws-btn" onClick={cancel}>
            返回
          </button>
          <button className="ws-primary" disabled={!!person && !name.trim()} onClick={confirm}>
            {person ? '确认入职' : item ? '确认安装' : '确认变更'}
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

function Ledger({ host, now }: { host: ModuleProps; now: number }) {
  const { c, navigate } = host
  const [period, setPeriod] = useState(cycle(now))
  const [shown, setShown] = useState(12)
  const b = statement(c, period > cycle(now) ? cycle(now) : period, now)
  function move(delta: number) {
    const [year, month] = b.period.split('-').map(Number)
    setPeriod(cycle(Date.UTC(year, month - 1 + delta, 1)))
    setShown(12)
  }
  const p = plans[b.current]
  function download() {
    const file = new Blob([billCsv(b, c.name)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = '模拟账单_' + b.period + '.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  return (
    <>
      <div className="m24-line">
        <div className="ws-row">
          <button className="ws-btn" disabled={b.period === '1970-01'} onClick={() => move(-1)}>
            上月
          </button>
          <label className="m24-trial">
            账期
            <input
              type="month"
              min="1970-01"
              max={cycle(now)}
              value={b.period}
              onChange={(e) => {
                const v = e.target.value
                if (/^\d{4}-(0[1-9]|1[0-2])$/.test(v) && v >= '1970-01' && v <= cycle(now)) {
                  setPeriod(v)
                  setShown(12)
                }
              }}
            />
          </label>
          <button className="ws-btn" disabled={b.period === cycle(now)} onClick={() => move(1)}>
            下月
          </button>
        </div>
        <button className="ws-btn" onClick={download}>
          <Download />
          导出账单 CSV
        </button>
      </div>
      <div className="ws-grid m24-ledger">
        <section className="ws-card ws-stack">
          <h3>平台与商店 · 模拟</h3>
          <div className="m24-line">
            <span>{p.name}月费</span>
            <b>{money(p.fee)}</b>
          </div>
          <div className="m24-line">
            <span>
              {b.ledger ? '超出 ' + b.usage.excess + ' 次 × ' + money(p.extra) : '超出费用'}
            </span>
            <b>{b.ledger ? money(b.usage.amount) : '—'}</b>
          </div>
          <div className="m24-line">
            <span>商店订单</span>
            <b>{money(b.purchases)}</b>
          </div>
          <div className="m24-line m24-total">
            <span>{b.ledger ? '模拟合计' : '已知模拟合计'}</span>
            <strong>{money(b.total)}</strong>
          </div>
        </section>
        <section className="ws-card ws-stack">
          <h3>模型供应商 · 单独核对</h3>
          {b.ledger ? (
            <>
              <div className="m24-line">
                <span>已核账</span>
                <b>{money(b.actual)}</b>
              </div>
              <div className="m24-line">
                <span>估算</span>
                <b>{money(b.estimated)}</b>
              </div>
              <div className="m24-line">
                <span>价格未知</span>
                <b>{b.unknown} 笔</b>
              </div>
            </>
          ) : (
            <p>暂无服务端回执。请在原服务的工作区同步后查看，导入副本不包含原账本。</p>
          )}
          <div className="m24-line m24-total">
            <span>{b.ledger ? b.calls.length + ' 笔请求' : '未连接账本'}</span>
            {navigate && (
              <button className="ws-btn" onClick={() => navigate(19)}>
                经营分析
              </button>
            )}
          </div>
        </section>
      </div>
      <section className="ws-card ws-stack">
        <div className="m24-line">
          <h3>订阅变更与商店订单</h3>
          <span className="ws-muted">{b.events.length} 笔 · 北京时间</span>
        </div>
        {b.events.length === 0 ? (
          <p className="ws-muted">本期没有变更或购买。模拟续订月费直接列在上方。</p>
        ) : (
          [...b.events]
            .reverse()
            .slice(0, shown)
            .map((e) => {
              const person = c.staff.find((s) => s.id === e.staff)
              const archived = c.m17?.departed.find((s) => s.id === e.staff)
              return (
                <div key={e.id} className="m24-line m24-entry">
                  <div>
                    <b>
                      {isPlan(e.key) ? '套餐变更' : e.staff ? '员工模板' : '技能指令'} ·{' '}
                      {label(e.key)}
                    </b>
                    {person && <span>（{person.name}）</span>}
                    {archived && <span>（{archived.name} · 已离岗）</span>}
                    <p className="ws-muted">
                      {stamp(e.at)} · {e.id}
                    </p>
                  </div>
                  <b>{money(e.amount)}</b>
                </div>
              )
            })
        )}
        {b.events.length > shown && (
          <button className="ws-btn" onClick={() => setShown(shown + 12)}>
            显示更多
          </button>
        )}
        <p className="ws-muted">
          套餐变更的差额已包含在当月月费内。导出的 CSV 含全部订单与每笔模型请求的金额和状态。
        </p>
      </section>
    </>
  )
}

export default function M24Panel(host: ModuleProps) {
  const [tab, setTab] = useState(0)
  const [pending, setPending] = useState<Quote>()
  const top = useRef<HTMLDivElement>(null)
  const now = Date.now()
  function pick(key: Plan | Sku) {
    try {
      setPending(quote(host.c, key))
    } catch (e) {
      host.notify((e as Error).message)
    }
  }
  useLayoutEffect(() => {
    top.current?.scrollIntoView?.({ block: 'nearest' })
  }, [pending, tab])
  return (
    <div className="m24 ws-stack">
      <div className="m24-line" ref={top}>
        <div className="ws-row m24-tabs">
          {tabs.map(({ name, Icon }, i) => (
            <button
              key={i}
              className="ws-btn"
              aria-pressed={tab === i}
              onClick={() => {
                setPending(undefined)
                setTab(i)
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
        <span className="m24-tag">本机沙盒 · USD</span>
      </div>
      <p className="ws-muted">
        订阅和商店仅模拟计费，不收款、不改模型预算、不计入经营收支。确认入职和安装会修改本公司。
      </p>
      {pending ? (
        <Review
          host={host}
          bill={statement(host.c, cycle(now), now)}
          q={pending}
          cancel={() => setPending(undefined)}
        />
      ) : tab === 0 ? (
        <Plans bill={statement(host.c, cycle(now), now)} pick={pick} />
      ) : tab === 3 ? (
        <Ledger host={host} now={now} />
      ) : (
        <Market host={host} staff={tab === 1} pick={pick} />
      )}
    </div>
  )
}
