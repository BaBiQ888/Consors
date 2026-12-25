import { editable, fittings, size, layer, suites } from './fittings'
import { interiorError } from './seating'
import type { Company, Item, Point } from './model'
import { uid } from './journal'
import {
  amenities,
  amenity,
  localToWorld,
  angle,
  bounds,
  entrance,
  fixtures,
  footprintOf,
  home,
  place,
  validFloor,
  wingObstacles,
  destinations,
  spots,
  type Amenity,
  type FloorData,
} from './floor'
import { activities } from './rooms'
export { doorway } from './floor'

export const tones = {
  mint: '#89bba4',
  ocean: '#8eb8d4',
  honey: '#edbe75',
  rose: '#d99783',
  lilac: '#b2a3d0',
}
export const styles = { oak: '木格栅', sage: '绿植矮墙', books: '书架墙' }
export const doors = { open: '无围墙', n: '上侧门', e: '右侧门', s: '下侧门', w: '左侧门' }
export type Area = Point & {
  id: string
  w: number
  d: number
  name: string
  dept: string
  tone: keyof typeof tones
  door: keyof typeof doors
  style: keyof typeof styles
}
export type Wall = Point & {
  id: string
  axis: 'x' | 'z'
  length: number
  style: keyof typeof styles
  door: boolean
}
export type Layout = FloorData & { expanded: boolean; areas: Area[]; walls: Wall[] }
export type Snapshot = Pick<Company, 'items' | 'layout'>
export const emptyLayout: Layout = { expanded: false, areas: [], walls: [] }
export const snap = (n: number) => Math.round(n * 4) / 4
export const south = (plan?: Layout) => bounds(plan).bottom
export const width = 14,
  depth = 11
export type Rect = Point & { w: number; d: number }
export type Movable = Item | Amenity
// A Blender pivot need not be a grid multiple. Snap its displacement so a
// straight drag does not slide a long counter sideways into the next fixture.
export function translated(i: Movable, x: number, z: number): Movable {
  if ('facility' in i) return { ...i, x: i.x + snap(x), z: i.z + snap(z) }
  return { ...i, x: snap(i.x + x), z: snap(i.z + z) }
}

// Legacy exports describe a new office. Edits and routes always resolve its current positions.
export const petPads = [fixtures.cat, fixtures.dog]
export const fixed: Rect[] = [
  ...petPads,
  fixtures.meeting,
  fixtures.tea,
  fixtures.books,
  fixtures.lounge,
  fixtures.archive,
  fixtures.table,
  fixtures.lamp,
]
function obstacles(p?: Layout, pet = false) {
  return amenities(p)
    .filter(
      ({ facility: f }) => f !== 'ceo' && f !== 'wash' && (!pet || (f !== 'cat' && f !== 'dog')),
    )
    .map(footprintOf)
}
export function footprint(i: Movable): Rect {
  if ('facility' in i) return footprintOf(i)
  let [w, d] =
    i.kind === 'desk'
      ? [2.8, 2.2]
      : i.kind === 'sofa'
        ? [2.3, 1.1]
        : i.kind === 'shelf'
          ? [1.55, 0.65]
          : i.kind === 'plant'
            ? [1.04, 1.04]
            : [0.92, 0.92]
  if ((i.rotation ?? 0) % 2) [w, d] = [d, w]
  return { x: i.x, z: i.z, w, d }
}
export const yaw = angle
export function offset(i: Point & { rotation?: number }, x: number, z: number) {
  const c = Math.cos(yaw(i)),
    s = Math.sin(yaw(i))
  return { x: i.x + x * c + z * s, z: i.z + z * c - x * s }
}
export const seatPoint = (i: Item) => offset(i, 0, -0.61)
export const areaAt = (layout: Layout | undefined, p: Point) =>
  layout?.areas.find((a) => p.x >= a.x && p.x < a.x + a.w && p.z >= a.z && p.z < a.z + a.d)
