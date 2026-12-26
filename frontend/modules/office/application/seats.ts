import { facilities, type Floor } from '../../../../shared/domain/office/expansion'
import { fittings, suites } from '../../../../shared/domain/office/fittings'
import { amenity, angle, fixtures, localToWorld } from '../../../../shared/domain/office/floor'
import { offset, seatPoint } from '../../../../shared/domain/office/layout'
import type { Company, Point, Staff } from '../../../../shared/domain/office/model'
import { managerStation } from './manager'

export const roomsAt = [
  { x: -5, z: -3 }, { x: 5, z: -3 },
  { x: -5, z: 3 }, { x: 5, z: 3 },
]

export type Seat = Point & {
  key: string
  title: string
  face: number
  lift: number
  room?: number
  desk?: string
  meeting?: boolean
}

// Both renderers and the drop targets consume the same physical furniture.
// A long table has two rows of chairs. A library has two cushions and a pouf.
export function roomFurniture(f: Floor, index: number) {
  const { x, z } = roomsAt[index]
  const kind = f.rooms[index].kind
  const result: (Point & { kind: 'chair' | 'desk' | 'sofa' | 'stool'; rotation: number })[] = []
  if (kind === 'training') {
    for (const row of [0, 1]) for (const dx of [-1.4, 0, 1.4])
      result.push({ kind: 'chair', x: x + dx, z: z + (row ? 1.76 : -0.58), rotation: row * 2 })
  } else if (kind === 'library') {
    result.push({ kind: 'sofa', x, z: z + 0.06, rotation: 0 },
      { kind: 'stool', x: x + 2.07, z: z + 1.29, rotation: 1 })
  } else if (kind === 'server') {
    for (const dx of [-3.12, 0, 3.12])
      result.push({ kind: 'desk', x: x + dx, z: z + 0.86, rotation: 0 })
  }
  return result
}

export function floorSeats(c: Company, floor?: Floor) {
  const seats: Seat[] = []
  for (const item of c.items) {
    const base = { face: angle(item), lift: 0, key: item.kind + '/' + item.id }
    if (item.kind === 'desk')
      seats.push({ ...base, ...seatPoint(item), desk: item.id, title: '工位 ' + item.id })
    if (item.kind === 'stool') seats.push({ ...base, x: item.x, z: item.z, lift: 0.1, title: '软墩 ' + item.id })
    if (item.kind === 'sofa') for (const side of [-1, 1])
      seats.push({ ...base, ...offset(item, side * 0.55, 0.22), key: base.key + '/' + side, title: '沙发 ' + item.id + (side < 0 ? ' 左座' : ' 右座') })
  }
  if (floor) {
    floor.rooms.forEach(({ kind }, room) => {
      let n = 0
      for (const part of roomFurniture(floor, room)) {
        const points = part.kind === 'sofa' ? [-0.55, 0.55].map(dx => offset(part, dx, 0.22))
          : [part.kind === 'desk' ? offset(part, 0, -0.61) : { x: part.x, z: part.z }]
        for (const point of points) {
          const label = part.kind === 'stool' ? '软墩' : part.kind === 'sofa' ? '沙发' : '座位'
          seats.push({ ...point, room, face: angle(part), lift: part.kind === 'stool' ? 0.1 : 0,
            key: room + '/' + kind + '/' + ++n,
            title: 'ABCD'[room] + ' · ' + facilities[kind].title + ' ' + label + n })
        }
      }
    })
    return seats
  }

  const manager = managerStation(c.layout)
  for (const suite of suites) {
    const room = amenity(suite, c.layout)
    let n = 0
    for (const part of fittings(suite, c.layout)) {
      if (!['sofa', 'chair', 'swivel'].includes(part.kind)) continue
      const sofa = part.kind === 'sofa'
      for (const dx of sofa ? [-0.73, 0.73] : [0]) {
        const p = localToWorld(suite, offset(part, dx, sofa ? 0.36 : 0), c.layout)
        if (manager && Math.hypot(manager.x - p.x, manager.z - p.z) < 0.5) continue
        seats.push({ ...p, key: [suite, part.kind, part.id, dx].join('/'),
          title: fixtures[suite].name + (sofa ? ' 沙发' : ' 座位') + ++n,
          lift: suite === 'meeting' ? 0.145 : suite === 'ceo' ? 0.047 : 0,
          face: angle(room) + angle(part), meeting: suite === 'meeting' })
      }
    }
  }
  return seats
}

