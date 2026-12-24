import { meeting, reserved, roles } from '../../../../../shared/domain/collaboration/project'
import { occupiedBy } from '../../../../../shared/domain/office/people'
import { visits, type Visit } from '../../../../../shared/domain/office/rooms'
import type { Company } from '../../../../../shared/domain/office/model'
import { finished, startVisit, walk } from '../life'
import { EmployeeFigure } from './actor'
import type { Studio } from './geometry'
import { pathTo, platform, seats, stops } from './routes'

function assignedSeats(c: Company) {
  const room = c.projects?.find(meeting)
  const attendees = new Set(room ? roles.map((k) => room.members[k].id) : [])
  const meetingSeats = [1, 2, 4, 6]
  const order = new Map<string, number>()
  // Preserve seated attendees and move only people who need to trade places.
  const template = [2, 1, 0, 3, 4, 5]
  const desks = c.items.filter((i) => i.kind === 'desk' && c.staff.some((s) => s.seat === i.id))
  for (const e of c.staff) {
    const index = desks.findIndex((d) => d.id === e.seat)
    const seat = c.staff.length < 3 ? [0, 3][index] : template[index]
    if (
      seat !== undefined &&
      ![...order.values()].includes(seat) &&
      (!room || meetingSeats.includes(seat) === attendees.has(e.id))
    )
      order.set(e.id, seat)
  }
  for (const e of c.staff)
    if (!order.has(e.id)) {
      const pool = !room ? template : attendees.has(e.id) ? meetingSeats : [0, 3, 5]
      order.set(e.id, pool.find((n) => ![...order.values()].includes(n))!)
    }
  return { order, attendees }
}
function returnToSeat(a: EmployeeFigure) {
  a.trip = undefined
  a.path = pathTo(a.root.position, seats[a.seat], a.path[0])
  a.target = a.path.length ? 'back' : ''
}

type Rehearsal = { id: string; wait: number; keys: number }
export class StudioMotion {
  readonly actors = new Map<string, EmployeeFigure>()
  private turn = 0
  private demo?: Rehearsal
  private attendees = new Set<string>()
  constructor(
    private studio: Studio,
    private activity: (id: string, text: string) => void,
    private preview: (phase: string) => void,
  ) {}

  sync(c: Company) {
    const { order, attendees } = assignedSeats(c)
    this.attendees = attendees
    for (const [id, a] of this.actors) {
      const person = c.staff.find((s) => s.id === id)
      if (!person || person.look !== a.look) {
        if (this.demo?.id === id) this.stop()
        a.root.removeFromParent()
        this.actors.delete(id)
      }
    }
    for (const person of c.staff) {
      const id = person.id,
        seat = order.get(id)!
      const existing = this.actors.get(id)
      if (!existing) {
        const a = new EmployeeFigure(this.studio, person.look)
        a.seat = seat
        const at = seats[seat]
        a.root.position.set(at.x, platform(at), at.z)
        a.root.rotation.y = at.face
        this.actors.set(id, a)
        this.studio.scene.add(a.root)
      } else if (existing.seat !== seat) {
        existing.seat = seat
        returnToSeat(existing)
      }
    }
  }
  visit(c: Company, kind: Visit, skip = '', report?: string) {
    const result = startVisit(c, this.actors, kind, this.turn, skip, report, {
      spots: stops[kind],
      path: pathTo,
    })
    if (!result.error) this.turn++
    return result
  }
  // Explicit visual rehearsal; it never edits a task or reports a working state.
  rehearse(c: Company) {
    if (this.demo) {
      this.stop()
      return
    }
    const id = c.staff.find((e) => this.actors.get(e.id)?.seat === 0)?.id
    if (!id) return c.staff.length ? '等前排员工回到工位后再试' : '请先招聘员工'
    const a = this.actors.get(id)
    if (
      !a ||
      a.target ||
      !a.seated ||
      a.seat !== 0 ||
      reserved(c, id) ||
      c.tasks.some((t) => occupiedBy(t, id)) ||
      [...this.actors.values()].some((v) => v.trip?.kind === 'coffee' || v.trip?.kind === 'chat')
    )
      return '请等前排员工和咖啡角空闲后再试'
    this.demo = { id, wait: 0.75, keys: 3.5 }
    a.target = 'preview'
    a.path = pathTo(a.root.position, stops.coffee[0])
    this.preview('起身')
    return undefined
  }
  private stop() {
    const a = this.demo && this.actors.get(this.demo.id)
    if (a?.target === 'preview') returnToSeat(a)
    this.demo = undefined
    this.preview('')
  }
  step(c: Company, time: number, dt: number, still: boolean) {
    for (const [id, a] of this.actors) {
      const task = c.tasks.find((t) => occupiedBy(t, id))
      const attending = this.attendees.has(id)
      const reservation = reserved(c, id)
      const busy =
        task?.state === 'doing' ||
        !!(
          reservation &&
          !attending &&
          !task &&
          ('teamRun' in reservation || reservation.stage !== 'failed')
        )
      if (this.demo?.id === id && (task || reservation || a.seat !== 0)) this.stop()
      const demo = this.demo?.id === id ? this.demo : undefined
      if (a.trip && finished(a.trip, this.actors, c, time)) returnToSeat(a)
      if (demo && a.target === 'preview' && !a.path.length && (demo.wait -= dt) <= 0)
        returnToSeat(a)
      const p = a.root.position
      const oldX = p.x,
        oldZ = p.z
      const previous = a.root.rotation.y
      let face = previous
      if (a.path.length && a.standing) {
        walk(a.root, a.path, dt * (busy || attending ? 2.38 : 1.62))
        face = a.root.rotation.y
        if (!a.path.length && a.target === 'back') a.target = ''
      }
      if (!a.path.length) {
        face = a.trip
          ? stops[a.trip.kind][a.trip.ids.indexOf(id)].face
          : a.target === 'preview'
            ? stops.coffee[0].face
            : seats[a.seat].face
      }
      const turn = Math.atan2(Math.sin(face - previous), Math.cos(face - previous))
      a.root.rotation.y = still
        ? face
        : previous + Math.sign(turn) * Math.min(Math.abs(turn), dt * 9.5)
      p.y = platform(p)
      const sitting = !a.target && !a.path.length && (still || Math.abs(turn) < 0.21)
      const direction = a.trip && !a.path.length ? a.trip.kind : undefined
      const rehearsal = !!demo && sitting && a.seated
      a.pose(
        dt,
        time,
        Math.hypot(oldX - p.x, oldZ - p.z),
        sitting,
        (busy && !attending) || rehearsal,
        still && !demo,
        direction,
      )
      if (demo) {
        const phase = sitting
          ? a.seated
            ? '打字'
            : '坐下'
          : !a.standing
            ? '起身'
            : a.path.length
              ? '走路'
              : a.target
                ? '茶歇'
                : '转身'
        if (rehearsal && (demo.keys -= dt) <= 0) this.stop()
        else this.preview(phase)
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
