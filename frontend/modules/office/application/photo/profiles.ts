import { clamp, type Surface, columns, rows } from './surface'

// Three bands of equal-interval UV samples, in texture coordinates. Only
// derived lid and inner-lip edges are kept, not the detector landmarks.
export const samples = 17
export const bandSize = 2 + samples * 2
type Point = [number, number]
export function profiles(uv: (id: number) => Point) {
  const edges = new Float32Array(3 * bandSize)
  function band(index: number, upper: number[], lower: number[]) {
    const top = upper.map(uv).sort((a, b) => a[0] - b[0])
    const bottom = lower.map(uv).sort((a, b) => a[0] - b[0])
    const offset = index * bandSize
    const left = top[0][0],
      right = top[top.length - 1][0]
    edges.set([left, right], offset)
    function sample(points: Point[], u: number) {
      const k = points.findIndex((p) => p[0] >= u)
      if (k === 0) return points[0][1]
      if (k < 0) return points[points.length - 1][1]
      const [x, y] = points[k - 1],
        [x2, y2] = points[k]
      return y + (y2 - y) * clamp((u - x) / Math.max(0.0001, x2 - x))
    }
    for (let i = 0; i < samples; i++) {
      const u = left + ((right - left) * i) / (samples - 1)
      const a = sample(top, u),
        b = sample(bottom, u)
      edges.set([Math.min(a, b), Math.max(a, b)], offset + 2 + i * 2)
    }
  }
  band(0, [33, 246, 161, 160, 159, 158, 157, 173, 133], [33, 7, 163, 144, 145, 153, 154, 155, 133])
  band(
    1,
    [362, 398, 384, 385, 386, 387, 388, 466, 263],
    [362, 382, 381, 380, 374, 373, 390, 249, 263],
  )
  band(
    2,
    [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308],
    [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308],
  )
  return edges
}

export function bandsOf(s: Surface) {
  const data = s.profiles
  if (
    data instanceof Float32Array &&
    data.length === 3 * bandSize &&
    data.every((v) => v >= 0 && v <= 1) &&
    [0, 1, 2].every((i) => data[i * bandSize + 1] - data[i * bandSize] > 0.045)
  )
    return data
  // Older saved portraits have only the fitted rest shape and centres.
  // Invert the non-linear cheek UVs to estimate their local upper/lower edges.
  const bands = new Float32Array(3 * bandSize)
  for (const [i, target] of [s.targets[0], s.targets[1], s.targets[4]].entries()) {
    const v = clamp((0.432 - target.y) / 0.89)
    const row = Math.round(v * (rows - 1)) * columns
    let col = 0
    while (col < columns - 1 && s.points[3 * (row + col)] < target.x) col++
    const center = 0.5 + 0.5 * Math.sin((col / (columns - 1) - 0.5) * Math.PI)
    const mouth = i === 2
    const half = mouth ? 0.252 : 0.119
    const height = mouth ? (s.fit.mouth === 'laugh' ? 0.041 : 0.003) : 0.029
    const start = bandSize * i
    bands.set([center - half, center + half], start)
    for (let j = 0; j < samples; j++) {
      const f = (j * 2) / (samples - 1) - 1
      const arc = height * Math.pow(1 - f * f, 0.72)
      const mid = v - (mouth && s.fit.mouth !== 'calm' ? 0.053 * f * f : 0)
      bands.set([mid - arc, mid + arc], start + 2 + j * 2)
    }
  }
  return bands
}
