import { meeting, reserved, roles } from '../../../../../shared/domain/collaboration/project'
import { occupiedBy } from '../../../../../shared/domain/office/people'
import { visits, type Visit } from '../../../../../shared/domain/office/rooms'
import type { Company, Item, Point } from '../../../../../shared/domain/office/model'
import { seatPoint, yaw, route } from '../../../../../shared/domain/office/layout'
import { finished, startVisit, walk, type Trip } from '../life'
import { person } from '../art'
import { EmployeeFigure } from './actor'
import type { Studio } from './geometry'
import { spots } from '../../../../../shared/domain/office/floor'
import { toDesk, toMeeting, meetingChair, platformHeight } from './routes'
import type { Group } from 'three'

type Actor = {
  root: Group
  figure?: EmployeeFigure
  simple?: ReturnType<typeof person>
  seat: string
  look: number
  path: Point[]
  target: string
  trip?: Trip
  activity: string
  meetingSeat: number
}
function back(c: Company, a: Actor, desk: Item) {
  a.trip = undefined
  a.meetingSeat = -1
  a.path = toDesk(c, a.root.position, desk)
  a.target = 'back'
}
type Rehearsal = { id: string; wait: number; keys: number }
export class StudioMotion {
  readonly actors = new Map<string, Actor>()
  private demo?: Rehearsal
  private phase = ''
  private turn = 0
  private layoutKey = ''
  constructor(
    private studio: Studio | undefined,
    private activity: (id: string, text: string) => void,
    private preview: (phase: string) => void,
    private remove: (root: Group) => void = () => {},
  ) {}
  get playing() {
    return !!this.demo
  }
  private announce(text: string) {
    if (this.phase !== text) this.preview(text)
    this.phase = text
  }
  sync(c: Company, build = false) {
    const key = JSON.stringify([c.id, build, c.layout, c.items])
    const edited = key !== this.layoutKey
    this.layoutKey = key
    if (edited) {
      this.demo = undefined
      this.announce('')
    }
    for (const [id, a] of this.actors) {
      const e = c.staff.find((s) => s.id === id)
      if (!e || e.look !== a.look || e.seat !== a.seat) {
        if (this.demo?.id === id) {
          this.demo = undefined
          this.announce('')
        }
        this.remove(a.root)
        a.root.removeFromParent()
        this.actors.delete(id)
      }
    }
    for (const e of c.staff) {
      const desk = c.items.find((i) => i.id === e.seat)
      if (!desk) continue
      let a = this.actors.get(e.id)
      if (a && !edited) continue
      if (!a) {
        const model = this.studio
          ? { figure: new EmployeeFigure(this.studio, e.look) }
          : { simple: person(e.look) }
        const root = model.figure?.root ?? model.simple!.root
        a = {
          ...model,
          root,
          seat: e.seat,
          look: e.look,
          target: '',
          path: [],
          activity: '',
          meetingSeat: -1,
        }
        this.actors.set(e.id, a)
      }
      const p = seatPoint(desk)
      a.root.position.set(p.x, 0, p.z)
      a.root.rotation.y = yaw(desk) + (this.studio ? 0 : 0.26)
      a.target = ''
      a.path = []
      a.meetingSeat = -1
      a.trip = undefined
      a.figure?.pose(0, 0, 0, true, false, true)
    }
  }
  visit(c: Company, kind: Visit, skip = '', report?: string) {
    if (this.demo) this.stop(c)
    const result = startVisit(c, this.actors, kind, this.turn, skip, report)
    if (!result.error) this.turn++
    return result
  }
  private stop(c: Company) {
    const a = this.demo && this.actors.get(this.demo.id)
    if (a?.target === 'preview') back(c, a, c.items.find((i) => i.id === a.seat)!)
    this.demo = undefined
    this.announce('')
  }
  // An explicit visual preview uses the nearest available employee and a
  // reachable destination. It never creates a work order or reserves a seat.
  rehearse(c: Company) {
    if (this.demo) {
      this.stop(c)
      return
    }
    if (!c.staff.length) return { error: '请先招聘员工' }
    const people = [...this.actors].filter(
      ([id, a]) =>
        !a.target &&
        a.figure?.seated &&
        !reserved(c, id) &&
        !c.tasks.some((t) => occupiedBy(t, id)),
    )
    if (!people.length) return { error: '请等员工空闲后再试' }
    for (const kind of ['coffee', 'files', 'read', 'dog'] as const) {
      if (
        [...this.actors.values()].some(
          (a) => a.trip && visits[a.trip.kind].room === visits[kind].room,
        )
      )
        continue
      const goal = spots(kind, c.layout)[0]
      const distance = (p: Point) => Math.hypot(goal.x - p.x, goal.z - p.z)
      people.sort(([, a], [, b]) => distance(a.root.position) - distance(b.root.position))
      for (const [id, a] of people) {
        const path = route(c.items, a.root.position, goal, false, c.layout)
        if (!path.length || distance(path[path.length - 1]) > 0.32) continue
        a.target = 'preview'
        a.path = path
        this.demo = { id, wait: 0.75, keys: 3.5 }
        this.announce('起身')
        return { path: [a.root.position.clone(), ...path] }
      }
    }
    return { error: '活动点暂时不可达，请检查过道或稍后再试' }
  }
  step(c: Company, time: number, dt: number, still: boolean, build = false) {
    const room = !build && c.projects?.find(meeting)
    const attendees = room ? roles.map((k) => room.members[k].id) : []
    for (const [id, a] of this.actors) {
      const desk = c.items.find((i) => i.id === a.seat)!
      const task = c.tasks.find((t) => occupiedBy(t, id))
      const seat = attendees.indexOf(id)
      const attending = seat >= 0
      const reservation = reserved(c, id)
      const busy =
        task?.state === 'doing' ||
        !!(
          reservation &&
          !attending &&
          !task &&
          ('teamRun' in reservation || reservation.stage !== 'failed')
        )
      if (this.demo?.id === id && (task || reservation || attending)) this.stop(c)
      const demo = this.demo?.id === id ? this.demo : undefined
      const p = a.root.position
      if (attending && a.meetingSeat !== seat) {
        a.meetingSeat = seat
        a.path = toMeeting(c, p, seat)
        a.target = 'meeting'
        a.trip = undefined
      } else if (
        !attending &&
        (a.target === 'meeting' || (a.trip && finished(a.trip, this.actors, c, time)))
      ) {
        back(c, a, desk)
      }
      if (demo && a.target === 'preview' && !a.path.length && (demo.wait -= dt) <= 0)
        back(c, a, desk)
      const oldX = p.x,
        oldZ = p.z,
        previous = a.root.rotation.y
      let face = previous
      if (a.path.length && (!a.figure || a.figure.standing)) {
        walk(a.root, a.path, dt * (busy || attending ? 3.45 : 1.85))
        face = a.root.rotation.y
        if (!a.path.length && a.target === 'back') a.target = ''
      }
      if (!a.path.length) {
        face = a.trip
          ? spots(a.trip.kind, c.layout)[a.trip.ids.indexOf(id)].face
          : a.target === 'preview'
            ? face
            : attending
              ? meetingChair(seat, c.layout).face
              : yaw(desk) + (a.figure ? 0 : 0.26)
      }
      const turn = Math.atan2(Math.sin(face - previous), Math.cos(face - previous))
      const instant = (still && !demo) || !a.figure
      a.root.rotation.y = instant
        ? face
        : previous + Math.sign(turn) * Math.min(Math.abs(turn), dt * 9.5)
      if (a.figure) p.y = platformHeight(p, c.layout)
      const sitting =
        (!a.target || attending) && !a.path.length && (instant || Math.abs(turn) < 0.21)
      const waiting = a.trip?.kind === 'chat' && !a.trip.until
      const direction = a.trip && !a.path.length && !waiting ? a.trip.kind : undefined
      const rehearsal = !!demo && sitting && !!a.figure?.seated
      a.figure?.pose(
        dt,
        time,
        Math.hypot(oldX - p.x, oldZ - p.z),
        sitting,
        (!build && busy && !attending) || rehearsal,
        still && !demo,
        direction,
      )
      a.simple?.pose(time + a.look * 1.47, !!a.path.length, sitting, busy, direction)
      if (demo) {
        const phase = sitting
          ? a.figure?.seated
            ? '打字'
            : '坐下'
          : !a.figure?.standing
            ? '起身'
            : a.path.length
              ? '走路'
              : a.target
                ? '停留'
                : '转身'
        if (rehearsal && (demo.keys -= dt) <= 0) this.stop(c)
        else this.announce(phase)
      }
      const text = attending
        ? '开会中'
        : busy
          ? '工作中'
          : task
            ? '已暂停'
            : a.path.length
              ? a.trip?.report
                ? '前往汇报'
                : '走动中'
              : waiting
                ? '等同事'
                : direction
                  ? visits[direction].text
                  : '在工位'
      if (a.activity !== text) {
        a.activity = text
        this.activity(id, text)
      }
    }
  }
}
