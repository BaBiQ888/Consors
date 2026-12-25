import * as T from 'three'
import type { Contour } from '../../../../../shared/domain/office/contour'

// Move the skin and the features sitting on it in the same head coordinates.
// The soft falloffs stop at the temples, ears, back of the skull and neck.
export function projectContour(p: T.Vector3, c: Contour) {
  const { x, y, z } = p
  if (z <= 0) return p
  const front = T.MathUtils.smoothstep(z, 0, 0.34)
  const lower = T.MathUtils.smoothstep(-y, 0.105, 0.45)
  const jaw = T.MathUtils.smoothstep(-y, 0.085, 0.39) * T.MathUtils.smoothstep(z, 0, 0.2)
  const hill = (cx: number, cy: number, rx: number, ry: number) =>
    Math.exp(-(((Math.abs(x) - cx) / rx) ** 2 + ((y - cy) / ry) ** 2))
  const bridge = hill(0, -0.023, 0.062, 0.116)
  const tip = hill(0, -0.101, 0.064, 0.054)
  const lips = hill(0, -0.199, 0.122, 0.065)
  const chin = hill(0, -0.347, 0.21, 0.117)
  const cheek = hill(0.235, -0.124, 0.145, 0.106)
  p.x *= 1 + c.jaw * 0.00145 * jaw
  p.y -= c.length * 0.00064 * lower * T.MathUtils.smoothstep(z, 0, 0.15)
  p.z +=
    front *
    (bridge * c.bridge * (c.bridge < 0 ? 0.0002 : 0.00065) +
      tip * c.tip * (c.tip < 0 ? 0.00018 : 0.00064) +
      cheek * c.cheek * 0.00043 +
      lips * c.lip * (c.lip < 0 ? 0.00023 : 0.00047) +
      chin * c.chin * (c.chin < 0 ? 0.00045 : 0.0013))
  return p
}

// The close-up variant uses a diffuse cheek tint across the existing
// vertex colours, retaining baked occlusion and the office's lighting.
export function complexion(g: T.BufferGeometry, skin: string) {
  const { position, color } = g.attributes
  const shade = new T.Color(skin).lerp(new T.Color('#cb5849'), 0.42)
  const base = new T.Color(skin)
  for (let i = 0; i < position.count; i++) {
    if (position.getZ(i) < 0.19) continue
    const x = (Math.abs(position.getX(i)) - 0.24) / 0.115,
      y = (position.getY(i) + 0.128) / 0.066
    const k = Math.exp(-(x * x + y * y))
    color.setXYZ(
      i,
      color.getX(i) + (shade.r - base.r) * k,
      color.getY(i) + (shade.g - base.g) * k,
      color.getZ(i) + (shade.b - base.b) * k,
    )
  }
}
