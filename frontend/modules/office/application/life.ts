import { amenity, angle, project, spots } from '../../../../shared/domain/office/floor'
import { sofaVisit, type Layout } from '../../../../shared/domain/office/layout'
import type { Group } from 'three'
import { occupiedBy, skills } from '../../../../shared/domain/office/people'
import { reserved } from '../../../../shared/domain/collaboration/project'
import { route, type Company, type Item, type Point } from '../../../../shared/domain/office/model'
import { rooms, visits, type Visit } from '../../../../shared/domain/office/rooms'

export type Trip = {
  kind: Visit
  ids: string[]
  until: number
  report?: string
  sofa?: ReturnType<typeof sofaVisit>
}
type Traveler = { placement?: Point; root: Group; target: string; trip?: Trip; path: Point[] }
function available(c: Company, id: string) {
  return !reserved(c, id) && !c.tasks.some((t) => occupiedBy(t, id))
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)

// Reserve both places before anybody leaves a desk. Snapping onto another
// aisle is fine for getting out of a chair, but not for a blocked destination.
export function startVisit(
  c: Company,
  actors: Map<string, Traveler>,
  kind: Visit,
  turn: number,
  skip: string,
  report?: string,
) {
  const task = report && reportTask(c, report)
  if (report && (!task || kind !== 'brief')) return { error: '这份汇报已处理' }
  let sofa = kind === 'read' ? sofaVisit(c.items, c.layout) : undefined
  const cushion = sofa?.steps.at(-1)
  if (cushion && [...actors.values()].some(a => a.placement && distance(a.placement, cushion) < 0.7))
    return { error: '沙发上有人，稍后再约吧' }
  const v = visits[kind],
    targets = spots(kind, c.layout)
  if (!targets.length)
    return { error: kind === 'wash' ? '请先在卫生间放置洗手台' : '请先在茶水间放置咖啡机台' }
  const existing = [...actors.values()].find(
    (a) => a.trip && visits[a.trip.kind].room === v.room,
  )?.trip
  if (task && existing?.report === report) return { names: task.work!.delegation!.lead.name }
  // A lone coffee drinker may host a tea break. Keep their original trip if
  // no colleague can join or the second spot is blocked.
  const host =
    kind === 'chat' && existing?.kind === 'coffee'
      ? c.staff.find((e) => e.id === existing.ids[0] && e.id !== skip && available(c, e.id))
      : undefined
  if (existing && !host) return { error: rooms[v.room].name + '有人，稍后再约吧' }
  const people = c.staff.filter((e) => {
    const actor = actors.get(e.id)
    return (
      (!task || e.id === task.owner) &&
      e.id !== skip &&
      actor &&
      !actor.target &&
      available(c, e.id)
    )
  })
  if (!c.staff.length) return { error: '没有空闲员工，请先招聘员工' }
  if (people.length + Number(!!host) < targets.length)
    return { error: targets.length === 2 ? '茶歇需要两位空闲员工' : '暂时没有空闲员工' }
  const queue = people.slice(turn % people.length).concat(people.slice(0, turn % people.length))
  if (host) queue.unshift(host)
  const plans = []
  for (const spot of targets) {
    let path: Point[] = []
    const index = queue.findIndex((e) => {
      const from = actors.get(e.id)!.root.position
      if (sofa) {
        path = route(c.items, from, sofa.start, false, c.layout)
        if (path.length && distance(path.at(-1)!, sofa.start) < 0.32) return true
        sofa = undefined
      }
      path = route(c.items, from, spot, false, c.layout)
      return path.length > 0 && distance(path.at(-1)!, spot) < 0.32
    })
    if (index < 0) return { error: '通道被挡住了，请在布置模式下移开家具' }
    const [employee] = queue.splice(index, 1)
    if (sofa) path.push(sofa.start, ...sofa.steps)
    else if (c.layout?.interiors) path.push(spot)
    plans.push({ employee, path })
  }
  const trip: Trip = {
    kind,
    ids: plans.map((p) => p.employee.id),
    until: 0,
    ...(report ? { report } : {}),
    ...(sofa ? { sofa } : {}),
  }
  for (const { employee, path } of plans) {
    const a = actors.get(employee.id)!
    a.path = path
    a.target = kind
    a.trip = trip
  }
  return { names: plans.map((p) => p.employee.name).join('、') }
}