export function areaWalls(a: Area): Wall[] {
  if (a.door === 'open') return []
  return (['n', 'e', 's', 'w'] as const).map((side) => {
    const horizontal = side === 'n' || side === 's'
    return {
      id: a.id + ':' + side,
      x: a.x + (side === 'e' ? a.w : 0),
      z: a.z + (side === 's' ? a.d : 0),
      axis: horizontal ? 'x' : 'z',
      length: horizontal ? a.w : a.d,
      style: a.style,
      door: a.door === side,
    }
  })
}
export function allWalls(plan?: Layout) {
  return plan ? [...plan.walls, ...plan.areas.flatMap(areaWalls)] : []
}
export function along(w: Wall, d: number): Point {
  return { x: w.x + (w.axis === 'x' ? d : 0), z: w.z + (w.axis === 'z' ? d : 0) }
}
// A door is an actual 1.5 m gap. Rendering, collision and routing all use these solids.
export function segments(w: Wall): Rect[] {
  const size = w.style === 'oak' ? 0.16 : 0.36
  const span = w.door ? (w.length - 1.5) / 2 : w.length
  return (w.door ? [span / 2, w.length - span / 2] : [span / 2]).map((d) => ({
    ...along(w, d),
    w: w.axis === 'x' ? span : size,
    d: w.axis === 'z' ? span : size,
  }))
}
function overlaps(a: Rect, b: Rect, pad = 0) {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 + pad - 1e-7 &&
    Math.abs(a.z - b.z) < (a.d + b.d) / 2 + pad - 1e-7
  )
}
function inside(a: Rect, plan?: Layout, margin = 0.22) {
  const b = bounds(plan)
  return (
    a.x - a.w / 2 >= b.left + margin &&
    a.x + a.w / 2 <= b.right - margin &&
    a.z - a.d / 2 >= b.top + margin &&
    a.z + a.d / 2 <= b.bottom - margin
  )
}
function blocks(p?: Layout) {
  return amenities(p).map(footprintOf)
}
export function allowed(items: Item[], i: Item, plan?: Layout) {
  const a = footprint(i)
  if (![0, 1, 2, 3].includes(i.rotation === undefined ? 0 : i.rotation) || !inside(a, plan))
    return false
  return (
    !blocks(plan).some((r) => overlaps(a, r, 0.13)) &&
    !items.some((b) => b.id !== i.id && overlaps(a, footprint(b), 0.13)) &&
    !allWalls(plan).some((w) => segments(w).some((r) => overlaps(a, r, 0.015)))
  )
}
export function freshItem(items: Item[], kind: Item['kind'], p: Point): Item {
  let n = 1
  while (items.some((i) => i.id === 'D' + n)) n++
  return { id: kind === 'desk' ? 'D' + n : uid(), kind, x: p.x, z: p.z }
}
export function newItem(items: Item[], kind: Item['kind'], layout?: Layout, dept?: string) {
  const base = freshItem(items, kind, { x: 0, z: 0 })
  const coords = [
    [-2, 2.55],
    [1.5, 2.55],
    [4.65, 1.05],
    [4.04, 4.14],
    [-2, -0.65],
    [1.5, -0.65],
  ]
  if (layout?.expanded) coords.unshift([-4.5, 8.5], [4.5, 8.5], [0, 8.5])
  const b = bounds(layout)
  for (let z = b.top + 0.75; z <= b.bottom - 0.75; z += 0.25)
    for (let x = b.left + 0.75; x <= b.right - 0.75; x += 0.25) coords.push([x, z])
  if (dept && layout?.areas.some((a) => a.dept === dept)) {
    const matching = ([x, z]: number[]) => Number(areaAt(layout, { x, z })?.dept === dept)
    coords.sort((a, b) => matching(b) - matching(a))
  }
  for (const [x, z] of coords) {
    const i = { ...base, x, z }
    if (allowed(items, i, layout) && !accessError([...items, i], layout)) return i
  }
  throw Error('空间不足或通道被挡，请先调整布局')
}
const quarter = (n: number) => Number.isFinite(n) && Number.isInteger(n * 4)
const uniqueId = (id: string, ids: Set<string>) =>
  typeof id === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(id) && !ids.has(id)
