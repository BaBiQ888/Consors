import type { Company, Staff } from './model'
import { localDay } from '../organization/finance'
import { involved, occupiedBy, personality } from './people'
import { reserved } from '../collaboration/project'

// Social play is local. No work events, prompts, claims of completion, or new permissions.
export const temperaments = {
  sunny: { label: '热闹派', group: true, line: '人多一点更有趣。' },
  maker: { label: '点子王', group: true, line: '一起试个新玩法吧！' },
  calm: { label: '慢热派', group: false, line: '一张小纸条就很好。' },
  quiet: { label: '观察家', group: false, line: '喜欢把小事慢慢记下来。' },
}
export const drinks = ['桂花茶', '拿铁', '热可可', '柠檬水'] as const
export const corners = ['窗边', '茶水间', '宠物区', '书架旁'] as const
type Temperament = keyof typeof temperaments
type Preference = {
  staff: string
  birthday: string
  style: 'auto' | Temperament
  drink: (typeof drinks)[number]
  corner: (typeof corners)[number]
}
const styles = { analyst: 'quiet', careful: 'calm', driver: 'sunny', inventive: 'maker' } as const

export function preferences(c: Company, s: Staff): Preference {
  return (
    c.m20?.profiles.find((p) => p.staff === s.id) ?? {
      staff: s.id,
      birthday: '',
      style: 'auto',
      drink: drinks[s.look % drinks.length],
      corner: corners[s.look % corners.length],
    }
  )
}
export function temperament(s: Staff, p: Preference): Temperament {
  return p.style === 'auto' ? styles[personality(s)] : p.style
}

const solar = new Map([
  ['01-01', '元旦'],
  ['03-12', '植树节'],
  ['04-23', '世界读书日'],
  ['05-01', '劳动节'],
  ['06-01', '儿童节'],
  ['10-01', '国庆节'],
  ['12-25', '圣诞节'],
  ['12-31', '跨年夜'],
])
const lunar = new Map([
  ['1-1', '春节'],
  ['1-15', '元宵节'],
  ['5-5', '端午节'],
  ['8-15', '中秋节'],
  ['9-9', '重阳节'],
])
function lunarCalendar() {
  try {
    const f = new Intl.DateTimeFormat('en-US-u-ca-chinese', {
      month: 'numeric',
      day: 'numeric',
      timeZone: 'UTC',
    })
    if (f.resolvedOptions().calendar === 'chinese') return f
  } catch {
    /* Engines without the Chinese calendar still show fixed annual events. */
  }
}
const calendar = lunarCalendar()
export const hasLunarCalendar = !!calendar

// day is already a local civil date. Convert that exact label at UTC noon for
// calendar arithmetic, including DST transitions and leap months (e.g. 6bis).
export function festival(day: string) {
  if (!validDate(day)) return ''
  const fixed = solar.get(day.slice(5))
  if (fixed || !calendar) return fixed || ''
  const parts = calendar.formatToParts(new Date(day + 'T12:00:00Z'))
  const part = (type: string) => parts.find((p) => p.type === type)?.value
  return lunar.get(part('month') + '-' + part('day')) || ''
}

const validDate = (s: unknown): s is string =>
  typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s
export function birthdayOn(birthday: string, day: string) {
  return (
    birthday === day.slice(5) ||
    (birthday === '02-29' && day.endsWith('-02-28') && !validDate(day.slice(0, 4) + '-02-29'))
  )
}

