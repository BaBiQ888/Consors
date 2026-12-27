import * as T from 'three'
import { amenities, amenity, bounds, localToWorld, wingObstacles } from '../../../../shared/domain/office/floor'
import { fittings, layer, size } from '../../../../shared/domain/office/fittings'
import { allWalls, footprint, offset, segments, type Rect } from '../../../../shared/domain/office/layout'
import type { Company, Item, Point } from '../../../../shared/domain/office/model'
import type { Floor } from '../../../../shared/domain/office/expansion'
import { roomFurniture, roomsAt } from './seats'
import { annexFrame } from './floorScene'
import { platformHeight } from './showroom/routes'

function itemBlocks(item: Item) {
  if (item.kind !== 'desk') return [footprint(item)]
  // Leave the aisle behind the chair open even on a rotated desk.
  const odd = (item.rotation ?? 0) % 2
  return [
    { ...offset(item, 0, 0.42), w: odd ? 1.25 : 2.8, d: odd ? 2.8 : 1.25 },
    { ...offset(item, 0, -0.62), w: 1.08, d: 1.08 },
  ]
}

export function patrolSpace(c: Company, upper?: Floor) {
  const solids: Rect[] = c.items.flatMap(itemBlocks)
  const b = bounds(c.layout)
  if (upper) {
    const frame = annexFrame(upper)
    Object.assign(b, { left: -10, right: 10, top: -6, bottom: frame.depth - 6 })
    for (const [index, room] of upper.rooms.entries()) {
      const { x, z } = roomsAt[index]
      solids.push({ x, z: z + 2.96, w: 7.3, d: 0.12 })
      if (x < 0) solids.push({ x: 0, z, w: 0.12, d: 4.2 })
      for (const q of roomFurniture(upper, index)) {
        if (q.kind === 'chair') solids.push({ x: q.x, z: q.z, w: 0.78, d: 0.74 })
        else solids.push(...itemBlocks({ ...q, kind: q.kind, id: '' }))
      }
      for (const side of [-1, 1]) {
        if (index < 2 || room.kind !== 'training' || side > 0)
          solids.push({ x: x + 4.15 * side, z: z - 1.9, w: 0.9, d: 0.9 })
      }
      if (room.kind === 'training') {
        solids.push({ x, z: z + 0.6, w: 3.41, d: 1 })
        solids.push(index < 2 ? { x, z: z - 2.64, w: 5.4, d: 0.2 } : { x: x - 4.35, z, w: 0.2, d: 5.4 })
      } else if (room.kind === 'library') {
        for (const dx of [-2.43, 0, 2.43]) solids.push({ x: x + dx, z: z - 2.18, w: 1.55, d: 0.7 })
        solids.push({ x, z: z + 1.87, w: 1.6, d: 1.25 }, { x: x - 2.71, z: z + 0.22, w: 0.92, d: 0.92 })
      } else solids.push({ x, z: z - 1.96, w: 6.6, d: 1.28 })
    }
  } else {
    solids.push(...allWalls(c.layout).flatMap(segments), ...wingObstacles(c.layout))
    for (const a of amenities(c.layout)) {
      if (a.facility === 'ceo' || a.facility === 'wash' || a.facility === 'meeting') continue
      solids.push(footprint(a))
    }
    const turned = (amenity('meeting', c.layout).rotation ?? 0) % 2
    function meeting(r: Rect) {
      const { w, d } = r
      solids.push({ ...localToWorld('meeting', r, c.layout), w: turned ? d : w, d: turned ? w : d })
    }
    // The east opening is the same doorway used by walking employees.
    meeting({ x: 0, z: 1.54, w: 5.4, d: 0.14 })
    meeting({ x: 0, z: -1.54, w: 5.4, d: 0.14 })
    meeting({ x: -2.65, z: 0, w: 0.14, d: 3.15 })
    meeting({ x: 2.59, z: -0.85, w: 0.14, d: 1.53 })
    for (const part of fittings('meeting', c.layout)) if (layer(part.kind) === '地面') meeting(size(part))
  }
  const radius = 0.21
  function clear(x: number, z: number) {
    const outside = x > b.right - radius
    if (x < b.left + radius || z < b.top + radius || z > b.bottom - radius ||
        (outside && (upper || x > b.right + 6 - radius || Math.abs(z) > 5.5 - radius))) return false
    return !solids.some(r => Math.abs(x - r.x) < r.w / 2 + radius && Math.abs(z - r.z) < r.d / 2 + radius)
  }
  function start(desk?: Item) {
    // Approach over the employee's left shoulder, clear of the seated head.
    if (desk) for (const [dx, dz] of [
      [-1.45, -1.5], [-1.45, -1.1], [-1.25, -1.89], [1.62, -1.28], [1.24, -1.88],
      [-1.18, -2.45], [1.18, -2.45], [-0.78, -1.46], [0.78, -1.46],
    ]) {
      const p = offset(desk, dx, dz)
      if (clear(p.x, p.z)) return p
    }
    for (let z = b.top + 0.6; z < b.bottom; z += 0.4)
      for (let x = b.left + 0.6; x < b.right; x += 0.4)
        if (clear(x, z)) return { x, z }
  }
  return { clear, start, b, solids }
}

