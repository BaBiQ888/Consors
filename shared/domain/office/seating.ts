import type { Point } from './model'
import type { Layout, Rect } from './layout'
import { catalogue, fittings, layer, size, type Fitting, type Suite } from './fittings'
import { fixtures } from './floor'

// The glass bay has a chamfered SE corner and an open panel on its east side.
export const threshold = { x: 2.5, z: -0.1 }
function clipped(x: number, z: number) {
  return x + 1.46 * z > 3.38
}
function touches(a: Rect, b: Rect) {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1e-6 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 1e-6
  )
}
export function conflict(f: Suite, list: Fitting[], q: Fitting) {
  const r = size(q),
    room = fixtures[f],
    name = catalogue[q.kind][0]
  const x = Math.abs(q.x) + r.w / 2,
    z = Math.abs(q.z) + r.d / 2
  if (
    x > room.w / 2 + 0.0001 ||
    z > room.d / 2 + 0.0001 ||
    (f === 'meeting' && clipped(q.x + r.w / 2, q.z + r.d / 2))
  )
    return name + '超出' + room.name + '边界'
  if (
    f === 'wash' &&
    (touches(r, { x: 0, z: -2.8, w: 4, d: 0.2 }) ||
      touches(r, { x: -1.96, z: 1.61, w: 0.18, d: 2.68 }))
  )
    return name + '碰到卫生间固定围墙'
  if (f === 'meeting' && touches(r, { ...threshold, w: 0.98, d: 0.84 })) return '请留出会议室门口'
  const other = list.find(
    (y) => y.id !== q.id && layer(y.kind) === layer(q.kind) && touches(r, size(y)),
  )
  if (other) return name + '与' + catalogue[other.kind][0] + '重叠'
  return ''
}
type Stop = Point & { rotation: number; seated: boolean; id: string; path: Point[] }
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
// A single flood from the actual door serves all seats and interrupted returns.
// The 10 cm lattice keeps the short lanes behind the original chairs passable.
export function seating(layout?: Layout) {
  const list = fittings('meeting', layout)
  const solids = list
    .filter((q) => layer(q.kind) === '地面')
    .map((q) => ({ ...size(q), id: q.id, chair: q.kind === 'chair' }))
  function blocked(x: number, z: number, ignore = '') {
    return solids.some(
      (r) =>
        r.id !== ignore &&
        (r.chair
          ? (x - r.x) ** 2 + (z - r.z) ** 2 < 0.42 ** 2
          : Math.abs(x - r.x) < r.w / 2 + 0.18 && Math.abs(z - r.z) < r.d / 2 + 0.18),
    )
  }
  const cells: Point[] = [],
    links: number[] = [],
    queue: number[] = []
  const key = (x: number, z: number) => (z + 15) * 64 + (x + 26)
  for (let z = -15; z <= 15; z++)
    for (let x = -25; x <= 25; x++) {
      if (!clipped(x / 10, z / 10) && !blocked(x / 10, z / 10))
        cells[key(x, z)] = { x: x / 10, z: z / 10 }
    }
  const start = key(25, -1)
  if (cells[start]) {
    queue.push(start)
    links[start] = -1
  }
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i]
    for (const j of [k - 1, k - 64, k + 64, k + 1])
      if (cells[j] && links[j] === undefined) {
        queue.push(j)
        links[j] = k
      }
  }
  function pathTo(p: Point, id = '') {
    let best = 0.66,
      from = -1
    for (const k of queue) {
      const v = cells[k],
        d = distance(v, p)
      if (d >= best) continue
      let clear = true
      for (let i = 1; i <= 8; i++) {
        if (blocked(v.x + ((p.x - v.x) * i) / 8, v.z + ((p.z - v.z) * i) / 8, id)) {
          clear = false
          break
        }
      }
      if (clear) {
        best = d
        from = k
      }
    }
    if (from < 0) return []
    const path: Point[] = []
    for (let k = from; k !== -1; k = links[k]) path.unshift(cells[k])
    if (best > 1e-5) path.push({ x: p.x, z: p.z })
    return path
  }
  const seats: Stop[] = []
  for (const q of list.filter((q) => q.kind === 'chair')) {
    const path = pathTo(q, q.id)
    if (path.length) seats.push({ ...q, seated: true, path })
  }
  const count = seats.length
  // A meeting still has four project roles when a chair is removed. Find
  // separate, reachable standing places without inventing a chair or a task.
  const table = list.find((q) => q.kind === 'conference' || q.kind === 'square') ?? { x: 0, z: 0 }
  const waiting = queue
    .map((k) => cells[k])
    .filter(
      (p) =>
        p.x < 1.85 &&
        Math.abs(p.z) <= 1.21 &&
        p.x >= -2.35 &&
        !solids.some(
          (r) => Math.abs(p.x - r.x) < r.w / 2 + 0.33 && Math.abs(p.z - r.z) < r.d / 2 + 0.33,
        ),
    )
  waiting.sort((a, b) => Math.abs(distance(a, table) - 1.5) - Math.abs(distance(b, table) - 1.5))
  for (const p of waiting) {
    if (seats.length >= 6) break
    if (seats.some((q) => distance(q, p) < 1.04)) continue
    seats.push({
      ...p,
      id: '',
      seated: false,
      rotation: (-2 * Math.atan2(table.x - p.x, table.z - p.z)) / Math.PI,
      path: pathTo(p),
    })
  }
  return { seats, count, pathTo }
}
export function interiorError(f: Suite, layout: Layout) {
  const list = fittings(f, layout)
  for (const q of list) {
    const e = conflict(f, list, q)
    if (e) return e
  }
  if (f === 'meeting') {
    const { count, seats } = seating(layout)
    if (count < list.filter((q) => q.kind === 'chair').length)
      return '有会议椅无法从门口到达，请调整桌椅或留出过道'
    if (seats.length < 4) return '请为四位参会人留出可到达的座位或站位'
  }
  return ''
}
