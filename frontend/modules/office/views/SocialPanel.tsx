import { useMemo, useState } from 'react'
import {
  BookHeart,
  Cake,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Heart,
  Sparkles,
  Users,
} from 'lucide-react'
import Avatar from './Avatar'
import { staffRecord } from '../../../../shared/domain/office/journal'
import { localDay } from '../../../../shared/domain/organization/finance'
import type { Company, Staff } from '../../../../shared/domain/office/model'
import type { ModuleProps } from '../../platform/application/workspace'
import {
  birthdayOn,
  bonds,
  bondTitle,
  cards,
  cardKey,
  corners,
  drinks,
  festival,
  hasLunarCalendar,
  historyLimit,
  interact,
  preferences,
  reward,
  saveLife,
  story,
  temperament,
  temperaments,
  type Memory,
} from '../../../../shared/domain/office/social'

const pad = (v: number) => String(v).padStart(2, '0')
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
type Active = Pick<ModuleProps, 'c' | 'mutate' | 'openStaff'> & { s: Staff; today: string }

function Profile({ c, s, today, mutate, openStaff }: Active) {
  const saved = preferences(c, s)
  const [p, set] = useState(saved)
  const month = Number(p.birthday.slice(0, 2)),
    date = Number(p.birthday.slice(3))
  const automatic = temperament(s, { ...p, style: 'auto' })
  return (
    <form
      className="ws-card ws-stack m20-profile"
      onSubmit={(e) => {
        e.preventDefault()
        mutate((team) => saveLife(team, p), '生活档案已保存')
      }}
    >
      <div className="ws-row m20-split">
        <h3>生活档案</h3>
        <button type="button" className="link" onClick={() => openStaff(s.id)}>
          查看员工档案
          <ChevronRight />
        </button>
      </div>
      <div className="m20-person">
        <Avatar look={s.look} appearance={s.appearance} size={48} />
        <div>
          <strong>{s.name}</strong>
          <p>
            {s.dept} · {s.role}
          </p>
        </div>
      </div>
      <div>
        <div className="ws-row m20-split">
          <b>生日</b>
          <button
            type="button"
            className="link"
            onClick={() => set({ ...p, birthday: today.slice(5) })}
          >
            记为今天
          </button>
        </div>
        <div className="m20-duo">
          <select
            aria-label="生日月份"
            value={month}
            onChange={(e) => {
              const m = Number(e.target.value)
              set({
                ...p,
                birthday: m ? pad(m) + '-' + pad(Math.min(date || 1, daysIn(2000, m))) : '',
              })
            }}
          >
            <option value="0">不设置</option>
            {range(12).map((m) => (
              <option key={m} value={m}>
                {m} 月
              </option>
            ))}
          </select>
          <select
            aria-label="生日日期"
            disabled={!month}
            value={date}
            onChange={(e) =>
              set({ ...p, birthday: pad(month) + '-' + pad(Number(e.target.value)) })
            }
          >
            {!month ? (
              <option value="0">日期</option>
            ) : (
              range(daysIn(2000, month)).map((n) => (
                <option key={n} value={n}>
                  {n} 日
                </option>
              ))
            )}
          </select>
        </div>
        {p.birthday === '02-29' && <small>平年在 2 月 28 日庆祝。</small>}
      </div>
      <label>
        社交性格
        <select
          value={p.style}
          onChange={(e) => set({ ...p, style: e.target.value as typeof p.style })}
        >
          <option value="auto">跟随工作风格 · {temperaments[automatic].label}</option>
          {Object.entries(temperaments).map(([id, v]) => (
            <option key={id} value={id}>
              {v.label}
            </option>
          ))}
        </select>
      </label>
      <div className="m20-duo">
        <label>
          饮品
          <select
            value={p.drink}
            onChange={(e) => set({ ...p, drink: e.target.value as typeof p.drink })}
          >
            {drinks.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          休息地点
          <select
            value={p.corner}
            onChange={(e) => set({ ...p, corner: e.target.value as typeof p.corner })}
          >
            {corners.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <button className="ws-primary">保存生活档案</button>
      <p className="ws-muted">保存后影响休息时的对白和互动反馈，不改变工作方式。生日只记录月日。</p>
    </form>
  )
}

function MemoryNote({ c, m }: { c: Company; m: Memory }) {
  const a = staffRecord(c, m.staff),
    b = staffRecord(c, m.peer)
  const r = reward(m),
    event = story(m)
  const names = [a, b].map((s) =>
    s ? s.name + (c.staff.some((v) => v.id === s.id) ? '' : '（离岗）') : 'CEO',
  )
  return (
    <div className="m20-note">
      <div className="ws-row m20-split">
        <strong>{names.join(' 和 ')}</strong>
        <small>{m.day}</small>
      </div>
      <p>
        {event.title} · {event[m.choice]}。{r.result}
      </p>
      <div className="ws-row">
        <small>
          {m.corner} · {m.drink} · {temperaments[m.style].label}
        </small>
        <b>
          <Heart size={14} />
          {m.peer ? '默契' : '心情'} +{r.points}
          {r.match ? ' · 正合心意' : ''}
        </b>
      </div>
    </div>
  )
}

function Afternoon({ c, s, today, mutate, peers }: Active & { peers: ReturnType<typeof bonds> }) {
  const p = preferences(c, s)
  const trait = temperaments[temperament(s, p)]
  const deck = cards(c, s, today)
  const [slot, setSlot] = useState(0)
  const card = deck[slot] || deck[0],
    event = story(card)
  const [invited, invite] = useState(peers[0]?.s.id || '')
  const partner = peers.find((v) => v.s.id === invited)
  const peer = partner?.s.id || ''
  const memory = c.m20?.memories.find((m) => cardKey(m) === cardKey(card))
  function play(choice: Memory['choice']) {
    mutate((team) => {
      interact(team, card, peer, choice)
    }, '已收进回忆册')
  }
  return (
    <section
      className={'ws-card ws-stack m20-scene' + (card.scene === 'birthday' ? ' m20-party' : '')}
    >
      <div className="ws-row m20-split">
        <span className="m20-kicker">
          <Sparkles size={16} />
          {s.name}的休息时间
        </span>
        {deck.length > 1 && (
          <div className="m20-tabs">
            {deck.map((v, i) => (
              <button key={v.scene} aria-pressed={card === v} onClick={() => setSlot(i)}>
                {v.scene === 'birthday' ? '生日' : v.holiday || '日常'}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="m20-post">
        <Avatar look={s.look} appearance={s.appearance} size={72} />
        <div>
          <h2>
            {card.scene === 'birthday' ? s.name + '的' : ''}
            {event.title}
          </h2>
          <p>{event.cue}</p>
        </div>
      </div>
      {memory ? (
        <div role="status">
          <MemoryNote c={c} m={memory} />
        </div>
      ) : (
        <>
          <div className="m20-quote">
            <strong>{trait.label}</strong>「{trait.line}」<br />
            <span>
              今天想在{p.corner}喝一杯{p.drink}。
            </span>
          </div>
          <div className="ws-row">
            <label htmlFor="m20-guest">邀请谁</label>
            <select id="m20-guest" value={peer} onChange={(e) => invite(e.target.value)}>
              {peers.map(({ s: friend, points }) => (
                <option key={friend.id} value={friend.id}>
                  {friend.name} · {bondTitle(points)}
                </option>
              ))}
              <option value="">CEO 陪伴</option>
            </select>
          </div>
          {partner && partner.points >= 6 && (
            <p className="m20-surprise">
              <Sparkles size={15} />
              {partner.s.name}已经把{s.name}爱喝的{p.drink}放在{p.corner}了。
            </p>
          )}
          <div className="m20-duo">
            <button className="ws-primary" onClick={() => play('together')}>
              <Users />
              {event.together}
            </button>
            <button className="ws-btn" onClick={() => play('note')}>
              <Heart />
              {event.note}
            </button>
          </div>
          <p className="ws-muted">
            {partner ? '和' + partner.s.name + '一起增加默契' : 'CEO 陪伴只记录心情'}
            。每人每种活动每天可发起一次。
          </p>
        </>
      )}
    </section>
  )
}

function Today(props: Active & { select: (id: string) => void }) {
  const { c, s, today, select } = props
  const peers = useMemo(() => bonds(c, s.id), [c, s.id])
  const first = cards(c, s, today)[0]
  return (
    <div className="m20-columns">
      <div className="ws-stack">
        <Afternoon key={cardKey(first)} {...props} peers={peers} />
        <section className="ws-card ws-stack">
          <div className="ws-row m20-split">
            <h3>同事关系</h3>
            <small>点头像查看对方</small>
          </div>
          <div className="m20-friends">
            {peers.map(({ s: peer, work, visits, points }) => (
              <button key={peer.id} onClick={() => select(peer.id)}>
                <Avatar look={peer.look} appearance={peer.appearance} size={38} />
                <span>
                  <strong>
                    {peer.name} · {bondTitle(points)}
                  </strong>
                  <small>
                    共同验收 {work} · 生活互动 {visits}
                  </small>
                </span>
                <b>默契 {points}</b>
              </button>
            ))}
            {!peers.length && (
              <p className="ws-muted">有第二名员工后，就可以邀请同事参加活动了。</p>
            )}
          </div>
          <p className="ws-muted">
            每份共同验收的交付加 2 点，回忆册里的互动每次加 1 到 3 点。达到 2、6、12
            点会更新关系称号。
          </p>
        </section>
      </div>
      <Profile key={s.id} {...props} />
    </div>
  )
}

function Calendar({ c, today, visit }: { c: Company; today: string; visit: (id: string) => void }) {
  const [day, pick] = useState(today)
  const [year, month] = day.split('-').map(Number)
  const first = day.slice(0, 8) + '01'
  const leading = (new Date(first).getUTCDay() + 6) % 7
  const days = useMemo(
    () =>
      range(daysIn(year, month)).map((i) => {
        const key = first.slice(0, 8) + pad(i)
        const parties = c.staff.filter((s) => birthdayOn(preferences(c, s).birthday, key))
        const moments = (c.m20?.memories || []).filter((m) => m.day === key)
        return { key, i, parties, moments, holiday: festival(key) }
      }),
    [c, year, month, first],
  )
  const selected = days.find((d) => d.key === day)!
  function move(by: number) {
    pick(new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 10))
  }
  return (
    <div className="m20-columns">
      <section className="ws-card ws-stack">
        <div className="ws-row m20-split">
          <h3>
            {year} 年 {month} 月
          </h3>
          <div className="m20-tabs">
            <button aria-label="上月" onClick={() => move(-1)} disabled={first === '1900-01-01'}>
              <ChevronLeft />
            </button>
            <button onClick={() => pick(today)}>今天</button>
            <button aria-label="下月" onClick={() => move(1)} disabled={first === '9999-12-01'}>
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="m20-days">
          {[...'一二三四五六日'].map((ch) => (
            <small key={ch}>{ch}</small>
          ))}
          {days.map(({ key, i, parties, moments, holiday }) => {
            const captions = [
              holiday,
              ...parties.map((s) => s.name + '生日'),
              moments.length ? moments.length + '段回忆' : '',
            ].filter(Boolean)
            return (
              <button
                key={key}
                style={i === 1 ? { gridColumnStart: leading + 1 } : undefined}
                aria-current={key === today ? 'date' : undefined}
                aria-pressed={day === key}
                aria-label={[key, ...captions].join(' ')}
                onClick={() => pick(key)}
              >
                {i}
                <span>
                  {parties.length > 0 && <i className="m20-birthday" />}
                  {holiday && <i className="m20-holiday" />}
                  {moments.length > 0 && <i className="m20-memory" />}
                </span>
              </button>
            )
          })}
        </div>
        <div className="ws-row m20-legend">
          <span>
            <i className="m20-birthday" />
            生日
          </span>
          <span>
            <i className="m20-holiday" />
            节日
          </span>
          <span>
            <i className="m20-memory" />
            回忆
          </span>
        </div>
        <small>
          按本机日期显示。生日用当前在职档案推算，已发生的互动以回忆为准。
          {!hasLunarCalendar && '当前设备无法显示农历节日。'}
        </small>
      </section>
      <section className="ws-card ws-stack">
        <h3>
          {day} {selected.holiday && '· ' + selected.holiday}
        </h3>
        {selected.parties.map((s) => (
          <button className="ws-btn" key={s.id} onClick={() => visit(s.id)}>
            <Cake />
            {s.name}的生日
            <ChevronRight />
          </button>
        ))}
        {!selected.parties.length && !selected.holiday && !selected.moments.length && (
          <p className="ws-muted">这一天没有特别安排。</p>
        )}
        {(selected.parties.length > 0 || selected.holiday) && <small>活动仅限当天参加。</small>}
        {selected.moments.map((m) => (
          <MemoryNote key={cardKey(m)} c={c} m={m} />
        ))}
      </section>
    </div>
  )
}

function Album({ c }: { c: Company }) {
  const [person, set] = useState(''),
    [count, more] = useState(10)
  const rows = (c.m20?.memories || []).filter(
    (m) => !person || m.staff === person || m.peer === person,
  )
  return (
    <section className="ws-stack ws-card">
      <div className="ws-row">
        <h3>回忆册 · {rows.length}</h3>
        <select
          aria-label="按员工筛选回忆"
          value={person}
          onChange={(e) => {
            set(e.target.value)
            more(10)
          }}
        >
          <option value="">全体员工</option>
          {c.staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
          {c.m17?.departed.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}（离岗）
            </option>
          ))}
        </select>
      </div>
      <small>按互动顺序保留最近 {historyLimit} 段回忆，称号按保留的回忆和已验收作品计算。</small>
      {!rows.length && (
        <p className="ws-muted">还没有回忆。去「今日」选一位员工，留下第一段小故事。</p>
      )}
      {rows.slice(0, count).map((m) => (
        <MemoryNote key={cardKey(m)} c={c} m={m} />
      ))}
      {rows.length > count && (
        <button className="ws-btn" onClick={() => more(count + 10)}>
          查看更多
        </button>
      )}
    </section>
  )
}

const tabs = [
  { name: '今日', Icon: Coffee },
  { name: '生活日历', Icon: CalendarDays },
  { name: '回忆册', Icon: BookHeart },
]
export default function M20Panel({ c, mutate, openStaff, seed }: ModuleProps) {
  const [tab, show] = useState('今日'),
    [who, choose] = useState(seed?.name === '员工编号' ? seed.text : '')
  const today = localDay(Date.now())
  const celebrants = c.staff.filter((s) => birthdayOn(preferences(c, s).birthday, today))
  const s = c.staff.find((v) => v.id === who) || celebrants[0] || c.staff[0]
  function visit(id: string) {
    choose(id)
    show('今日')
  }
  return (
    <div className="ws-stack m20">
      <div className="ws-row m20-split">
        <div className="m20-tabs">
          {tabs.map(({ name, Icon }) => (
            <button key={name} aria-pressed={name === tab} onClick={() => show(name)}>
              <Icon />
              {name}
            </button>
          ))}
        </div>
        <small>{today} · 仅游戏互动，不消耗模型额度</small>
      </div>
      {tab === '回忆册' ? (
        <Album c={c} />
      ) : tab === '生活日历' ? (
        <Calendar c={c} today={today} visit={visit} />
      ) : !s ? (
        <p className="ws-card">办公室还没有员工。先在「人才管理」录用一位同事吧。</p>
      ) : (
        <>
          <div className="ws-row">
            <label htmlFor="m20-employee">当前员工</label>
            <select id="m20-employee" value={s.id} onChange={(e) => visit(e.target.value)}>
              {c.staff.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.role}
                  {celebrants.includes(v) ? ' · 今天生日' : ''}
                </option>
              ))}
            </select>
            {celebrants.length > 0 && (
              <button className="ws-btn" onClick={() => show('生活日历')}>
                <Cake />
                今天 {celebrants.length} 人过生日
              </button>
            )}
          </div>
          <Today c={c} s={s} today={today} mutate={mutate} openStaff={openStaff} select={visit} />
        </>
      )}
    </div>
  )
}