function badJoin(a: Wall, b: Wall) {
  if (a.axis === b.axis) {
    const k = a.axis === 'x' ? 'z' : 'x'
    return (
      Math.abs(a[k] - b[k]) < 0.24 &&
      Math.min(a[a.axis] + a.length, b[b.axis] + b.length) > Math.max(a[a.axis], b[b.axis])
    )
  }
  const u = b[a.axis] - a[a.axis],
    v = a[b.axis] - b[b.axis]
  return (
    u >= 0 &&
    u <= a.length &&
    v >= 0 &&
    v <= b.length &&
    ((u > 0 && u < a.length && v > 0 && v < b.length) ||
      (a.door && Math.abs(u - a.length / 2) < 0.75) ||
      (b.door && Math.abs(v - b.length / 2) < 0.75))
  )
}
export function layoutError(
  { items, layout: p }: Snapshot,
  depts: string[],
  editing = false,
): string {
  if (p === undefined) return editing ? accessError(items) : ''
  const bad = '房间或隔断数据不正确'
  if (
    !p ||
    typeof p.expanded !== 'boolean' ||
    !validFloor(p) ||
    !Array.isArray(p.areas) ||
    !Array.isArray(p.walls) ||
    p.areas.length > 32 ||
    p.walls.length > 80
  )
    return bad
  for (const f of suites)
    if (p.interiors?.[f]) {
      const issue = interiorError(f, p)
      if (issue) return issue
    }
  const services = amenities(p)
  const solids = services.map(footprintOf)
  for (const [i, a] of services.entries()) {
    const r = solids[i],
      origin = home(a.facility, p)
    if ((a.x !== origin.x || a.z !== origin.z || a.rotation) && !inside(r, p, -0.0001))
      return fixtures[a.facility].name + '超出边界，请先移动设施或扩建'
    const other = solids.findIndex((b, j) => j < i && overlaps(r, b))
    if (other >= 0)
      return fixtures[a.facility].name + '与' + fixtures[services[other].facility].name + '重叠'
  }
  const ids = new Set(items.map((i) => i?.id))
  const zones: Rect[] = []
  const names = new Set<string>()
  for (const a of p.areas) {
    if (
      !a ||
      !uniqueId(a.id, ids) ||
      ![a.x, a.z, a.w, a.d].every(quarter) ||
      typeof a.name !== 'string' ||
      !a.name.trim() ||
      a.name.length > 20 ||
      typeof a.dept !== 'string' ||
      (a.dept && !depts.includes(a.dept)) ||
      typeof a.tone !== 'string' ||
      !Object.hasOwn(tones, a.tone) ||
      typeof a.door !== 'string' ||
      !Object.hasOwn(doors, a.door) ||
      typeof a.style !== 'string' ||
      !Object.hasOwn(styles, a.style)
    )
      return bad
    if (names.has(a.name.trim())) return '已有同名房间'
    ids.add(a.id)
    names.add(a.name.trim())
    const r = { ...a, x: a.x + a.w / 2, z: a.z + a.d / 2 }
    if (Math.min(a.w, a.d) < 1.5) return '房间的每条边至少 1.5 米'
    if (!inside(r, p, 0.15) || solids.some((f) => overlaps(f, r)))
      return '房间超出可建区域或覆盖了公共设施'
    if (zones.some((z) => overlaps(z, r))) return '房间范围重叠了'
    zones.push(r)
  }
  for (const w of p.walls) {
    if (!w || !uniqueId(w.id, ids)) return bad
    ids.add(w.id)
  }
  const walls = allWalls(p)
  for (const [n, w] of walls.entries()) {
    if (
      ![w.x, w.z, w.length].every(quarter) ||
      !['x', 'z'].includes(w.axis) ||
      typeof w.style !== 'string' ||
      !Object.hasOwn(styles, w.style) ||
      typeof w.door !== 'boolean'
    )
      return bad
    if (w.length < (w.door ? 2.5 : 1))
      return w.door ? '带门的墙至少需要 2.5 米' : '隔断至少需要 1 米'
    if (walls.slice(0, n).some((other) => badJoin(other, w))) return '隔断重叠、交叉或挡住了门口'
    for (const r of segments(w)) {
      if (!inside(r, p, 0.05) || solids.some((f) => overlaps(f, r, 0.015)))
        return '隔断超出边界或碰到了公共设施'
      if (items.some((i) => overlaps(footprint(i), r, 0.015))) return '隔断碰到了家具，请先移开家具'
    }
  }
  if (items.some((i) => !inside(footprint(i), p))) return '请先移走扩建区的家具'
  // Older unpartitioned saves allowed furniture in the doorway. Keep them
  // readable, but check the same routes as expanded floors on every new edit.
  return editing || p.expanded || p.strips || p.placements || p.interiors || walls.length
    ? accessError(items, p)
    : ''
}
export function sampleLayout(c: Company): Snapshot {
  const layout = structuredClone(c.layout ?? emptyLayout)
  layout.expanded = true
  const items = [...c.items]
  for (const [i, x] of [-6.5, 0.5].entries()) {
    const dept = c.depts[i + 1] ?? c.depts[i] ?? ''
    const area: Area = {
      id: uid(),
      x,
      z: 6,
      w: 6,
      d: 5,
      name: i ? '灵感室' : '创作室',
      dept,
      tone: i ? 'honey' : 'mint',
      style: i ? 'oak' : 'sage',
      door: 'n',
    }
    layout.areas.push(area)
    for (const [kind, dx, dz] of [
      ['desk', i ? 4 : 2, 2.5],
      ['sofa', i ? 1 : 5, 2.25],
      ['plant', i ? 1 : 5, 4.25],
      ['shelf', i ? 4 : 2, 4.25],
    ] as const) {
      const item = freshItem(items, kind, { x: x + dx, z: 6 + dz })
      if (kind === 'sofa') item.rotation = i ? 3 : 1
      if (kind === 'shelf') item.rotation = 2
      items.push(item)
    }
  }
  return { layout, items }
}

