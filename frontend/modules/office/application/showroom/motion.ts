import { meeting, reserved, roles } from '../../../../../shared/domain/collaboration/project'
import { occupiedBy } from '../../../../../shared/domain/office/people'
import { visits, type Visit } from '../../../../../shared/domain/office/rooms'
import type { Company, Item, Point } from '../../../../../shared/domain/office/model'
import { seatPoint, yaw, route } from '../../../../../shared/domain/office/layout'
import { finished, startVisit, walk, speech, type Trip } from '../life'
import { person } from '../art'
import type { Seat } from '../seats'
import { roomSound } from './roomSound'
import { script } from './performance'
import { greeting } from '../patrolAim'
import { directionFor } from '../conversation/focus'
import { MeetingSpeech } from './meetingSpeech'
import { EmployeeFigure } from './actor'
import type { Studio } from './geometry'
import { entrance, spots } from '../../../../../shared/domain/office/floor'
import { capacity, toDesk, toMeeting, meetingChair, platformHeight } from './routes'
import type { Group } from 'three'

type Actor = {
  root: Group
  figure?: EmployeeFigure
  simple?: ReturnType<typeof person>
  seat: string
  placement?: Seat
  look: number
  appearance?: string
  path: Point[]
  target: string
  trip?: Trip
  activity: string
  meetingSeat: number
  swivel?: number
  baseYaw?: number
  wait: number
}
function leaveSofa(a: Actor): Point[] {
  const sofa = a.trip?.sofa
  if (!sofa || a.path.length > sofa.steps.length) return []
  return a.path.length === 2 ? [sofa.start] : [sofa.steps[0], sofa.start]
}
function back(c: Company, a: Actor, desk: Item) {
  const exit = leaveSofa(a)
  a.trip = undefined
  a.wait = 0
  a.meetingSeat = -1
  a.path = [...exit, ...toDesk(c, exit.at(-1) ?? a.root.position, desk)]
  a.target = 'back'
}
type Rehearsal = { id: string; wait: number; keys: number }
export class StudioMotion {
  readonly actors = new Map<string, Actor>()
  private discussion?: { id: string; remaining: number }
  private briefing?: Trip
  private turns = new Map<string, number>()
  private demonstration?: { ids: string[]; remaining: number }
  private demo?: Rehearsal
  private phase = ''
  private readonly speech = new MeetingSpeech()
  suspend() {
    this.speech.clear()
    roomSound.stop()
  }
  private line?: { owner: string; start: number; speech: ReturnType<typeof script> }
  answer(owner: string, text: string, time: number) {
    this.line = { owner, start: time, speech: script(text.slice(0, 120)) }
  }
  private turn = 0
  private layoutKey = ''
  constructor(
    private studio: Studio | undefined,
    private activity: (id: string, text: string) => void,
    private preview: (phase: string) => void,
    private remove: (root: Group) => void = () => {},
  ) {}
  get playing() {
    return !!(this.demo || this.demonstration)
  }
  private announce(text: string) {
    if (this.phase !== text) this.preview(text)
    this.phase = text
  }
  meetingInUse(c: Company) {
    return !!(this.demonstration || this.discussion || c.projects?.some(meeting))
  }
  sync(c: Company, build = false, occupants?: Map<string, Seat>) {
    const key = JSON.stringify([c.id, build, c.layout, c.items])
    const edited = key !== this.layoutKey
    this.layoutKey = key
    this.speech.sync(c, edited || build)
    // Render a new agenda or contributions, never replay saved minutes on
    // opening a company. Participation alone does not reserve a worker.
    const turns = new Map<string, number>()
    if (edited) this.discussion = undefined
    for (const m of c.m16?.meetings ?? []) {
      if (!m.issues.some((i) => !i.resolution)) continue
      const posts = m.issues.reduce((n, i) => n + i.posts.length, 0)
      turns.set(m.id, posts)
      if (!edited && !build && posts > (this.turns.get(m.id) ?? -1))
        this.discussion = { id: m.id, remaining: 18 }
    }
    this.turns = turns
    if (this.discussion && !turns.has(this.discussion.id)) this.discussion = undefined
    if (edited) {
      this.demonstration = undefined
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
        a.figure?.dispose()
        a.root.removeFromParent()
        this.actors.delete(id)
      }
    }
    for (const e of c.staff) {
      const desk = c.items.find((i) => i.id === e.seat)
      const assigned = occupants?.get(e.id)
      const placement = assigned?.desk === e.seat ? undefined : assigned
      if (!desk && !placement) continue
      let a = this.actors.get(e.id)
      const continuing = !!a && !edited && a.placement?.key === placement?.key
        && a.placement?.x === placement?.x && a.placement?.z === placement?.z
      const appearance = JSON.stringify(e.appearance)
      if (!a || a.appearance !== appearance) {
        const model = this.studio
          ? {
              figure: new EmployeeFigure(
                this.studio,
                e.look,
                e.appearance,
                a?.figure,
                undefined,
                undefined,
                this.actors.size + e.look,
              ),
            }
          : { simple: person(e.look, e.appearance) }
        const root = model.figure?.root ?? model.simple!.root
        if (a) {
          // Keep the route, meeting seat and gait when changing clothes mid-stride.
          root.position.copy(a.root.position)
          root.rotation.copy(a.root.rotation)
          this.remove(a.root)
          a.figure?.dispose()
          a.root.removeFromParent()
          Object.assign(a, model, { root, appearance })
        } else {
          a = {
            ...model,
            appearance,
            root,
            seat: e.seat,
            look: e.look,
            target: '',
            path: [],
            activity: '',
            meetingSeat: -1,
            wait: 0,
          }
          this.actors.set(e.id, a)
        }
      }
      if (continuing) continue
      a.placement = placement
      a.swivel = 0
      a.baseYaw = undefined
      const p = placement ?? seatPoint(desk!)
      a.root.position.set(p.x, placement?.lift ?? 0, p.z)
      a.root.rotation.y = placement?.face ?? yaw(desk!) + (this.studio ? 0 : 0.26)
      a.target = placement ? 'placed' : ''
      a.path = []
      a.meetingSeat = -1
      a.wait = 0
      a.trip = undefined
      a.figure?.pose(0, 0, 0, true, false, true)
    }
  }
  visit(c: Company, kind: Visit, skip = '', report?: string) {
    if (this.playing) this.stop(c)
    const result = startVisit(c, this.actors, kind, this.turn, skip, report)
    if (!result.error) this.turn++
    return result
  }
  private stop(c: Company) {
    if (this.demonstration) this.suspend()
    this.demonstration = undefined
    const a = this.demo && this.actors.get(this.demo.id)
    if (a?.target === 'preview') back(c, a, c.items.find((i) => i.id === a.seat)!)
    this.demo = undefined
    this.announce('')
  }
  // An explicit visual preview uses the nearest available employee and a
  // reachable destination. It never creates a work order or reserves a seat.
  rehearse(c: Company) {
    if (this.playing) {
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
      if (!goal) continue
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
  previewMeeting(c: Company) {
    if (this.playing) {
      this.stop(c)
      return
    }
    if (this.discussion || c.projects?.some(meeting)) return { error: '会议室正在使用中' }
    const ids = [...this.actors]
      .filter(
        ([id, a]) =>
          (!a.target || a.target === 'placed') &&
          a.figure?.seated &&
          !c.m17?.suspended.includes(id) &&
          !reserved(c, id) &&
          !c.tasks.some((t) => occupiedBy(t, id)),
      )
      .slice(0, capacity(c.layout))
      .map(([id]) => id)
    if (!ids.length) return { error: '暂时没有空闲员工' }
    this.demonstration = { ids, remaining: 6 }
    this.speech.demo(c, ids)
    this.announce('前往会议室')
  }
  // Reserve arrival times at the single doorway. Stagger the shorter walks
  // only when two people would reach the threshold at the same time.
  private stagger(c: Company, entering: boolean) {
    const gate = entrance(c.layout)
    const times: number[] = []
    for (const a of this.actors.values()) {
      if (a.target !== (entering ? 'meeting' : 'back')) continue
      let length = 0,
        prev: Point = a.root.position
      for (const p of a.path) {
        length += Math.hypot(p.x - prev.x, p.z - prev.z)
        prev = p
        if (Math.hypot(p.x - gate.x, p.z - gate.z) > 0.001) continue
        const t = length / (entering ? 3.45 : 1.85)
        let arrival = t
        const spacing = entering ? 0.41 : 0.69
        while (times.some((other) => Math.abs(other - arrival) < spacing - 0.001))
          arrival += spacing
        times.push(arrival)
        a.wait = arrival - t
        break
      }
    }
  }
  step(c: Company, time: number, dt: number, still: boolean, build = false,
    visitor?: { at: Point; gaze: string; talking?: string }) {
    const room = !build && c.projects?.find(meeting)
    if (
      this.discussion &&
      (room || build || (!this.speech.active && (this.discussion.remaining -= dt) <= 0))
    )
      this.discussion = undefined
    const agenda = this.discussion && c.m16?.meetings.find((m) => m.id === this.discussion?.id)
    const participants = agenda?.members
      .map((m) => m.id)
      .filter(
        (id) =>
          this.actors.has(id) &&
          !c.m17?.suspended.includes(id) &&
          !reserved(c, id) &&
          !c.tasks.some((t) => occupiedBy(t, id)),
      )
      .slice(0, capacity(c.layout))
    const group = this.demonstration
    let ready = false
    if (group) {
      const interrupted =
        room ||
        agenda ||
        build ||
        group.ids.some(
          (id) => !this.actors.has(id) || reserved(c, id) || c.tasks.some((t) => occupiedBy(t, id)),
        )
      const settled = group.ids.every((id, i) => {
        const a = this.actors.get(id)
        return (
          a?.meetingSeat === i &&
          !a.path.length &&
          (!meetingChair(i, c.layout).seated || a.figure?.seated)
        )
      })
      ready = settled
      if (this.speech.active) group.remaining = 1.3
      if (interrupted || (settled && !this.speech.active && (group.remaining -= dt) <= 0))
        this.stop(c)
      else if (settled) this.announce('围桌讨论')
    }
    const attendees = room
      ? roles.map((k) => room.members[k].id)
      : (participants ?? this.demonstration?.ids ?? [])
    const trip =
      !room && !agenda && !group && !build
        ? [...this.actors.values()].find((a) => a.trip?.kind === 'brief')?.trip
        : undefined
    const report = trip && speech(trip, c, time)
    if (report && this.briefing !== trip) this.speech.briefing(c, report.speaker, report.line)
    this.briefing = report ? trip : undefined
    const turnSpeech = this.speech.step(
      dt,
      room
        ? 'project/' + room.id
        : agenda
          ? 'agenda/' + agenda.id
          : this.demonstration
            ? 'demo'
            : report
              ? 'brief'
              : undefined,
      report ? [report.speaker] : attendees,
      (id) => {
        if (report) return report.speaker === id
        const actor = this.actors.get(id)
        return (
          (!this.demonstration || ready) &&
          !!actor &&
          !actor.path.length &&
          actor.meetingSeat >= 0 &&
          (!meetingChair(actor.meetingSeat, c.layout).seated || !!actor.figure?.seated)
        )
      },
      (still && !this.demonstration) || build,
    )
    if (this.line && (visitor?.talking !== this.line.owner || time - this.line.start > this.line.speech.duration))
      this.line = undefined
    let arrived = false,
      departed = false
    for (const [id, a] of this.actors) {
      const desk = c.items.find((i) => i.id === a.seat)!
      const task = c.tasks.find((t) => occupiedBy(t, id))
      const seat = attendees.indexOf(id)
      const attending = seat >= 0
      const place = attending ? meetingChair(seat, c.layout) : undefined
      const showing = !!this.demonstration && attending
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
      // Undo the visual offset before route, sit/stand and turn calculations.
      if (a.baseYaw !== undefined) a.root.rotation.y = a.baseYaw
      if (!attending && a.placement && a.target === 'meeting') {
        const { x, z, lift, face } = a.placement
        p.set(x, lift, z)
        a.root.rotation.y = face
        a.target = 'placed'
        a.path = []
        a.meetingSeat = -1
        a.wait = 0
      }
      if (attending && a.meetingSeat !== seat) {
        arrived = true
        a.wait = 0
        a.meetingSeat = seat
        const exit = leaveSofa(a)
        a.path = [...exit, ...toMeeting(c, exit.at(-1) ?? p, seat)]
        a.target = 'meeting'
        a.trip = undefined
      } else if (
        !attending &&
        (a.target === 'meeting' || (a.trip && finished(a.trip, this.actors, c, time)))
      ) {
        if (a.target === 'meeting') departed = true
        back(c, a, desk)
      }
      if (demo && a.target === 'preview' && !a.path.length && (demo.wait -= dt) <= 0)
        back(c, a, desk)
      const oldX = p.x,
        oldZ = p.z,
        previous = a.root.rotation.y
      let face = previous
      if (a.wait > 0) a.wait = Math.max(0, a.wait - dt)
      else if (a.path.length && (!a.figure || a.figure.standing)) {
        walk(a.root, a.path, dt * (busy || attending ? 3.45 : 1.85))
        face = a.root.rotation.y
        if (!a.path.length && a.target === 'back') a.target = ''
      }
      if (!a.path.length) {
        face = a.trip
          ? (a.trip.sofa?.face ?? spots(a.trip.kind, c.layout)[a.trip.ids.indexOf(id)].face)
          : a.target === 'preview'
            ? face
            : attending
              ? place!.face
              : a.placement?.face ?? yaw(desk) + (a.figure ? 0 : 0.26)
      }
      const turn = Math.atan2(Math.sin(face - previous), Math.cos(face - previous))
      const instant = (still && !demo && !showing) || !a.figure
      a.root.rotation.y = instant
        ? face
        : previous + Math.sign(turn) * Math.min(Math.abs(turn), dt * 9.5)
      if (a.target === 'placed') p.y = a.placement!.lift
      else if (a.figure) p.y = platformHeight(p, c.layout)
      const sitting =
        (a.wait > 0 && !!a.figure?.seated) ||
        ((!a.target || a.target === 'placed' || !!a.trip?.sofa || place?.seated === true) &&
          !a.path.length &&
          (instant || Math.abs(turn) < 0.21))
      const waiting = a.trip?.kind === 'chat' && !a.trip.until
      const direction = a.trip && !a.path.length && !waiting ? a.trip.kind : undefined
      const rehearsal = !!demo && sitting && !!a.figure?.seated
      const speaker = turnSpeech && this.actors.get(turnSpeech.by)
      const listen =
        speaker && speaker !== a && attending
          ? Math.sin(
              Math.atan2(speaker.root.position.x - p.x, speaker.root.position.z - p.z) -
                a.root.rotation.y,
            )
          : 0
      const conversing = visitor?.talking === id
      const watching = visitor && !attending && !a.path.length && !a.trip && !demo &&
        (conversing || (!still && visitor.gaze === id))
      const turnTo = watching
        ? greeting(Math.atan2(visitor.at.x - p.x, visitor.at.z - p.z) - a.root.rotation.y,
          conversing, a.swivel)
        : { swivel: 0, neck: 0 }
      const follow = still || !visitor || attending || a.path.length ? 1 : 1 - Math.exp(-dt * 6)
      a.swivel = (a.swivel ?? 0) * (1 - follow) + turnTo.swivel * follow
      a.baseYaw = a.swivel ? a.root.rotation.y : undefined
      if (a.swivel) a.root.rotation.y += a.swivel
      a.figure?.pose(
        dt,
        time,
        Math.hypot(oldX - p.x, oldZ - p.z),
        sitting,
        (!conversing && !build && busy && !attending && (!a.placement || !!a.placement.desk)) || rehearsal,
        still && !demo && !showing,
        direction,
        attending && !a.path.length ? seat : undefined,
        attendees.length,
        showing && !roomSound.read().enabled
          ? undefined
          : (directionFor(c.id, id) ?? {
              mouth: this.line?.owner === id && !still ? this.line.speech.sample(time - this.line.start)
                : turnSpeech?.by === id ? turnSpeech.mouth : undefined,
              aligned: turnSpeech?.aligned,
              listen,
            }),
      )
      a.figure?.patrolLook(!!visitor, turnTo.neck, follow)
      a.simple?.pose(time + a.look * 1.47, !!a.path.length, sitting, busy && (!a.placement || !!a.placement.desk), direction)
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
      const text = showing
        ? '会议演示'
        : attending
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
    if (arrived) this.stagger(c, true)
    if (departed) this.stagger(c, false)
  }
}