const scenes = {
  plane: {
    title: '纸飞机的降落点',
    cue: '一架纸飞机落在了杯垫上，机翼写着「再飞一次」。',
    together: '办一场飞行赛',
    note: '画一张航线图',
    answers: ['这回飞过了两张工位！', '把航线图夹进了笔记本。'],
    bubble: '谁的纸飞机落在这儿了？',
  },
  paw: {
    title: '猫爪盖章',
    cue: '小猫趴在便签本上，正好留下一枚梅花印。',
    together: '召集撸猫小队',
    note: '做一枚猫爪书签',
    answers: ['摸到了软软的肉垫。', '书签上又多了一枚爪印。'],
    bubble: '小猫在给便签盖章呢。',
  },
  plant: {
    title: '绿萝的新叶',
    cue: '卷起的小叶片终于展开了，还差一个名字。',
    together: '发起取名会',
    note: '写一张植物名牌',
    answers: ['全票通过，就叫「小卷」！', '把第一片新叶的日期写在了背后。'],
    bubble: '这片新叶该叫什么？',
  },
  sunset: {
    title: '一张云朵明信片',
    cue: '窗外有一朵鲸鱼形状的云，趁它游走前留个纪念吧。',
    together: '一起比个鲸鱼手势',
    note: '画一张明信片',
    answers: ['合影里连影子也像鲸鱼。', '云朵游进了信封。'],
    bubble: '快看，天上有条鲸鱼！',
  },
  song: {
    title: '午休点歌台',
    cue: '有人轻轻哼着一段旋律，到了副歌却想不起词。',
    together: '接唱下一句',
    note: '送一份轻音乐歌单',
    answers: ['唱到了同一个调上。', '收藏了一段适合下雨天听的旋律。'],
    bubble: '这段旋律你听过吗？',
  },
  birthday: {
    title: '生日会',
    cue: '今天是生日，想留下一份怎样的回忆？',
    together: '一起庆祝',
    note: '送一张手写贺卡',
    answers: ['吹熄了蜡烛，许完愿啦！', '把贺卡放在了工位边。'],
    bubble: '今天想许一个愿望。',
  },
  festival: {
    title: '节日',
    cue: '茶水间挂起了彩旗，白板上留了一块空地。',
    together: '一起拍节日合影',
    note: '留一句节日祝福',
    answers: ['白板上贴了一张笑脸合影。', '把祝福折成了一颗小星星。'],
    bubble: '节日快乐！',
  },
}
type Scene = keyof typeof scenes
const encounters = ['plane', 'paw', 'plant', 'sunset', 'song'] as const
// Keep this draw repeatable over reloads and transfer to a new company ID.
function draw(staff: string, day: string) {
  let seed = 2166136261
  for (const ch of staff + day) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619)
  return encounters[(seed >>> 0) % encounters.length]
}
type Card = { staff: string; day: string; scene: Scene; holiday: string }
export type Memory = Card &
  Pick<Preference, 'drink' | 'corner'> & {
    at: number
    peer: string
    style: Temperament
    choice: 'together' | 'note'
  }
export type M20Data = { profiles: Preference[]; memories: Memory[] }
export const historyLimit = 512
export const cardKey = (card: Card) => [card.staff, card.day, card.scene].join('.')

const validProfile = (p: Preference) =>
  !!p &&
  Object.keys(p).length === 5 &&
  typeof p.staff === 'string' &&
  typeof p.birthday === 'string' &&
  (!p.birthday || validDate('2000-' + p.birthday)) &&
  typeof p.style === 'string' &&
  (p.style === 'auto' || Object.hasOwn(temperaments, p.style)) &&
  drinks.includes(p.drink) &&
  corners.includes(p.corner)