// When snapping a seat onto an aisle, never snap across a partition.
function crosses(a: Point, b: Point, r: Rect) {
  let start = 0,
    end = 1
  for (const k of ['x', 'z'] as const) {
    const delta = b[k] - a[k],
      d = (k === 'x' ? r.w : r.d) / 2,
      v = r[k] - a[k]
    if (!delta) {
      if (Math.abs(v) > d) return false
      continue
    }
    const l = (v - d) / delta,
      h = (v + d) / delta
    start = Math.max(start, Math.min(l, h))
    end = Math.min(end, Math.max(l, h))
    if (start > end) return false
  }
  return true
}
function aisles(items: Item[], plan?: Layout, pet = false) {
  const walls = allWalls(plan).flatMap(segments)
  const obs = [...obstacles(plan, pet), ...wingObstacles(plan), ...items.map(footprint), ...walls]
  const cells = new Map<number, Point>()
  const b = bounds(plan)
  // Stable 40 cm lattice. Even at full extension the floor is less than 128 cells wide.
  const cols = Math.round((b.width - 1.2) / 0.4),
    rows = Math.round((b.depth - 1.4) / 0.4)
  for (let i = 0; i <= cols + (pet ? 0 : 15); i++) {
    for (let j = 0; j <= rows; j++) {
      const x = i * 0.4 + b.left + 0.6,
        z = j * 0.4 + b.top + 0.7
      if (i > cols && Math.abs(z) > 4.801) continue
      if (
        !obs.some((r) => Math.abs(x - r.x) < r.w / 2 + 0.16 && Math.abs(z - r.z) < r.d / 2 + 0.16)
      )
        cells.set(j * 128 + i, { x, z })
    }
  }
  function closest(p: Point, limit = Infinity) {
    let best = limit * limit,
      id = -1
    for (const [k, q] of cells) {
      const d = (p.x - q.x) ** 2 + (p.z - q.z) ** 2
      if (d < best && !walls.some((r) => crosses(p, q, r))) {
        best = d
        id = k
      }
    }
    return id
  }
  function flood(start: number, end?: number) {
    const q = [start],
      prev = new Map<number, number>()
    if (start < 0) return prev
    prev.set(start, -1)
    for (let h = 0; h < q.length; h++) {
      const k = q[h]
      if (k === end) break
      for (const j of [k + 1, k - 1, k + 128, k - 128])
        if (cells.has(j) && !prev.has(j)) {
          q.push(j)
          prev.set(j, k)
        }
    }
    return prev
  }
  return { cells, closest, flood }
}
export function route(items: Item[], a: Point, b: Point, pet = false, layout?: Layout): Point[] {
  const grid = aisles(items, layout, pet),
    end = grid.closest(b),
    prev = grid.flood(grid.closest(a), end)
  if (!prev.has(end) || end < 0) return []
  const path = []
  for (let k = end; k !== -1; k = prev.get(k)!) path.unshift(grid.cells.get(k)!)
  return path
}
// Approach the end cushion from the open aisle, clear of the coffee table
// and the other fittings. A blocked couch does not make the bookcase unusable.
export function sofaVisit(items: Item[], plan?: Layout) {
  const sofa = fittings('lounge', plan).find((q) => q.kind === 'sofa')
  if (!sofa) return
  const others = fittings('lounge', plan)
    .filter((q) => q !== sofa && layer(q.kind) === '地面')
    .map(size)
  const barriers = [
    ...items.map(footprint),
    ...allWalls(plan).flatMap(segments),
    ...wingObstacles(plan),
    ...amenities(plan)
      .filter((q) => q.facility !== 'lounge')
      .map(footprintOf),
  ]
  const clear = (a: Point, b: Point, rs: Rect[]) =>
    !rs.some((r) => crosses(a, b, { ...r, w: r.w + 0.28, d: r.d + 0.28 }))
  const local = (x: number, z: number) => offset(sofa, x, z)
  const world = (q: Point) => localToWorld('lounge', q, plan)
  for (const side of [1, -1]) {
    const seat = local(0.73 * side, 0.36),
      corner = local(1.7 * side, 0.68),
      start = local(2 * side, 1.67)
    if (!clear(seat, corner, others) || !clear(corner, start, others)) continue
    const a = world(start),
      b = world(corner),
      end = world(seat)
    if (
      !inside({ ...a, w: 0.4, d: 0.4 }, plan) ||
      !clear(a, b, barriers) ||
      !clear(b, end, barriers)
    )
      continue
    return { start: a, steps: [b, end], face: angle(sofa) + angle(amenity('lounge', plan)) }
  }
}
export function accessError(items: Item[], plan?: Layout) {
  const grid = aisles(items, plan),
    prev = grid.flood(grid.closest(entrance(plan), plan?.placements?.meeting ? 0.43 : 0.32))
  if (!prev.size) return '请留出会议室门口'
  for (const i of items) {
    if (i.kind === 'desk' && !prev.has(grid.closest(seatPoint(i), 1.72)))
      return i.id + ' 无法前往会议室，请留出通道'
  }
  for (const wall of allWalls(plan)) {
    if (wall.door && !prev.has(grid.closest(along(wall, wall.length / 2), 0.32)))
      return '门口无法通行，请挪开家具或换个开门方向'
  }
  for (const kind of activities) {
    const f = destinations[kind]
    const changed = editable(f) && plan?.interiors?.[f]
    if (!plan?.placements?.[f] && !changed) continue
    for (const spot of spots(kind, plan)) {
      if (
        (changed &&
          [
            ...obstacles(plan),
            ...wingObstacles(plan),
            ...items.map(footprint),
            ...allWalls(plan).flatMap(segments),
          ].some((r) => overlaps({ ...spot, w: 0.3, d: 0.3 }, r))) ||
        !prev.has(grid.closest(spot, 0.32))
      )
        return fixtures[destinations[kind]].name + '的活动位置无法到达，请留出通道'
    }
  }
  if (!prev.has(grid.closest({ x: bounds(plan).right + 0.6, z: 1.2 }, 0.35)))
    return '请保留通往 CEO 办公室的过道'
  return ''
}

