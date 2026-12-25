import { editable, fittings, layer, size, validInteriors, type Interiors } from './fittings'
import type { Layout, Rect } from './layout'
import type { Point } from './model'
import { barriers, rooms, visits, type Room, type Visit } from './rooms'

export const sides = { north: '北', east: '东', south: '南', west: '西' }
export type Side = keyof typeof sides
export const directions = Object.keys(sides) as Side[]
export const band = 6
export const limit = 2
// Preserve the first south strip of a legacy save. All other counts are
// additional six-metre strips, with the same world origin on every edit.
export function count(side: Side, plan?: Layout) {
  return (plan?.strips?.[side] ?? 0) + Number(side === 'south' && !!plan?.expanded)
}
export function resizeFloor(layout: Layout, side: Side, delta: 1 | -1): Layout {
  const n = count(side, layout) + delta
  if (n < 0 || n > limit) return layout
  const next = { ...layout }
  const strips = { ...layout.strips }
  if (side === 'south') next.expanded = n > 0
  const extra = n - Number(side === 'south' && next.expanded)
  if (extra) strips[side] = extra
  else delete strips[side]
  if (Object.keys(strips).length) next.strips = strips
  else delete next.strips
  return next
}
export function bounds(p?: Layout) {
  const left = -7 - count('west', p) * band,
    right = 7 + count('east', p) * band
  const top = -5.5 - count('north', p) * band,
    bottom = 5.5 + count('south', p) * band
  const width = right - left,
    depth = bottom - top
  return { left, right, top, bottom, width, depth, x: (right + left) / 2, z: (top + bottom) / 2 }
}
export function stripView(side: Side, p?: Layout) {
  const b = bounds(p),
    span = band * count(side, p)
  if (side === 'north' || side === 'south')
    return {
      x: b.x,
      z: (side === 'north' ? -1 : 1) * (5.5 + span / 2),
      width: b.width,
      depth: span,
    }
  return { x: (side === 'west' ? -1 : 1) * (7 + span / 2), z: b.z, width: span, depth: b.depth }
}