function reportTask(c: Company, attempt: string) {
  return c.tasks.find(
    (t) =>
      t.work?.delegation &&
      t.work.attempt === attempt &&
      ['review', 'blocked', 'failed'].includes(t.state),
  )
}
const chatDuration = 13
export function speech(trip: Trip, c: Company, time: number) {
  if (!trip.until || time >= trip.until) return
  if (trip.kind === 'brief') {
    const speaker = trip.ids[0]
    if (trip.report) {
      const t = reportTask(c, trip.report)
      if (!t) return
      const parts = t.work!.parts ?? []
      const missing = parts.filter((p) => !p.count).map((p) => skills[p.kind])
      const risks = parts.find((p) => p.kind === 'risks')?.count
      const line =
        t.state === 'failed'
          ? '这次分工没能完成，请查看执行记录。'
          : missing.length
            ? '还缺「' + missing.join('、') + '」的依据。'
            : parts.length +
              ' 项工作已交齐，' +
              (risks ? '有 ' + risks + ' 条风险请你核对。' : '请你验收。')
      return { speaker, line }
    }
    const tasks = c.tasks.filter((t) => t.work && t.owner === speaker)
    const approved = tasks.filter((t) => t.state === 'done').length
    const review = tasks.filter((t) => t.state === 'review').length
    return {
      speaker,
      line: '工作记录 · ' + approved + ' 项已验收，' + review + ' 项待验收。',
    }
  }
}

// On an interruption (including reassignment/removal), dissolve the whole
// invitation. The shared timer starts only when the last person arrives.
export function finished(trip: Trip, actors: Map<string, Traveler>, c: Company, time: number) {
  if (trip.report && !reportTask(c, trip.report)) return true
  if (trip.ids.some((id) => actors.get(id)?.trip !== trip || !available(c, id))) return true
  if (!trip.until && trip.ids.every((id) => !actors.get(id)!.path.length))
    trip.until = time + (trip.kind === 'chat' ? chatDuration : 9)
  return !!trip.until && time >= trip.until
}

// Carry the remaining distance through a corner, even at low frame rates.
export function walk(root: Group, path: Point[], budget: number) {
  const p = root.position
  while (path.length && budget > 0) {
    const q = path[0],
      dx = q.x - p.x,
      dz = q.z - p.z,
      d = Math.hypot(dx, dz)
    if (d > 0.001) root.rotation.y = Math.atan2(dx, dz)
    if (d > budget) {
      p.x += (dx * budget) / d
      p.z += (dz * budget) / d
      break
    }
    p.x = q.x
    p.z = q.z
    path.shift()
    budget -= d
  }
}

const rambles = [
  [
    { x: -3.2, z: 4.4 },
    { x: -4.4, z: 0.4 },
    { x: -1.6, z: 4.4 },
  ],
  [
    { x: 5.2, z: 1.2 },
    { x: 3.6, z: 4.4 },
    { x: 3.6, z: 1.2 },
  ],
]
export function companion(index: number, root: Group) {
  const type = index ? 'dog' : 'cat'
  let pad = amenity(type)
  let path: Point[] = [],
    next = 0,
    home = true,
    happy = 0,
    visiting = false
  function reset(time: number, layout?: Layout) {
    pad = amenity(type, layout)
    root.position.set(pad.x, 0.09, pad.z)
    root.rotation.y = angle(pad) + (index ? -0.22 : 0.92)
    path = []
    home = true
    happy = 0
    visiting = false
    next = time + (index ? 7 : 13)
  }
  function go(items: Item[], destination: Point, planData?: Layout) {
    const plan = route(items, root.position, destination, true, planData)
    if (!plan.length || distance(plan.at(-1)!, destination) > 0.3) return
    if (destination === pad) plan.push(pad)
    path = plan
    home = destination === pad
  }
  reset(0)
  return {
    reset,
    play(time: number) {
      happy = time + 2.8
    },
    step(
      items: Item[],
      time: number,
      dt: number,
      roam: boolean,
      visitor?: Traveler,
      layout?: Layout,
    ) {
      const playing = happy > time
      if (visitor && !visiting) {
        if (!home) go(items, pad, layout)
        visiting = true
      } else if (!visitor) {
        visiting = false
        if (roam && !path.length && !playing && time >= next) {
          const choices = rambles[index]
          go(
            items,
            home ? project(type, choices[Math.floor(Math.random() * choices.length)], layout) : pad,
            layout,
          )
          next = time + 10 + Math.random() * 9
        }
      }
      if (!playing && path.length) {
        walk(root, path, dt * (index ? 1.6 : 1.13))
        if (!path.length) {
          root.rotation.y = home
            ? angle(pad) + (index ? -0.22 : 0.92)
            : Math.random() * Math.PI - 1.57
          next = time + (home ? 12 : 4) + Math.random() * 5
        }
      }
      const together =
        !!visitor &&
        !visitor.path.length &&
        !path.length &&
        distance(root.position, visitor.root.position) < 1.55
      if (together) {
        const p = visitor!.root.position
        root.rotation.y = Math.atan2(p.x - root.position.x, p.z - root.position.z)
      }
      const excited = playing || (together && time % 3 < 1.28)
      return {
        happy: excited,
        moving: !playing && !!path.length,
        resting: roam && home && !visitor && !playing && !path.length && next - time > 6,
      }
    },
    type,
  }
}