export function designError(next: Snapshot, c: Company) {
  if (next.items.length > 200) return '家具数量超过上限'
  if (c.staff.some((e) => !next.items.some((i) => i.kind === 'desk' && i.id === e.seat)))
    return '请先为员工更换工位'
  if (next.items.some((i) => !allowed(next.items, i, next.layout)))
    return '位置重叠或超出可建区域，请调整家具或隔断'
  return layoutError(next, c.depts, true)
}
export type Part = Area | Wall | Movable
export function updatePart(c: Company, part: Part, remove = false): Snapshot {
  const layout = c.layout ?? emptyLayout
  if ('facility' in part)
    return { items: c.items, layout: place(layout, remove ? home(part.facility, layout) : part) }
  function revise<T extends Part>(list: T[], value: T) {
    if (remove) return list.filter((i) => i.id !== value.id)
    return list.some((i) => i.id === value.id)
      ? list.map((i) => (i.id === value.id ? value : i))
      : [...list, value]
  }
  if ('kind' in part) return { items: revise(c.items, part), layout: c.layout }
  if ('axis' in part)
    return { items: c.items, layout: { ...layout, walls: revise(layout.walls, part) } }
  return { items: c.items, layout: { ...layout, areas: revise(layout.areas, part) } }
}
export function drawPart(part: Area | Wall, start: Point, end: Point): Area | Wall {
  const x = Math.min(start.x, end.x),
    z = Math.min(start.z, end.z),
    w = Math.abs(start.x - end.x),
    d = Math.abs(start.z - end.z)
  if ('axis' in part)
    return w >= d
      ? { ...part, x, z: start.z, axis: 'x', length: w }
      : { ...part, x: start.x, z, axis: 'z', length: d }
  return { ...part, x, z, w, d }
}