export function validM20(data: unknown, c: Company) {
  const d = data as M20Data
  const roster = new Set([...c.staff, ...(c.m17?.departed || [])].map((s) => s.id))
  if (
    !d ||
    Object.keys(d).length !== 2 ||
    !Array.isArray(d.profiles) ||
    !Array.isArray(d.memories) ||
    d.profiles.length > roster.size ||
    d.memories.length > historyLimit ||
    !d.profiles.every((p) => validProfile(p) && roster.has(p.staff)) ||
    new Set(d.profiles.map((p) => p.staff)).size !== d.profiles.length
  )
    return false
  const seen = new Set<string>()
  for (const m of d.memories) {
    if (
      !m ||
      Object.keys(m).length !== 10 ||
      !roster.has(m.staff) ||
      !Number.isSafeInteger(m.at) ||
      m.at < 0 ||
      m.at > 8640000000000000 ||
      (m.peer !== '' && (!roster.has(m.peer) || m.peer === m.staff)) ||
      !validDate(m.day) ||
      // The stored event date follows the device that authored it. Other
      // devices may have different UTC offsets, from -12 to +14 hours.
      m.at < Date.parse(m.day) - 14 * 3600000 ||
      m.at >= Date.parse(m.day) + 36 * 3600000 ||
      typeof m.style !== 'string' ||
      !Object.hasOwn(temperaments, m.style) ||
      !drinks.includes(m.drink) ||
      !corners.includes(m.corner) ||
      (m.choice !== 'together' && m.choice !== 'note')
    )
      return false
    if (m.scene === 'festival') {
      // Archives may move to a device lacking Intl's lunar calendar.
      const actual = festival(m.day)
      if (
        !m.holiday ||
        (actual || calendar ? m.holiday !== actual : ![...lunar.values()].includes(m.holiday))
      )
        return false
    } else if (m.holiday !== '' || (m.scene !== 'birthday' && m.scene !== draw(m.staff, m.day)))
      return false
    const key = cardKey(m)
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

function life(c: Company): M20Data {
  return (c.m20 ??= { profiles: [], memories: [] })
}
export function saveLife(c: Company, p: Preference) {
  if (!validProfile(p) || !c.staff.some((s) => s.id === p.staff))
    throw Error('请检查在职员工、生日和生活偏好')
  const d = life(c)
  d.profiles = [...d.profiles.filter((row) => row.staff !== p.staff), { ...p }]
}

export function cards(c: Company, s: Staff, day: string): Card[] {
  const result: Card[] = []
  const holiday = festival(day)
  const staff = s.id
  if (birthdayOn(preferences(c, s).birthday, day))
    result.push({ staff, day, scene: 'birthday', holiday: '' })
  if (holiday) result.push({ staff, day, scene: 'festival', holiday })
  result.push({ staff, day, scene: draw(staff, day), holiday: '' })
  return result
}
export function story(card: Card) {
  const scene = scenes[card.scene]
  return { ...scene, title: card.holiday || scene.title }
}
export function reward(m: Memory) {
  const match = temperaments[m.style].group === (m.choice === 'together')
  const points = (m.scene === 'birthday' || m.scene === 'festival' ? 2 : 1) + Number(match)
  return { points, match, result: story(m).answers[m.choice === 'together' ? 0 : 1] }
}
export function interact(
  c: Company,
  card: Card,
  peer: string,
  choice: Memory['choice'],
  now = Date.now(),
) {
  if (!Number.isSafeInteger(now) || now < 0 || !validDate(localDay(now)))
    throw Error('请检查本机日期')
  const s = c.staff.find((v) => v.id === card.staff)
  if (!s || (peer !== '' && (peer === s.id || !c.staff.some((v) => v.id === peer))))
    throw Error('请选择两位不同的在职员工，也可由 CEO 陪伴')
  const current = cards(c, s, localDay(now)).find((v) => cardKey(v) === cardKey(card))
  if (!current || (choice !== 'together' && choice !== 'note'))
    throw Error('活动已变化，请重新选择')
  if (c.m20?.memories.some((m) => cardKey(m) === cardKey(current))) throw Error('这段回忆已经保存')
  const p = preferences(c, s)
  const m: Memory = {
    ...current,
    at: now,
    peer,
    choice,
    drink: p.drink,
    corner: p.corner,
    style: temperament(s, p),
  }
  const d = life(c)
  d.memories.unshift(m)
  if (d.memories.length > historyLimit) d.memories.length = historyLimit
  return m
}

export function bonds(c: Company, staff: string) {
  const friends = c.staff.filter((s) => s.id !== staff)
  const links = new Map(friends.map((s) => [s.id, { s, work: 0, visits: 0, points: 0 }]))
  function count(ids: string[]) {
    for (const id of new Set(ids)) {
      const row = links.get(id)
      if (row) {
        row.work++
        row.points += 2
      }
    }
  }
  for (const t of c.tasks) {
    if (t.state !== 'done' || !t.work?.body || !involved(t, staff)) continue
    count([
      t.owner,
      ...(t.work.plan?.parts.map((p) => p.member.id) ?? []),
      ...(t.work.collaboration?.workers ?? []),
    ])
  }
  for (const p of c.projects ?? []) {
    if (p.stage !== 'archived' && !p.review?.approvals.length) continue
    const members = Object.values(p.members).map((s) => s.id)
    if (members.includes(staff)) count(members)
  }
  for (const m of c.m20?.memories || []) {
    const row = links.get(m.staff === staff ? m.peer : m.peer === staff ? m.staff : '')
    if (row) {
      row.visits++
      row.points += reward(m).points
    }
  }
  return [...links.values()].sort((a, b) => b.points - a.points)
}
export function bondTitle(points: number) {
  return points >= 12 ? '默契搭档' : points >= 6 ? '老朋友' : points >= 2 ? '聊得来' : '初相识'
}

// A view hint only. Working employees and unresolved projects always take priority.
export function officeLife(c: Company, now: number): { staff: string; text: string } | undefined {
  if (!Number.isFinite(now) || now < 0 || !c.staff.length) return
  const day = localDay(now)
  const free = (id: string) =>
    c.staff.some((s) => s.id === id) && !reserved(c, id) && !c.tasks.some((t) => occupiedBy(t, id))
  const latest = c.m20?.memories[0]
  if (latest?.day === day && now >= latest.at && now - latest.at < 90000 && free(latest.staff))
    return { staff: latest.staff, text: reward(latest).result }
  const birthday = c.staff.find((s) => birthdayOn(preferences(c, s).birthday, day) && free(s.id))
  if (birthday) return { staff: birthday.id, text: scenes.birthday.bubble }
  const offset = Math.floor(now / 60000) % c.staff.length
  for (let i = 0; i < c.staff.length; i++) {
    const s = c.staff[(offset + i) % c.staff.length]
    if (!free(s.id)) continue
    const p = preferences(c, s)
    const phrases = [
      scenes[draw(s.id, day)].bubble,
      '想喝一杯' + p.drink + '。',
      '去' + p.corner + '坐坐？',
      temperaments[temperament(s, p)].line,
    ]
    const holiday = festival(day)
    return {
      staff: s.id,
      text: holiday
        ? holiday + '快乐！'
        : phrases[Math.floor(now / 60000 / c.staff.length) % phrases.length],
    }
  }
}
