import type { Company, Item, Point } from '../../../../../shared/domain/office/model'
import { route, seatPoint, type Layout } from '../../../../../shared/domain/office/layout'
import {
  amenity,
  angle,
  entrance,
  fixtures,
  project,
  relative,
} from '../../../../../shared/domain/office/floor'

export const meetingSeats = [
  { x: -5.13, z: -4.81, face: 0 },
  { x: -3.13, z: -4.81, face: 0 },
  { x: -5.13, z: -2.77, face: Math.PI },
  { x: -3.13, z: -2.77, face: Math.PI },
]
export function meetingChair(index: number, layout?: Layout) {
  const seat = meetingSeats[index]
  return {
    ...project('meeting', seat, layout),
    face: seat.face + angle(amenity('meeting', layout)),
  }
}

// Resolve the doorway and the two rows of seats in the same local frame,
// including when a meeting is cancelled halfway along the table.
const inside = { x: -1.83, z: -3.77 }
export function platformHeight(from: Point, layout?: Layout) {
  const { x, z } = relative('meeting', from, layout)
  const r = fixtures.meeting
  return Math.max(
    0,
    Math.min(0.145, (r.w / 2 - Math.abs(x)) * 0.54, (r.d / 2 - Math.abs(z)) * 0.54),
  )
}
function aisle(from: Point, layout?: Layout) {
  const q = relative('meeting', from, layout)
  if (Math.abs(q.x) > fixtures.meeting.w / 2 || Math.abs(q.z) > fixtures.meeting.d / 2) return []
  return [
    project('meeting', { x: inside.x, z: q.z + fixtures.meeting.z }, layout),
    project('meeting', inside, layout),
  ]
}
export function toMeeting(c: Company, from: Point, index: number) {
  const p = c.layout
  const path = aisle(from, p)
  if (!path.length)
    path.push(
      ...route(c.items, from, entrance(p), false, p),
      entrance(p),
      project('meeting', inside, p),
    )
  return [
    ...path,
    project('meeting', { x: inside.x, z: meetingSeats[index].z }, p),
    meetingChair(index, p),
  ]
}
export function toDesk(c: Company, from: Point, desk: Item) {
  const end = seatPoint(desk),
    exit = aisle(from, c.layout)
  if (exit.length) exit.push(entrance(c.layout))
  const path = route(c.items, exit.at(-1) ?? from, end, false, c.layout)
  return [...exit, ...path, end]
}