export type Seating = { seats: Seat[]; occupants: Map<string, Seat> }

// A placement belongs to this browser, floor and visit. Never change the
// recruitable desk, room permissions, work or company export to move a figure.
export class SeatChoices {
  private choices = new Map<string, string>()
  private readonly key: string
  constructor(company: string) {
    this.key = 'consors:seats:v1:' + company
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) ?? '[]')
      if (Array.isArray(saved)) for (const pair of saved) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string')
          this.choices.set(pair[0], pair[1])
      }
    } catch { /* Local storage may be unavailable. */ }
  }
  private owner(level: number, person: Staff, room: number) {
    return level + '/' + JSON.stringify([person.id, person.seat, room])
  }
  choose(c: Company, level: number, id: string, seat: Seat) {
    const f = c.m21?.floors[level - 2]
    const person = c.staff.find(s => s.id === id)
    if (!person) return
    const room = f?.rooms.findIndex(r => r.visitors.includes(id)) ?? -1
    const key = this.owner(level, person, room)
    if (room === -1 && seat.desk === person.seat) this.choices.delete(key)
    else this.choices.set(key, seat.key)
    this.save()
  }
  private save() {
    try {
      if (this.choices.size) localStorage.setItem(this.key, JSON.stringify([...this.choices]))
      else localStorage.removeItem(this.key)
    } catch { /* Remember the selection for this view only. */ }
  }
  plan(c: Company, level: number, meeting = false): Seating {
    const f = c.m21?.floors[level - 2]
    const seats = floorSeats(c, f)
    const free = new Map(seats.filter(s => !meeting || !s.meeting).map(s => [s.key, s]))
    const occupants = new Map<string, Seat>()
    const valid = new Map<string, string>()
    const visitors = new Map<string, number>()
    f?.rooms.forEach((room, i) => room.visitors.forEach(id => visitors.set(id, i)))
    const take = (id: string, seat?: Seat) => {
      if (!seat || !free.delete(seat.key)) return false
      occupants.set(id, seat)
      return true
    }
    for (const person of c.staff) {
      const key = this.owner(level, person, visitors.get(person.id) ?? -1)
      const choice = this.choices.get(key)
      if (choice && take(person.id, free.get(choice))) valid.set(person.id, key)
    }
    // A new visit or layout edit may reclaim a previously empty seat.
    // Reset only the chain of displaced employees to their assigned places.
    const pending = c.staff.filter(e => !occupants.has(e.id))
    while (pending.length) {
      const e = pending.shift()!
      const room = visitors.get(e.id)
      const home = (s: Seat) => room === undefined ? s.desk === e.seat : s.room === room
      if (take(e.id, seats.find(s => home(s) && free.has(s.key)))) continue
      const prior = c.staff.find(p => valid.has(p.id) && home(occupants.get(p.id)!))
      if (!prior) continue
      valid.delete(prior.id)
      occupants.set(e.id, occupants.get(prior.id)!)
      occupants.delete(prior.id)
      pending.push(prior)
    }
    if (!meeting) {
      const size = this.choices.size
      const keep = new Set(valid.values())
      for (const key of this.choices.keys())
        if (key.startsWith(level + '/') && !keep.has(key)) this.choices.delete(key)
      if (size !== this.choices.size) this.save()
    }
    return { seats, occupants }
  }
}
