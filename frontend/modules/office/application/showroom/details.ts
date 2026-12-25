import * as T from 'three'
import { surface } from './sculpt'
import type { Appearance } from '../../../../../shared/domain/office/appearance'

type Face = Appearance['face']
// A curved patch attached to the same skin surface as the editable features.
// Use the original vertex-colour material, with no new textures or draw calls.
function patch(
  face: Face,
  paint: (u: number, v: number, color: T.Color) => [number, number, number],
) {
  const g = new T.PlaneGeometry(2, 2, 48, 32)
  const pos = g.getAttribute('position')
  const rgb = new T.BufferAttribute(new Float32Array(pos.count * 3), 3)
  const color = new T.Color()
  for (let i = 0; i < pos.count; i++) {
    const [x, y, depth] = paint(pos.getX(i), pos.getY(i), color)
    pos.setXYZ(i, x, y, surface(face, x, y) + depth)
    rgb.setXYZ(i, color.r, color.g, color.b)
  }
  g.setAttribute('color', rgb)
  g.computeVertexNormals()
  return g
}
const smooth = T.MathUtils.smoothstep
export function detailedEyes(a: Appearance) {
  const iris = new T.Color(a.iris),
    rim = iris.clone().multiplyScalar(0.31)
  const white = new T.Color('#fff3dd'),
    pupil = new T.Color('#20151a')
  const glint = new T.Color('#fffdf2').multiplyScalar(1.4)
  const round = a.eyes === 'round'
  return [-1, 1].map((side) =>
    patch(a.face, (u, v, color) => {
      const edge = Math.pow(Math.max(0.001, 1 - u * u), round ? 0.48 : 0.62)
      const x = side * 0.169 + u * (round ? 0.068 : 0.079)
      const y = -0.04 + v * edge * (round ? 0.062 : 0.056) + side * u * 0.007
      const dx = (x - side * 0.166) / 0.05,
        dy = (y + 0.034) / 0.057
      const r = Math.hypot(dx, dy)
      color.copy(iris).multiplyScalar(1.14 - 0.72 * dy)
      color.lerp(pupil, 1 - smooth(r, 0.47, 0.54))
      color.lerp(rim, smooth(r, 0.82, 0.96)).lerp(white, smooth(r, 0.98, 1.035))
      color.multiplyScalar(1 - 0.53 * smooth(v, 0.45, 0.9))
      color.lerp(glint, 1 - smooth(Math.hypot(dx + 0.31, dy - 0.34), 0.172, 0.217))
      color.lerp(glint, 0.8 * (1 - smooth(Math.hypot(dx - 0.32, dy + 0.35), 0.055, 0.11)))
      color.lerp(rim, smooth(v, 0.775, 0.86))
      color.lerp(rim, 0.63 * (1 - smooth(v, -0.96, -0.87)))
      return [x, y, 0.004 + 0.018 * (1 - u * u) * (1 - v * v)]
    }),
  )
}
export function laughingMouth(face: Face) {
  const inside = new T.Color('#7f3430'),
    teeth = new T.Color('#fff2dc'),
    tongue = new T.Color('#e47665')
  return patch(face, (u, v, color) => {
    const edge = Math.pow(Math.max(0.001, 1 - u * u), 0.66)
    const x = u * 0.082,
      y = -0.195 + 0.028 * u * u + 0.035 * edge * v
    color.copy(inside)
    color.lerp(
      teeth,
      smooth(v, 0.005, 0.083) * (1 - smooth(v, 0.74, 0.8)) * (1 - smooth(Math.abs(u), 0.82, 0.9)),
    )
    color.lerp(tongue, 1 - smooth(Math.hypot(u * 1.38, v + 1.04), 0.56, 0.68))
    return [x, y, 0.005 + 0.009 * edge * (1 - v * v)]
  })
}

// Blend a tapered bridge into two soft wings. The patch edges sink just
// under the skin so tilt and width edits cannot expose a perimeter seam.
export function detailedNose(a: Appearance) {
  const skin = new T.Color(a.skin),
    shade = skin.clone().lerp(new T.Color('#93382a'), 0.53)
  const scale = a.nose === 'button' ? 1.12 : a.nose === 'soft' ? 0.85 : 1
  return patch(a.face, (u, v, color) => {
    const x = 0.064 * scale * u,
      y = -0.097 + 0.068 * v
    const ridge = Math.exp(-((u / 0.48) ** 2 + ((v - 0.31) / 0.89) ** 2))
    const tip = Math.exp(-((u / 0.47) ** 2 + ((v + 0.1) / 0.4) ** 2))
    const wing = Math.exp(-(((Math.abs(u) - 0.47) / 0.25) ** 2 + ((v + 0.25) / 0.23) ** 2))
    const crease = Math.exp(-(((Math.abs(u) - 0.353) / 0.167) ** 2 + ((v + 0.36) / 0.098) ** 2))
    const delta = (0.012 * ridge + 0.021 * tip + 0.014 * wing - 0.004 * crease) * scale
    color.copy(skin).lerp(shade, 0.15 * tip + 0.68 * crease + 0.24 * wing)
    return [x, y, delta - 0.003]
  })
}
