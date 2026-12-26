import * as T from 'three'
import {
  features,
  paired,
  type Sculpt,
  type Feature,
} from '../../../../../shared/domain/office/face'
import { projectContour } from './contour'
import type { Contour } from '../../../../../shared/domain/office/contour'
import { shapeOf } from '../faceShape'

export type Handle = {
  feature: Feature
  sign: number
  x: number
  y: number
  move: (dx: number, dy: number) => { x: number; y: number }
}

// Project both local slider axes through the current animated head transform.
// An inverted 2×2 basis keeps dragging predictable on a turned or tilted head.
export function faceHandle(
  head: T.Object3D,
  camera: T.Camera,
  sculpt: Sculpt | undefined,
  width: number,
  height: number,
  x: number,
  y: number,
  contour?: Contour,
) {
  const front = new T.Vector3(0, 0, 1).transformDirection(head.matrixWorld)
  if (front.dot(camera.getWorldDirection(new T.Vector3())) > -0.32) return
  const point = (x: number, y: number, z: number) => {
    const p = new T.Vector3(x, y, z)
    if (contour && !head.userData.targets) projectContour(p, contour)
    p.applyMatrix4(head.matrixWorld).project(camera)
    return new T.Vector2(((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2)
  }
  let best = 1,
    hit: Handle | undefined
  for (const feature of features) {
    for (const sign of paired(feature) ? [-1, 1] : [1]) {
      const q = shapeOf(feature, sign, sculpt)
      const target: T.Vector3 | undefined = head.userData.targets?.get(feature + sign)
      if (target) Object.assign(q, { x: target.x, y: target.y, z: target.z })
      const p = point(q.x, q.y, q.z)
      const u = point(q.x + sign * q.travelX, q.y, q.z).sub(p)
      const v = point(q.x, q.y + q.travelY, q.z).sub(p)
      const det = u.cross(v)
      if (Math.abs(det) < 0.5) continue
      const radius = feature === 'ear' ? 0.109 : feature === 'nose' ? 0.053 : 0.082
      const rx = Math.max(14, ((radius * u.length()) / q.travelX) * q.width)
      const ry = Math.max(
        12,
        (((feature === 'brow' ? 0.049 : radius) * v.length()) / q.travelY) * q.height,
      )
      const score = ((x - p.x) / rx) ** 2 + ((y - p.y) / ry) ** 2
      if (score >= best) continue
      best = score
      hit = {
        feature,
        sign,
        x: p.x,
        y: p.y,
        move: (dx, dy) => ({
          x: (100 * (dx * v.y - dy * v.x)) / det,
          y: (100 * (dy * u.x - dx * u.y)) / det,
        }),
      }
    }
  }
  return hit
}
