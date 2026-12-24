import type { Company, Item, Point } from '../../../../../shared/domain/office/model'
import { route, seatPoint, doorway } from '../../../../../shared/domain/office/layout'

export const meetingSeats = [
  { x: -5.13, z: -4.81, face: 0 },
  { x: -3.13, z: -4.81, face: 0 },
  { x: -5.13, z: -2.77, face: Math.PI },
  { x: -3.13, z: -2.77, face: Math.PI },
]

// The circulation grid stops at the private meeting room. Use the east
// entrance and the row of chairs inside it, never a shortcut across the table.
const inside = { x: -1.83, z: -3.77 }
const inRoom = (p: Point) => p.x < -1.53 && p.z < -2.28
export function toMeeting(c: Company, from: Point, index: number) {
  const end = meetingSeats[index]
  const path = inRoom(from)
    ? [{ x: inside.x, z: from.z }]
    : route(c.items, from, doorway, false, c.layout)
  return [...path, inside, { x: inside.x, z: end.z }, end]
}
export function toDesk(c: Company, from: Point, desk: Item) {
  const end = seatPoint(desk)
  const exit = inRoom(from) ? [{ x: inside.x, z: from.z }, inside, doorway] : []
  const path = route(c.items, exit.at(-1) ?? from, end, false, c.layout)
  return [...exit, ...path, end]
}