// Centres and footprints are in the original Blender floor's metre space.
// Each service keeps one identity. Only overrides belong in a company save.
export const fixtures = {
  meeting: { name: '会议室', x: -4.1, z: -3.75, w: 5.4, d: 3.15 },
  tea: { name: '茶水间', x: 1.65, z: -4.82, w: 6, d: 1.28 },
  books: { name: '靠墙书架', x: 5.82, z: -4.82, w: 2.28, d: 1.28 },
  lounge: { name: '阅读角', x: -6.12, z: 1.6, w: 1.68, d: 6.8 },
  archive: { name: '档案柜', x: 6.22, z: -2.05, w: 1.38, d: 3.55 },
  table: { name: '茶几', x: -4.48, z: 2.2, w: 1.46, d: 2.5 },
  lamp: { name: '绿植灯组', x: 6.39, z: 3.56, w: 1.22, d: 1.32 },
  cat: { name: '橘子的小窝', x: -4.23, z: 4.02, w: 1.02, d: 1.09 },
  dog: { name: '豆包的小窝', x: 4.42, z: 3.15, w: 1.24, d: 1.45 },
  ceo: { name: 'CEO 办公室', x: 10.05, z: -2.95, w: 5.83, d: 5.1 },
  wash: { name: '卫生间', x: 11, z: 2.55, w: 4, d: 5.9 },
}
export type Fixture = keyof typeof fixtures
export const fixtureKeys = Object.keys(fixtures) as Fixture[]
export type Placement = Point & { rotation?: number }
export type Amenity = Placement & { facility: Fixture; id: string }
export type FloorData = {
  interiors?: Interiors
  strips?: Partial<Record<Side, number>>
  placements?: Partial<Record<Fixture, Placement>>
}
export function validFloor(p: Layout) {
  if (p.interiors !== undefined && !validInteriors(p.interiors)) return false
  const record = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x)
  if (p.strips !== undefined) {
    if (!record(p.strips)) return false
    for (const [k, n] of Object.entries(p.strips)) {
      if (
        !Object.hasOwn(sides, k) ||
        !Number.isInteger(n) ||
        n < 1 ||
        n > limit ||
        (k === 'south' && (!p.expanded || n >= limit))
      )
        return false
    }
  }
  if (p.placements !== undefined) {
    if (!record(p.placements)) return false
    for (const [k, v] of Object.entries(p.placements)) {
      if (
        !Object.hasOwn(fixtures, k) ||
        !record(v) ||
        !Number.isFinite(v.x) ||
        !Number.isFinite(v.z) ||
        (v.rotation !== undefined && ![0, 1, 2, 3].includes(v.rotation))
      )
        return false
    }
  }
  return true
}
export function home(f: Fixture, p?: Layout): Amenity {
  const { x, z } = fixtures[f]
  // The bookcase follows the north wall until deliberately placed. This opens
  // a passage behind the pantry without disturbing the meeting or coffee spots.
  return {
    facility: f,
    id: '@' + f,
    x: x + (f === 'ceo' || f === 'wash' ? count('east', p) * band : 0),
    z: z - (f === 'books' ? count('north', p) * band : 0),
  }
}
export function amenity(f: Fixture, p?: Layout): Amenity {
  const a = home(f, p),
    v = p?.placements?.[f]
  return v ? { ...a, x: v.x, z: v.z, rotation: v.rotation ?? 0 } : a
}
export function amenities(p?: Layout) {
  return fixtureKeys.map((f) => amenity(f, p))
}
export function selectedAmenity(id: string, p?: Layout) {
  return id.startsWith('@') && Object.hasOwn(fixtures, id.slice(1))
    ? amenity(id.slice(1) as Fixture, p)
    : undefined
}
export function place(layout: Layout, a: Amenity) {
  const placements = { ...layout.placements }
  const f = a.facility,
    origin = home(f, layout)
  if (a.x === origin.x && a.z === origin.z && !a.rotation) delete placements[f]
  else placements[f] = { x: a.x, z: a.z, rotation: a.rotation ?? 0 }
  const next: Layout = { ...layout, placements }
  if (!Object.keys(placements).length) delete next.placements
  return next
}
export function footprintOf(a: Amenity): Rect {
  const { w, d } = fixtures[a.facility]
  return { x: a.x, z: a.z, ...((a.rotation ?? 0) % 2 ? { w: d, d: w } : { w, d }) }
}
export const angle = (p: Placement) => (-(p.rotation ?? 0) * Math.PI) / 2
function turn(x: number, z: number, n: number) {
  switch (n & 3) {
    case 1:
      return { x: -z, z: x }
    case 2:
      return { x: -x, z: -z }
    case 3:
      return { x: z, z: -x }
    default:
      return { x, z }
  }
}
export function relative(f: Fixture, q: Point, p?: Layout): Point {
  const a = amenity(f, p)
  return turn(q.x - a.x, q.z - a.z, -(a.rotation ?? 0))
}
export function project(f: Fixture, q: Point, p?: Layout): Point {
  const a = amenity(f, p),
    o = fixtures[f]
  const t = turn(q.x - o.x, q.z - o.z, a.rotation ?? 0)
  return { x: a.x + t.x, z: a.z + t.z }
}
export const destinations: Record<Visit, Fixture> = {
  coffee: 'tea',
  chat: 'tea',
  read: 'lounge',
  brief: 'ceo',
  wash: 'wash',
  cat: 'cat',
  dog: 'dog',
  files: 'archive',
}
export function localToWorld(f: Fixture, q: Point, p?: Layout) {
  const a = amenity(f, p)
  const v = turn(q.x, q.z, a.rotation ?? 0)
  return { x: v.x + a.x, z: v.z + a.z }
}
export function spots(kind: Visit, p?: Layout) {
  const f = destinations[kind]
  const yaw = angle(amenity(f, p))
  const at = (x: number, z: number, face: number) => ({
    ...localToWorld(f, { x, z }, p),
    face: face + yaw,
  })
  if (editable(f) && p?.interiors?.[f]) {
    const list = fittings(f, p)
    const counter = list.find((q) => q.kind === 'coffee')
    if (kind === 'wash') {
      const basin = list.find((q) => q.kind === 'vanity')
      if (!basin) return []
      const front = turn(0, 1.2, basin.rotation)
      return [at(basin.x + front.x, basin.z + front.z, Math.PI + angle(basin))]
    }
    if (kind === 'coffee') {
      if (!counter) return []
      const front = turn(0, 1.23, counter.rotation)
      return [at(counter.x + front.x, counter.z + front.z, Math.PI + angle(counter))]
    }
    if (kind === 'chat') {
      const x = Math.min(
        1.94,
        Math.max(-1.94, (counter ?? list.find((q) => q.kind === 'prep'))?.x ?? 0),
      )
      return [at(x - 0.8, 1.62, Math.PI / 2), at(x + 0.8, 1.62, -Math.PI / 2)]
    }
    if (kind === 'brief' || kind === 'files' || kind === 'read') {
      const target =
        kind === 'brief'
          ? list.find((q) => q.kind === 'executive')
          : kind === 'files'
            ? list.find((q) => q.kind === 'shelf')
            : (list.find((q) => q.kind === 'library' || q.kind === 'books') ??
              list.find((q) => q.kind === 'sofa'))
      if (target) {
        const front = turn(0, kind === 'brief' ? 1.37 : 1.48, target.rotation)
        return [at(target.x + front.x, target.z + front.z, Math.PI + angle(target))]
      }
    }
  }
  return visits[kind].spots.map((s) => ({
    ...project(f, s, p),
    face: s.face + yaw,
  }))
}
export const doorway = { x: -1.2, z: -3.2 }
export const entrance = (p?: Layout) => project('meeting', doorway, p)
export function roomView(room: Room, p?: Layout) {
  const r = rooms[room]
  if (room === 'all') {
    const b = bounds(p)
    return { x: b.x + 3, z: b.z, width: b.width + 6.4, depth: b.depth + 0.4 }
  }
  if (room === 'desks') return r
  const f = room === 'pets' ? 'dog' : room
  const odd = (amenity(f, p).rotation ?? 0) % 2
  return { ...project(f, r, p), width: odd ? r.depth : r.width, depth: odd ? r.width : r.depth }
}
export function wingObstacles(p?: Layout): Rect[] {
  const shift = count('east', p) * band
  const moved = (['ceo', 'wash'] as const).flatMap(
    (f) =>
      p?.interiors?.[f]
        ?.filter((q) => layer(q.kind) === '地面')
        .map((q) => {
          const { w, d } = size(q)
          return {
            ...localToWorld(f, q, p),
            ...((amenity(f, p).rotation ?? 0) % 2 ? { w: d, d: w } : { w, d }),
          }
        }) ?? [],
  )
  return moved.concat(
    Object.entries(barriers)
      .filter(
        ([k]) =>
          !(p?.interiors?.ceo && ['executive', 'cabinet', 'plant'].includes(k)) &&
          !(p?.interiors?.wash && ['vanity', 'cubicle', 'fern'].includes(k)),
      )
      .map(([k, r]) => {
        if (k === 'archiveWall' || k === 'screen') return { ...r, x: r.x + shift }
        const f = ['executive', 'cabinet', 'plant'].includes(k) ? 'ceo' : 'wash'
        const { w, d } = r
        return {
          ...project(f, r, p),
          ...((amenity(f, p).rotation ?? 0) % 2 ? { w: d, d: w } : { w, d }),
        }
      }),
  )
}
