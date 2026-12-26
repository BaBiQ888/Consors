import * as T from 'three'
import type { ProjectRoom } from '../../../../shared/domain/office/projectRooms'

export const bayWidth = 9.8
export const bayDepth = 6.4
const aisle = 1.64
export const bubblePivot = 3.98
const yaw = 0.42
const tilt = 0.672
const cos = Math.cos(yaw), sin = Math.sin(yaw)
const rise = Math.sin(tilt), up = Math.cos(tilt)
export type Bay = { x: number; z: number; row: number; column: number }
export type Lens = { dx: number; dy: number; zoom: number }
export const overview = { dx: 0, dy: 0, zoom: 1 }
export type Size = { width: number; height: number }

// All rows share the same slab. Leave a walkway between rows and use a spare
// bay for a waiting area until it is converted into the next meeting room.
export function meetingPlan(count: number) {
  const columns = count ? Math.max(2, Math.ceil(Math.sqrt(count))) : 1
  const rows = Math.max(1, Math.ceil(count / columns))
  const width = columns * bayWidth
  const depth = rows * (bayDepth + aisle)
  const bays = Array.from({ length: rows * columns }, (_, i) => {
    const column = i % columns, row = Math.floor(i / columns)
    return { column, row, x: (column + 0.5) * bayWidth - width / 2,
      z: row * (bayDepth + aisle) + bayDepth / 2 - depth / 2 }
  })
  return { width, depth, columns, rows, bays }
}
export type MeetingPlan = ReturnType<typeof meetingPlan>

export function roomSeats(layout: ProjectRoom['layout']) {
  if (layout === 'circle') return Array.from({ length: 6 }, (_, i) => {
    const face = (i % 2 ? 1 : -1) * (Math.floor(i / 2) + 0.5) * Math.PI / 3
    return { x: -1.95 * Math.sin(face), z: -1.95 * Math.cos(face), face }
  })
  return [-1, 1].flatMap(side => [0, -1, 1].map(i => ({
    x: i * (layout === 'pairs' ? 2.28 : 1.62), z: side * 1.21, face: side < 0 ? 0 : Math.PI,
  })))
}

// One orthographic transform drives the canvas, drop polygons, nameplates,
// draggable employees and the tip of the chat bubble in CSS pixels.
export function floorView(plan: MeetingPlan, size: Size, lens: Lens, focus?: Bay) {
  const { width, height } = size
  const narrow = width < 761
  const top = narrow ? 114 : 126
  const bottom = height - (narrow ? 164 : 157)
  const spanX = plan.width * cos + plan.depth * sin
  const spanY = (plan.width * sin + plan.depth * cos) * rise + 4.3 * up
  const fit = Math.max(1, Math.min((width - 22) / spanX, Math.max(130, bottom - top) / spanY))
  const bubbleWidth = Math.min(width - 22, 368)
  const bubbleHeight = Math.min(360, Math.max(145, Math.floor((bottom - top) * 0.69)))
  const limit = focus ? Math.max(1.2, (bottom - top - bubbleHeight - 17) / (4.4 * fit))
    : Math.max(3, 68 / fit)
  const px = fit * Math.min(lens.zoom, limit)
  const clamp = T.MathUtils.clamp
  const offsetX = (x: number, z: number) => (cos * x - sin * z) * px
  const offsetY = (x: number, y: number, z: number) => ((sin * x + cos * z) * rise - y * up) * px
  let cx = width / 2 + clamp(lens.dx, -spanX * px / 2, spanX * px / 2)
  let cy = (top + bottom) / 2 + 2.1 * up * px + clamp(lens.dy, -spanY * px / 2, spanY * px / 2)
  const side = bubbleWidth / 2 + 10
  if (focus) {
    const x = offsetX(focus.x, focus.z)
    const y = offsetY(focus.x, bubblePivot, focus.z)
    // Reframe high rooms so the dialog can always sit above the table.
    const margin = Math.min(side, 4.3 * px + 16)
    cx = clamp(cx + x, margin, width - margin) - x
    const nearTools = cx + x - side < (plan.bays.length > 4 ? 435 : 246) || cx + x + side > width - 150
    const min = (narrow || nearTools ? top : 87) + bubbleHeight + 17
    cy = clamp(cy + y, min, Math.max(min, bottom - px * 4.6)) - y
  }
  const point = (x: number, y: number, z: number) => ({
    x: cx + offsetX(x, z), y: cy + offsetY(x, y, z),
  })
  const camera = new T.OrthographicCamera(-cx / px, (width - cx) / px, cy / px, (cy - height) / px, 0.1, 400)
  camera.position.set(150 * sin * up, 150 * rise, 150 * cos * up)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  function polygon(b: Bay) {
    const w = bayWidth / 2 - 0.05, d = bayDepth / 2 - 0.05
    return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) => {
      const p = point(b.x + x, 0.52, b.z + z)
      return p.x + ',' + p.y
    }).join(' ')
  }
  const tip = focus && point(focus.x, bubblePivot, focus.z)
  const bubbleX = tip ? clamp(tip.x, side, width - side) : width / 2
  return { point, camera, polygon, px, fit, limit, bubbleWidth, bubbleHeight, bubbleX, tip, width, height }
}
export type FloorView = ReturnType<typeof floorView>
