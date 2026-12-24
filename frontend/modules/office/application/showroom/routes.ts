import type { Visit } from '../../../../../shared/domain/office/rooms'
import type { Point } from '../../../../../shared/domain/office/model'

// Metres in the imported room. The Blender Y axis points along Three.js -Z.
// Chairs 1, 2, 4 and 6 surround the meeting table.
export const seats = [
  [4.511, 2.106, 160, 4],
  [3.461, 9.56, 7, 1],
  [1.578, 8.02, 94, 2],
  [6.982, 4.863, -18, 5],
  [5.217, 8.12, -83, 3],
  [8.727, 9.73, -4, 0],
  [3.38, 6.882, 179, 2],
].map(([x, y, yaw, chair]) => ({ x, z: -y, face: (yaw * Math.PI) / 180, chair }))

const point = (x: number, y: number, face = 0) => ({ x, z: -y, face })
export const stops: Record<Visit, ReturnType<typeof point>[]> = {
  coffee: [point(1.88, 1.964, -1.5)],
  chat: [point(1.89, 2.239, 1.28), point(2.997, 2.2, -1.23)],
  brief: [point(7.633, 7.727, 0.67)],
  wash: [point(1.87, 2.943, -1.57)],
  read: [point(8.233, 5.262, 2.5)],
  dog: [point(8.568, 3.383, 2.42)],
  cat: [point(2.462, 4.633, 1.88)],
  files: [point(6.204, 1.502, 1.12)],
}
export const shots = {
  all: [5.27, 5.03, 1.48, 16.48, 10.75, 38, 28],
  desks: [5.57, 3.58, 1.47, 7.02, 5.26, 34, 25],
  meeting: [3.4, 8.39, 1.63, 6.45, 4.84, 10, 23],
  tea: [2.01, 2.14, 1.38, 5.18, 4.19, 39, 22],
  wash: [2.01, 2.99, 1.36, 5.38, 4.27, 40, 23],
  ceo: [8.32, 9.3, 1.49, 6.21, 4.96, 20, 24],
  lounge: [8.935, 5.029, 1.29, 6.53, 4.61, 32, 28],
  pets: [8.91, 3.521, 1.016, 5.52, 3.94, 19, 23],
}

// Guide paths describe this fixed set only. All junctions are in clear aisles;
// the only connection into the glass room is the opening on its east wall.
const aisle = [
  point(3.113, 1.924),
  point(2.695, 3.487),
  point(3.507, 1.276),
  point(5.713, 0.94),
  point(5.93, 1.947),
  point(7.946, 1.983),
  point(8.405, 2.831),
  point(8.315, 4.695),
  point(7.425, 5.398),
  point(6.803, 6.029),
  point(6.821, 7.549),
  point(6.813, 8.5),
  point(5.78, 8.487),
  point(5.316, 9.813),
  point(2.171, 9.727),
  point(1.489, 8.949),
  point(5.103, 7.027),
  point(7.448, 9.69),
  point(7.218, 8.027),
  point(5.786, 7.651),
]
const links = [
  [0, 1],
  [0, 2],
  [2, 3],
  [3, 4],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [8, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [12, 13],
  [13, 14],
  [14, 15],
  [12, 19],
  [19, 16],
  [10, 18],
  [18, 17],
]
const entrances = [0, 13, 15, 8, 12, 17, 16]
const visits: Record<Visit, number> = {
  coffee: 0,
  chat: 0,
  brief: 10,
  wash: 1,
  read: 7,
  dog: 6,
  cat: 1,
  files: 4,
}
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const nodes: Point[] = [...aisle]
function dock(p: Point, id: number) {
  links.push([id, nodes.length])
  nodes.push(p)
}
seats.forEach((s, i) => dock(s, entrances[i]))
for (const k of Object.keys(stops) as Visit[]) for (const p of stops[k]) dock(p, visits[k])

// Interruptions may happen between nodes. Resume through the nearest endpoint
// of the current edge instead of taking a diagonal shortcut across furniture.
export function pathTo(from: Point, to: Point, edge?: Point): Point[] {
  const destination = nodes.indexOf(to)
  if (destination < 0 || distance(from, to) < 0.001) return []
  let first = nodes.findIndex((n) => distance(n, from) < 0.001)
  if (first < 0 && edge) {
    const next = nodes.indexOf(edge)
    const previous = links
      .filter((link) => link.includes(next))
      .map(([a, b]) => (a === next ? b : a))
      .find(
        (i) =>
          Math.abs(distance(nodes[i], edge) - distance(nodes[i], from) - distance(from, edge)) <
          0.001,
      )
    if (previous !== undefined)
      first = pathTo(nodes[next], to)[0] === nodes[previous] ? previous : next
  }
  if (first < 0)
    first = aisle.reduce(
      (best, p, i) => (distance(p, from) < distance(nodes[best], from) ? i : best),
      0,
    )
  const route = [first],
    parent = new Map([[first, -1]])
  for (const i of route) {
    if (i === destination) break
    for (const [a, b] of links) {
      if (a !== i && b !== i) continue
      const j = i === a ? b : a
      if (!parent.has(j)) {
        parent.set(j, i)
        route.push(j)
      }
    }
  }
  const result: Point[] = []
  for (let j = destination; j !== -1; j = parent.get(j)!)
    if (distance(from, nodes[j]) > 0.001) result.unshift(nodes[j])
  return result
}
export function platform(p: Point) {
  return p.z < -6.03 && p.x < 6.22 && -p.z > p.x + 1.61 ? Math.min(0.169, (6.22 - p.x) * 0.48) : 0
}
