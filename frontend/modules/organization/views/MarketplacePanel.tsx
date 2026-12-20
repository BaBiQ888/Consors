import { useState, useRef, useLayoutEffect } from 'react'
import { FileCheck2, History, Store, UsersRound } from 'lucide-react'
import type { ModuleProps } from '../../platform/application/workspace'
import Avatar from '../../office/views/Avatar'
import { freeSeats, roster } from '../../../../shared/domain/office/talent'
import { personalities } from '../../../../shared/domain/office/people'
import {
  availability,
  priorTemplates,
  products,
  reviewTemplate,
  skillId,
  stamp,
  type Sku,
  type TemplateReview,
} from '../../../../shared/domain/organization/marketplace'

const tabs = [
  { name: '员工市场', Icon: UsersRound },
  { name: '技能市场', Icon: Store },
  { name: '使用记录', Icon: History },
]
type PickItem = (key: Sku) => void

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
          ? '录用前请核对姓名、部门和工位。新员工默认只开放本机摘录和核查。'
          : '先预览指令内容，安装后可在技能市场逐人授权。调用模型仍需另行确认。'}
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
  cancel,
}: {
  host: ModuleProps
  q: TemplateReview
  cancel: () => void
}) {
  const { c, mutate } = host
  const item = products[q.key]
  const seats = freeSeats(c)
  const [name, setName] = useState<string>(item.name)
  const [dept, setDept] = useState(c.depts[0] || '总经办')
  const [seat, setSeat] = useState(seats[0]?.id || '')
  const [expand, setExpand] = useState(false)
  const [rating, setRating] = useState(3)
  const [error, warn] = useState('')
  const person = item.kind === 'staff' ? roster[item.candidate] : undefined
  function confirm() {
    let detail = ''
    const ok = mutate(
      (company) => {
        try {
          q.apply(company, true, { name, dept, seat, rating, expand })
        } catch (e) {
          detail = (e as Error).message
          throw e
        }
      },
      person ? name + ' 已入职' : '已安装，需单独授予使用权限',
    )
    if (ok) cancel()
    else warn(detail || '未能确认，请重新选择')
  }
  return (
    <section className="ws-card ws-stack m24-review">
      <div className="m24-line">
        <h3>{item.name}</h3>
        <span className="m24-tag">
          {c.name}
        </span>
      </div>
      {person && item.kind === 'staff' ? (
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
            <b>工作习惯</b>
            <p>{personalities[person.persona].habit}</p>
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
              空间不足时可勾选，入职时同时向南扩建 84 平方米
            </label>
          )}
          <p className="ws-muted">
            将实际添加一名员工，直接向 CEO 汇报。默认关闭模型，不授予技能权限。
          </p>
        </>
      ) : item.kind === 'skill' ? (
        <>
          <pre className="m24-box">{item.body}</pre>
          <p className="ws-muted">安装后由「技能市场」管理。使用时才会填入资料，默认无人有权限。</p>
        </>
      ) : null}
      <div className="m24-checkout">
        <div className="ws-row">
          <button className="ws-btn" onClick={cancel}>
            返回
          </button>
          <button className="ws-primary" disabled={!!person && !name.trim()} onClick={confirm}>
            {person ? '确认入职' : '确认安装'}
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

const templateSkills = new Set(
  (Object.keys(products) as Sku[])
    .filter((key) => products[key].kind === 'skill')
    .map(skillId),
)

function HistoryPanel({ c, navigate, openStaff }: ModuleProps) {
  const [shown, setShown] = useState(12)
  const records = c.m17?.records ?? []
  const installed = c.m14?.installed.filter((g) => templateSkills.has(g.item.id)) ?? []
  const previous = priorTemplates(c).reverse()
  return (
    <>
      <section className="ws-card ws-stack">
        <h3>已安装的指令包</h3>
        {!installed.length && <p className="ws-muted">尚未安装这里的指令包。</p>}
        {installed.map(({ item, owners, issuer }) => (
          <div className="m24-line m24-entry" key={item.id}>
            <b>{item.name}</b>
            <span>{issuer === c.id && owners.length ? '已授权 ' + owners.length + ' 人' : '未授权'}</span>
          </div>
        ))}
        {navigate && <button className="ws-btn" onClick={() => navigate(14)}>管理技能权限</button>}
      </section>
      <section className="ws-card ws-stack">
        <h3>最近人事记录</h3>
        {!records.length && <p className="ws-muted">暂无人事记录。</p>}
        {records.slice(0, shown).map((r, i) => (
          <div className="m24-line m24-entry" key={i}>
            <span>{r.text}</span>
            {c.staff.some((s) => s.id === r.id) && (
              <button className="ws-btn" onClick={() => openStaff(r.id)}>查看员工</button>
            )}
          </div>
        ))}
      </section>
      {!!previous.length && (
        <section className="ws-card ws-stack">
          <h3>历史模板记录 · 北京时间</h3>
          {previous.slice(0, shown).map((entry) => {
            const current = c.staff.find((s) => s.id === entry.staff)
            const departed = c.m17?.departed.find((s) => s.id === entry.staff)
            return (
              <div key={entry.id} className="m24-line m24-entry">
                <span>
                  {entry.staff ? '员工模板' : '技能指令'} · {entry.name}
                  {current && '（' + current.name + '）'}
                  {departed && '（' + departed.name + ' · 已离岗）'}
                </span>
                <small>{stamp(entry.at)}</small>
              </div>
            )
          })}
        </section>
      )}
      {Math.max(previous.length, records.length) > shown && (
        <button className="ws-btn" onClick={() => setShown(shown + 12)}>
          显示更多
        </button>
      )}
    </>
  )
}

export default function M24Panel(host: ModuleProps) {
  const [tab, setTab] = useState(0)
  const [pending, setPending] = useState<TemplateReview>()
  const top = useRef<HTMLDivElement>(null)
  function pick(key: Sku) {
    try {
      setPending(reviewTemplate(host.c, key))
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
      </div>
      {pending ? (
        <Review host={host} q={pending} cancel={() => setPending(undefined)} />
      ) : tab === 2 ? (
        <HistoryPanel {...host} />
      ) : (
        <Market host={host} staff={tab === 0} pick={pick} />
      )}
    </div>
  )
}
