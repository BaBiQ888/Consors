import type { Company, Item, Point } from '../../../../../shared/domain/office/model'
import { route, seatPoint, type Layout } from '../../../../../shared/domain/office/layout'
import {
  amenity,
  angle,
  entrance,
  fixtures,
  localToWorld,
  relative,
} from '../../../../../shared/domain/office/floor'
import { seating } from '../../../../../shared/domain/office/seating'
import { fittings } from '../../../../../shared/domain/office/fittings'

// Only the local furniture changes the indoor graph. Never rebuild it on
// animation frames, camera changes or a rigid move of the entire room.
let graph = seating()
let previous = fittings('meeting')
function plan(layout?: Layout) {
  const key = fittings('meeting', layout)
  if (key !== previous) {
    graph = seating(layout)
    previous = key
  }
  return graph
}
export const capacity = (layout?: Layout) => Math.min(6, plan(layout).seats.length)
export function meetingChair(index: number, layout?: Layout) {
  const seat = plan(layout).seats[index]
  return {
    ...localToWorld('meeting', seat, layout),
    face: angle(seat) + angle(amenity('meeting', layout)),
    seated: seat.seated,
  }
}
export const meetingSeats = graph.seats.filter((q) => q.seated).map((_, i) => meetingChair(i))
export function platformHeight(from: Point, layout?: Layout) {
  const { x, z } = relative('meeting', from, layout),
    r = fixtures.meeting
  return Math.max(
    0,
    Math.min(0.145, (r.w / 2 - Math.abs(x)) * 0.54, (r.d / 2 - Math.abs(z)) * 0.54),
  )
}
function aisle(from: Point, layout?: Layout) {
  const p = relative('meeting', from, layout)
  if (Math.abs(p.x) > fixtures.meeting.w / 2 || Math.abs(p.z) > fixtures.meeting.d / 2) return []
  const nav = plan(layout)
  const near = nav.seats.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.43)
  const path = nav.pathTo(p, near?.id)
  return path.reverse().map((q) => localToWorld('meeting', q, layout))
}
export function toMeeting(c: Company, from: Point, index: number) {
  const p = c.layout
  const path = aisle(from, p)
  if (!path.length) path.push(...route(c.items, from, entrance(p), false, p), entrance(p))
  return [...path, ...plan(p).seats[index].path.map((q) => localToWorld('meeting', q, p))]
}
export function toDesk(c: Company, from: Point, desk: Item) {
  const end = seatPoint(desk),
    exit = aisle(from, c.layout)
  if (exit.length) exit.push(entrance(c.layout))
  const path = route(c.items, exit.at(-1) ?? from, end, false, c.layout)
  return [...exit, ...path, end]
}
