import {
  dimensions,
  neutral,
  reviseContour,
  type Contour,
} from '../../../../../shared/domain/office/contour'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import type { FaceScan } from './detect'
import type { Surface } from './surface'
import { fit, type PortraitFit } from './fit'

export const angles = ['front', 'left', 'right', 'profileLeft', 'profileRight'] as const
export type Angle = (typeof angles)[number]
export type Measurement = Omit<Contour, 'refined'>
type SideView = { angle: Exclude<Angle, 'front'>; quality: number; measurements: Measurement }
export type View = { angle: 'front'; result: PortraitFit; surface?: Surface } | SideView
export type Views = Partial<Record<Angle, View>>
const clamp = (n: number, limit = 85) => Math.min(limit, Math.max(-limit, Math.round(n)))
const profile = (key: Angle) => key === 'profileLeft' || key === 'profileRight'

export function classify(yaw: number): Angle {
  if (Math.abs(yaw) < 0.21) return 'front'
  if (Math.abs(yaw) < 0.81) return yaw < 0 ? 'left' : 'right'
  return yaw < 0 ? 'profileLeft' : 'profileRight'
}

// On a near-profile, refine the projected outline at the skin/background
// boundary. Require an edge across several rows and limit its influence.
function outline(scan: FaceScan, x: number, y: number, height: number) {
  const edges: number[] = []
  const radius = Math.round(0.078 * height)
  for (let row = -2; row <= 2; row++) {
    let best = 35,
      shift = 0
    for (let dx = -radius; dx <= radius; dx++) {
      const a = scan.pixel(x + dx - 1, y + row),
        b = scan.pixel(x + dx + 1, y + row)
      if (!a || !b) continue
      const contrast =
        Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * (1 - (0.35 * Math.abs(dx)) / radius)
      if (contrast > best) {
        best = contrast
        shift = dx
      }
    }
    if (best > 35) edges.push(shift)
  }
  if (edges.length < 4) return 0
  edges.sort((a, b) => a - b)
  return edges[3] - edges[1] <= 3 ? edges[2] * 0.55 : 0
}

export function measure(scan: FaceScan): View {
  const { mesh, yaw, confidence } = scan
  const angle = classify(yaw)
  if (angle === 'front') return { angle, result: fit(scan) }
  const x = (i: number) => mesh[3 * i],
    y = (i: number) => mesh[3 * i + 1],
    z = (i: number) => mesh[3 * i + 2]
  const span = (a: number, b: number) => Math.hypot(x(a) - x(b), y(a) - y(b), z(a) - z(b))
  const h = y(152) - y(10),
    w = span(234, 454)
  // Project into the head's forward direction instead of treating the
  // screen-space nose displacement as depth. Local baselines remove pitch.
  const depth = (i: number, edge = false) => {
    const dx = edge && profile(angle) ? outline(scan, x(i), y(i), h) : 0
    return ((x(i) + dx) * Math.sin(yaw) - z(i) * Math.cos(yaw)) / h
  }
  const base = (a: number, b: number, i: number) =>
    depth(a) + ((depth(b) - depth(a)) * (y(i) - y(a))) / Math.max(1, y(b) - y(a))
  const relief = (i: number, a: number, b: number) => depth(i, true) - base(a, b, i)
  const cheek = (depth(50) + depth(280)) / 2 - base(168, 199, 50)
  const jaw = span(172, 397) / w
  return {
    angle,
    quality: Math.max(0.2, confidence) * Math.min(1, Math.abs(yaw) / 0.47),
    measurements: {
      bridge: clamp((relief(197, 168, 2) - 0.023) * 1250),
      tip: clamp((relief(4, 168, 2) - 0.067) * 920),
      lip: clamp((relief(0, 2, 199) + 0.019) * 1300),
      chin: clamp((relief(199, 168, 2) + 0.186) * 620),
      cheek: clamp((cheek + 0.105) * 960),
      jaw: clamp((jaw - 0.821) * 860),
      length: clamp(((y(152) - y(2)) / h - 0.365) * 900),
    },
  }
}

// More lateral views better constrain projection. Oblique views see both
// cheeks. Balance the two directions, even if one has more references.
export function fuse(views: Views): Measurement | undefined {
  const sides = angles
    .map((key) => views[key])
    .filter((v): v is SideView => !!v && v.angle !== 'front')
  if (!sides.length) return
  const result = {} as Measurement
  for (const key of dimensions) {
    const lateral = key !== 'cheek' && key !== 'jaw' && key !== 'length'
    const directions = [
      { sum: 0, weight: 0 },
      { sum: 0, weight: 0 },
    ]
    for (const v of sides) {
      const group = directions[v.angle === 'left' || v.angle === 'profileLeft' ? 0 : 1]
      const weight = v.quality * (profile(v.angle) === lateral ? 1 : 0.46)
      group.sum += v.measurements[key] * weight
      group.weight += weight
    }
    let sum = 0,
      weight = 0
    for (const d of directions)
      if (d.weight) {
        const confidence = Math.min(1, d.weight)
        sum += (d.sum / d.weight) * confidence
        weight += confidence
      }
    result[key] = clamp(sum / weight)
  }
  return result
}

export function withContour(
  base: Appearance,
  measurements: Measurement | undefined,
  amount: number,
  refined: boolean,
): Appearance {
  const c = { ...neutral, refined }
  if (measurements)
    for (const key of dimensions) c[key] = clamp((measurements[key] * amount) / 100, 100)
  const contour = reviseContour(undefined, c)
  const out = { ...base }
  if (contour) out.contour = contour
  else delete out.contour
  return out
}