export const travelKeys = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']
export class Patrol {
  readonly camera = new T.PerspectiveCamera(66, 1, 0.045, 110)
  private keys = new Set<string>()
  private yaw = 0
  private pitch = -0.19
  constructor(readonly space: ReturnType<typeof patrolSpace>, private readonly layout: Company['layout'],
    private readonly upper = false) {}
  pose() {
    const { x, z } = this.camera.position
    return { x, z, yaw: this.yaw, pitch: this.pitch }
  }
  resume(at: ReturnType<Patrol['pose']>) {
    if (!this.space.clear(at.x, at.z)) return false
    this.camera.position.set(at.x, 0, at.z)
    this.yaw = at.yaw
    this.pitch = at.pitch
    this.update()
    return true
  }
  reset(desk?: Item) {
    const point = this.space.start(desk)
    if (!point) return false
    const target = desk ? offset(desk, -0.2, 0.7) : { x: 0, z: 0 }
    this.camera.position.set(point.x, 0, point.z)
    this.yaw = Math.atan2(point.x - target.x, point.z - target.z)
    this.pitch = -0.27
    this.stop()
    this.update()
    return true
  }
  resize(w: number, h: number) {
    this.camera.aspect = w / h
    this.camera.fov = T.MathUtils.clamp(72 - 9 * (w / h - 1), 55, 80)
    this.camera.updateProjectionMatrix()
  }
  stop() { this.keys.clear() }
  press(key: string, down: boolean) {
    if (down) this.keys.add(key)
    else this.keys.delete(key)
  }
  look(dx: number, dy: number) {
    this.yaw -= dx
    this.pitch = T.MathUtils.clamp(this.pitch - dy, -1.15, 1.05)
    this.update()
  }
  private update() {
    const p = this.camera.position
    p.y = 2.15 + (this.upper ? 0 : platformHeight(p, this.layout))
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    this.camera.updateMatrixWorld()
  }
  step(dt: number) {
    if (!this.keys.size) return
    const held = (key: string) => Number(this.keys.has(key))
    const time = Math.min(0.1, Math.max(0, dt))
    this.yaw += (held('arrowleft') - held('arrowright')) * 1.87 * time
    const forward = Math.max(held('w'), held('arrowup')) - Math.max(held('s'), held('arrowdown'))
    const side = held('d') - held('a')
    const stride = 3.15 * time / Math.max(1, Math.hypot(forward, side))
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw)
    const steps = Math.max(1, Math.ceil(stride / 0.08))
    const dx = (side * cos - forward * sin) * stride / steps
    const dz = (-forward * cos - side * sin) * stride / steps
    const p = this.camera.position
    for (let i = 0; i < steps; i++) {
      if (this.space.clear(p.x + dx, p.z)) p.x += dx
      if (this.space.clear(p.x, p.z + dz)) p.z += dz
    }
    this.update()
  }
  target(desks: Iterable<[string, Point]>) {
    let nearest = Infinity, owner = ''
    const p = this.camera.position
    for (const [id, at] of desks) {
      const x = at.x - p.x, z = at.z - p.z
      const distance = Math.hypot(x, z)
      const facing = -(x * Math.sin(this.yaw) + z * Math.cos(this.yaw)) / distance
      const score = distance * (2 - facing)
      if (distance < 4.5 && facing > 0.72 && score < nearest) {
        nearest = score
        owner = id
      }
    }
    return owner
  }
}
