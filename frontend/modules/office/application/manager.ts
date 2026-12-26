import { appearanceFor, type Appearance } from '../../../../shared/domain/office/appearance'
import { fittings, layer, size } from '../../../../shared/domain/office/fittings'
import { amenity, angle, localToWorld, relative, spots } from '../../../../shared/domain/office/floor'
import type { Point } from '../../../../shared/domain/office/model'
import { offset, type Layout } from '../../../../shared/domain/office/layout'

// The manager represents the company assistant. It never occupies a recruitable desk.
export const managerAppearance: Appearance = {
  ...appearanceFor(1),
  hair: 'bob',
  glasses: 'square',
  mouth: 'smile',
  earrings: 'pearl',
  topColor: '#254c55',
  accent: '#db9f4c',
}

export function onManagerDesk(point: Point, layout?: Layout) {
  const desk = fittings('ceo', layout).find(q => q.kind === 'executive')
  if (!desk) return false
  const { x, z } = relative('ceo', point, layout)
  const { w, d } = size(desk)
  return Math.abs(x - desk.x) <= w / 2 && Math.abs(z - desk.z) <= d / 2
}

export function managerStation(layout?: Layout) {
  const furniture = fittings('ceo', layout)
  const desk = furniture.find(q => q.kind === 'executive')
  const target = desk ? offset(desk, 0, -1.05) : { x: 0, z: 0 }
  const distance = (q: Point) => Math.hypot(q.x - target.x, q.z - target.z)
  const chair = furniture.filter(q => q.kind === 'swivel').sort((a, b) => distance(a) - distance(b))[0]
  const yaw = angle(amenity('ceo', layout))
  if (chair) return { ...localToWorld('ceo', chair, layout), yaw: yaw + angle(chair), seated: true }

  // A custom room can have no chair. Leave the visitor's reporting spot free.
  const blocks = furniture.filter(q => layer(q.kind) === '地面').map(size)
  const [visitor] = spots('brief', layout)
  const available = []
  for (let z = -2; z <= 2; z += 0.5) {
    for (let x = -2.25; x <= 2.25; x += 0.5) {
      if (blocks.some(b => Math.abs(x - b.x) < b.w / 2 + 0.42 && Math.abs(z - b.z) < b.d / 2 + 0.42)) continue
      const point = localToWorld('ceo', { x, z }, layout)
      if (Math.hypot(point.x - visitor.x, point.z - visitor.z) >= 1.1)
        available.push({ ...point, distance: distance({ x, z }) })
    }
  }
  const place = available.sort((a, b) => a.distance - b.distance)[0]
  return place && { x: place.x, z: place.z, yaw: yaw + (desk ? angle(desk) : 0), seated: false }
}
