import * as T from 'three'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import { part, type Feature, type Sculpt } from '../../../../../shared/domain/office/face'
import { projectContour } from './contour'
import { shapeOf } from '../faceShape'

// Match the template ellipsoid and the two lower-face warps in wardrobe.ts.
// Preserve each point's original relief as it slides along the skin.
export function surface(face: Appearance['face'], x: number, y: number) {
  if (face !== 'round' && y < -0.04) {
    const k = T.MathUtils.smoothstep(-y, 0.04, 0.43)
    x /= 1 + k * (face === 'oval' ? -0.18 : 0.27)
    if (face === 'square') y /= 1 - 0.065 * k
  }
  return 0.464 * Math.sqrt(Math.max(0.01, 1 - (x / 0.495) ** 2 - (y / 0.505) ** 2))
}

function deformation(f: Feature, side: number, face: Appearance['face'], sculpt: Sculpt) {
  const q = shapeOf(f, side, sculpt)
  const cos = Math.cos(q.angle),
    sin = Math.sin(q.angle)
  return (x: number, y: number, z: number, out: T.Vector3) => {
    const u = x - q.cx,
      v = y - q.cy
    let dx = u,
      dy = v
    switch (f) {
      case 'eye':
        // The lashes and both highlights travel with the same eyelid curve.
        dy += q.shape * 0.024 * (u / 0.057) ** 2
        break
      case 'brow':
        dy += q.shape * 0.033 * (0.52 - (u / 0.066) ** 2)
        break
      case 'nose':
        dx *= 1 - q.shape * 0.32 * Math.tanh(v / 0.024)
        dy += q.shape * 0.31 * (z - 0.462)
        break
      case 'mouth':
        dy += q.shape * 0.043 * ((u / 0.07) ** 2 - 0.19)
        break
      case 'ear':
        dx += side * q.shape * 0.039 * (v / 0.11) ** 2
        break
    }
    dx *= q.width
    dy *= q.height
    const fx = q.x + cos * dx - sin * dy,
      fy = q.y + sin * dx + cos * dy
    if (f === 'ear') {
      // Anchor the innermost rim even on a narrow face with a tiny, raised ear.
      const free = T.MathUtils.smoothstep(Math.abs(x), 0.402, 0.479)
      return out.set(T.MathUtils.lerp(x, fx, free), fy, 0.028 + (z - 0.028) * q.scale)
    }
    const base = surface(face, x, y)
    const depth = f === 'nose' ? q.scale * (1 + 0.54 * q.shape) : 1
    return out.set(fx, fy, surface(face, fx, fy) + (z - base) * depth)
  }
}
export type FaceRange = { feature: Feature | 'skin'; start: number; end: number }

// Keep the immutable Blender coordinates only for deformable regions.
// Re-evaluate from the originals on every change to avoid accumulating drift.
export function bindSculpt(
  geometry: T.BufferGeometry,
  ranges: FaceRange[],
  face: Appearance['face'],
  initial?: Appearance['contour'],
) {
  const pos = geometry.getAttribute('position'),
    norm = geometry.getAttribute('normal')
  const groups = ranges.map(({ feature, start, end }) => ({
    feature,
    start,
    positions: pos.array.slice(start * 3, end * 3),
    normals: norm.array.slice(start * 3, end * 3),
  }))
  const p = new T.Vector3(),
    dx = new T.Vector3(),
    dy = new T.Vector3(),
    dz = new T.Vector3()
  const jacobian = new T.Matrix3(),
    n = new T.Vector3()
  const eps = 0.00001
  let lastContour: Appearance['contour']
  let previous: Sculpt | undefined
  return (sculpt?: Sculpt, contour = initial) => {
    const reshape = lastContour !== contour
    if (!previous && !sculpt && !reshape) return
    for (const { feature, start, positions, normals } of groups) {
      if (feature === 'skin') {
        if (!reshape) continue
      } else if (
        !(reshape && feature !== 'ear') &&
        previous?.[part(feature, -1)] === sculpt?.[part(feature, -1)] &&
        previous?.[part(feature, 1)] === sculpt?.[part(feature, 1)]
      )
        continue
      function warp(side: number) {
        const move =
          feature !== 'skin' && sculpt?.[part(feature, side)]
            ? deformation(feature, side, face, sculpt)
            : undefined
        if (!contour || feature === 'ear') return move
        return (x: number, y: number, z: number, out: T.Vector3) => {
          if (move) move(x, y, z, out)
          else out.set(x, y, z)
          return projectContour(out, contour)
        }
      }
      const left = warp(-1),
        right = warp(1)
      for (let j = 0; j < positions.length; j += 3) {
        const i = start + j / 3,
          x = positions[j],
          y = positions[j + 1],
          z = positions[j + 2]
        const transform = x < 0 ? left : right
        n.fromArray(normals, j)
        if (transform) {
          transform(x, y, z, p)
          // The local inverse transpose preserves the original smooth shading
          // and hard edges without recomputing normals for the whole head.
          transform(x + eps, y, z, dx).sub(p)
          transform(x, y + eps, z, dy).sub(p)
          transform(x, y, z + eps, dz).sub(p)
          jacobian.set(dx.x, dy.x, dz.x, dx.y, dy.y, dz.y, dx.z, dy.z, dz.z).invert().transpose()
          n.applyNormalMatrix(jacobian)
        } else p.set(x, y, z)
        pos.setXYZ(i, p.x, p.y, p.z)
        norm.setXYZ(i, n.x, n.y, n.z)
      }
    }
    lastContour = contour
    previous = sculpt
    pos.needsUpdate = norm.needsUpdate = true
    geometry.boundingBox = null
    geometry.boundingSphere = null
  }
}
