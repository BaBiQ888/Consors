import { part, type Feature, type Sculpt } from '../../../../shared/domain/office/face'

// Local units of the authored head. X is measured outwards for paired features.
// The last two values are the full horizontal and vertical travel per slider.
export const anchors = {
  eye: [0.169, -0.043, 0.452, 0.051, 0.043],
  brow: [0.167, 0.1, 0.434, 0.056, 0.051],
  nose: [0, -0.103, 0.462, 0.046, 0.024],
  mouth: [0, -0.188, 0.44, 0.064, 0.038],
  ear: [0.48, -0.076, 0.083, 0.039, 0.083],
} as const

// Shared with the portrait and the drag handles, so asymmetric edits retain
// their handedness in all camera views.
export function shapeOf(f: Feature, sign: number, sculpt?: Sculpt) {
  const a = sculpt?.[part(f, sign)]
  const [cx, cy, z, travelX, travelY] = anchors[f]
  const side = cx ? sign : 1
  const scale = 1 + (a?.size ?? 0) * 0.0034
  const x = side * (cx + ((a?.x ?? 0) * travelX) / 100),
    y = cy + ((a?.y ?? 0) * travelY) / 100
  const width = scale * (1 + (a?.width ?? 0) * 0.003)
  const height = scale * (1 + (a?.height ?? 0) * 0.003)
  const angle = (side * (a?.tilt ?? 0) * Math.PI) / 600
  const shape = (a?.shape ?? 0) / 100
  return { x, y, z, side, cx: side * cx, cy, width, height, angle, shape, scale, travelX, travelY }
}
