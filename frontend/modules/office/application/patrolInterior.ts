import * as T from 'three'
import { box, flatten } from '../../../demos/fixtures'
import type { patrolSpace } from './patrol'

// Complete the cutaway on the two open sides at eye level. No extra lights,
// renderers or textures. The ceiling and trim share a single baked mesh.
export function patrolInterior({ b }: ReturnType<typeof patrolSpace>, upper: boolean) {
  const group = new T.Group()
  const height = 4.92
  const wall = '#f0e6d5', trim = '#aa7150', green = '#587871'
  function panel(x: number, z: number, length: number, alongZ = false) {
    if (length < 0.01) return
    const piece = (u: number, y: number, w: number, h: number, d: number, color: string) => {
      box(group, color, alongZ ? x : x + u, y, alongZ ? z + u : z,
        alongZ ? d : w, h, alongZ ? w : d)
    }
    piece(0, height / 2, length, height, 0.08, wall)
    piece(0, 0.59, length, 1.18, 0.102, green)
    piece(0, 1.2, length, 0.08, 0.15, trim)
    piece(0, 0.09, length, 0.18, 0.14, trim)
    const count = Math.max(1, Math.round(length / 4))
    for (let i = 0; i < count; i++) {
      const center = (i + 0.5) * length / count - length / 2
      piece(center, 2.71, length / count * 0.61, 1.75, 0.12, trim)
      piece(center, 2.71, length / count * 0.58, 1.63, 0.135, '#fff5e4')
      for (let j = -1; j <= 1; j++) {
        piece(center + j * 0.148 * length / count, 2.71, length / count * 0.14,
          1.2 - Math.abs(j) * 0.26, 0.15, ['#81aba1', '#e7b76f', '#d98561'][j + 1])
      }
    }
  }
  const width = b.right - b.left
  const depth = b.bottom - b.top
  panel((b.left + b.right) / 2, b.bottom, width)
  // Close the gap above the existing north wall.
  box(group, wall, b.left + width / 2, 4.6, b.top - 0.07, width, 0.72, 0.14)
  if (!upper) box(group, wall, b.right + 3, 4.6, -5.57, 6, 0.72, 0.14)
  if (upper) panel(b.right, (b.top + b.bottom) / 2, depth, true)
  else {
    panel(b.right + 6, 0, 11, true)
    panel(b.right + 3, 5.5, 6)
    panel(b.right, (b.top - 5.5) / 2, -5.5 - b.top, true)
    panel(b.right, (b.bottom + 5.5) / 2, b.bottom - 5.5, true)
  }
  const span = width + (upper ? 0 : 6)
  box(group, '#efe9dc', b.left + span / 2, height, b.top + depth / 2, span, 0.1, depth)
  for (let x = b.left + 1.6; x < b.left + span - 1; x += 3.45) {
    box(group, '#ccae8d', x, height - 0.1, b.top + depth / 2, 0.09, 0.11, depth)
    for (let z = b.top + 1.9; z < b.bottom; z += 3.6)
      box(group, '#fffbea', x, height - 0.18, z, 0.54, 0.06, 1.97)
  }
  flatten(group)
  return group
}
