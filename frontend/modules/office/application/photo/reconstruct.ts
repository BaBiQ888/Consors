import { profiles } from './profiles'
import type { FaceScan } from './detect'
import type { PortraitFit } from './fit'
import {
  channels,
  clamp,
  columns,
  rows,
  smooth,
  textureWidth,
  textureHeight,
  type Surface,
  type Target,
} from './surface'

const outline = [
  [109, 338],
  [67, 297],
  [103, 332],
  [54, 284],
  [21, 251],
  [162, 389],
  [127, 356],
  [234, 454],
  [93, 323],
  [132, 361],
  [58, 288],
  [172, 397],
  [136, 365],
  [150, 379],
  [149, 378],
  [176, 400],
  [148, 377],
  [152, 152],
]
const lerp = (x: number, y: number, t: number) => x + (y - x) * t

// Sample horizontal runs on each side separately. A bright centre line near
// the roots suggests a part. Variation of the outer edge suggests a wave.
function hairProfile(scan: FaceScan, fit: PortraitFit, w: number, h: number) {
  const hair = channels(fit.hairColor)
  const sample = (u: number, v: number) => scan.pixel(scan.mesh[30] + w * u, scan.mesh[31] + h * v)
  const luma = (p: number[]) => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11
  const light = luma(hair)
  const covers = (p?: number[]) =>
    p && Math.hypot(p[0] - hair[0], p[1] - hair[1], p[2] - hair[2]) < 65
  let part = 0,
    peak = 0,
    lift = 0
  for (let i = -14; i <= 14; i++) {
    let sum = 0
    for (let j = 1; j <= 7; j++) {
      const p = sample(i * 0.02, -j * 0.018)
      if (p) sum += clamp(luma(p) - light, 0, 70)
    }
    const score = sum * (1 - 0.04 * Math.abs(i))
    if (score > peak) {
      peak = score
      part = i * 0.016
    }
  }
  const widths: number[] = [],
    lights: number[] = []
  let turn = 0
  for (const sign of [-1, 1]) {
    let last = 0
    for (let j = 0; j <= 12; j++) {
      let width = 0
      for (let i = 0; i <= 16; i++) {
        const u = 0.425 + i * 0.025,
          p = sample(sign * u, 0.1 + j * 0.063)
        if (!p || !covers(p)) continue
        width = u
        lights.push(luma(p))
      }
      if (width && last) turn += Math.abs(last - width)
      if (width) widths.push(width)
      last = width
    }
    for (let i = 1; i <= 18; i++) if (covers(sample(0.18 * sign, -i * 0.02))) lift += 0.5
  }
  lights.sort((a, b) => a - b)
  widths.sort((a, b) => a - b)
  return {
    part: peak > 24 ? part : 0,
    volume: clamp(((widths[Math.floor(widths.length * 0.64)] ?? 0.56) - 0.49) * 3.6),
    wave: clamp((turn / Math.max(1, widths.length)) * 18),
    lift: clamp((lift - 6) / 10),
    glint: clamp(((lights[Math.floor(lights.length * 0.9)] ?? light + 14) - light) / 34),
  }
}

// Fit a tangent plane with a compact Gaussian kernel instead of snapping to
// the nearest landmark. This keeps detail at the lips and nasal ridge without
// imprinting the detector's irregular vertex density in the normals.
function depthField(mesh: Float32Array, scale: number, yaw: number, origin: number) {
  const kernel = 1 / (0.034 / scale) ** 2
  return (x: number, y: number) => {
    let mass = 0,
      sx = 0,
      sy = 0,
      sz = 0,
      xx = 0,
      xy = 0,
      yy = 0,
      xz = 0,
      yz = 0
    for (let i = 0; i < mesh.length; i += 3) {
      const a = mesh[i] - x,
        b = mesh[i + 1] - y
      const d = (a * a + b * b) * kernel
      if (d > 18) continue
      const weight = Math.exp(-0.5 * d)
      const z = (origin - mesh[i + 2] + (mesh[i] - 96) * yaw) * scale
      mass += weight
      sx += weight * a
      sy += weight * b
      sz += weight * z
      xx += weight * a * a
      yy += weight * b * b
      xy += weight * a * b
      xz += weight * a * z
      yz += weight * b * z
    }
    if (mass < 0.0001) return
    xx += mass * 0.6 - (sx * sx) / mass
    yy += mass * 0.6 - (sy * sy) / mass
    xy -= (sx * sy) / mass
    xz -= (sx * sz) / mass
    yz -= (sy * sz) / mass
    return (sz - (sx * (yy * xz - xy * yz) + sy * (xx * yz - xy * xz)) / (xx * yy - xy * xy)) / mass
  }
}

export function reconstruct(scan: FaceScan, fit: PortraitFit): Surface {
  const { mesh, pixel } = scan
  const x = (i: number) => mesh[i * 3],
    y = (i: number) => mesh[i * 3 + 1],
    z = (i: number) => mesh[i * 3 + 2]
  const top = y(10),
    height = y(152) - top,
    width = x(454) - x(234)
  const mid = (x(454) + x(234)) / 2
  const scale = 0.89 / height
  const depth = depthField(mesh, scale, scan.yaw, (z(454) + z(234)) / 2)
  const rim = outline
    .map(([i, j]) => ({
      v: ((y(i) + y(j)) / 2 - top) / height,
      r: (x(j) - x(i)) * 0.5,
      c: (x(i) + x(j)) * 0.5,
    }))
    .sort((a, b) => a.v - b.v)
  const section = (v: number) => {
    const k = rim.findIndex((p) => p.v >= v)
    const a = rim[Math.max(0, k - 1)],
      b = rim[k < 0 ? rim.length - 1 : k]
    const t = k < 0 ? 1 : clamp((v - a.v) / Math.max(0.001, b.v - a.v))
    const r = Math.max(
      width * (0.309 + 0.133 * smooth(v / 0.21)) * (1 - smooth((v - 0.23) / 0.22)),
      lerp(a.r, b.r, t),
      0.003 * width,
    )
    return {
      r,
      c: lerp(lerp(x(10), mid, smooth(v / 0.4)), lerp(a.c, b.c, t), smooth(v / 0.15)),
      y: top + v * height,
    }
  }
  const skin = channels(fit.skin)
  const pixels = new Uint8Array(textureWidth * textureHeight * 4)
  for (let row = 0; row < textureHeight; row++) {
    const v = (row + 0.5) / textureHeight,
      s = section(v)
    for (let col = 0; col < textureWidth; col++) {
      const u = (2 * (col + 0.5)) / textureWidth - 1
      const rgb = pixel(s.c + s.r * u, s.y) ?? skin
      const fade = smooth((1 - Math.abs(u)) / 0.125) * smooth((1 - v) / 0.034) * smooth(v / 0.043)
      const idx = (row * textureWidth + col) * 4
      for (let c = 0; c < 3; c++)
        pixels[idx + c] = clamp(Math.round(lerp(skin[c] * 0.93, rgb[c], fade)), 0, 255)
      pixels[idx + 3] = 255
    }
  }

  const points = new Float32Array(rows * columns * 3)
  const half = clamp(width * scale * 0.5, 0.35, 0.402)
  const targets: Target[] = []
  function position(u: number, v: number) {
    const { r, c, y } = section(v)
    const px = c + u * r
    const edge = 0.013 + 0.124 * (1 - smooth(v / 0.34)) + 0.273 * smooth((v - 0.55) / 0.45)
    const curve = Math.sqrt(Math.max(0, 1 - u * u))
    const shell =
      edge +
      curve * (0.358 - edge + 0.029 * Math.sin(v * Math.PI)) * (1 - smooth((v - 0.945) / 0.055))
    const blend = smooth((1 - Math.abs(u)) / 0.24) * (1 - 0.58 * smooth((v - 0.87) / 0.13))
    const pz = lerp(
      shell,
      clamp(depth(px, y) ?? shell, 0.018, 0.525),
      blend * (0.45 + 0.55 * smooth(v / 0.22)),
    )
    const lateral = (px - mid) * scale + scan.yaw * (0.1 - pz)
    const topFade = 1 - smooth(v / 0.132)
    return [
      lerp(((2 * half * r) / width) * u, lateral, blend * 0.55),
      0.432 - 0.89 * v,
      pz - 0.104 * topFade,
    ]
  }
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < columns; j++) {
      const u = Math.sin((j / (columns - 1) - 0.5) * Math.PI)
      points.set(position(u, i / (rows - 1)), (i * columns + j) * 3)
    }
  // Average neighbouring samples more strongly on the sparse silhouette
  // than at the high-density mouth and eyelid landmarks.
  for (let pass = 0; pass < 6; pass++) {
    const previous = points.slice()
    for (let row = 1; row < rows - 1; row++)
      for (let col = 0; col < columns; col++) {
        const i = (row * columns + col) * 3
        const f = Math.max(
          smooth((Math.abs(col - (columns - 1) / 2) - 10) / 16),
          1 - smooth(row / 24),
          smooth((row - 70) / 15),
        )
        for (const axis of [0, 2]) {
          const k = i + axis
          let w = (previous[k - columns * 3] + previous[k + columns * 3]) / 2
          if (col && col < columns - 1) w = (w + (previous[k - 3] + previous[k + 3]) / 2) * 0.5
          points[k] = lerp(previous[k], w, f * 0.87)
        }
      }
  }
  function anchor(feature: Target['feature'], sign: number, i: number, j = i) {
    const v = ((y(i) + y(j)) / 2 - top) / height
    const s = section(v)
    const [cx, cy, cz] = position(((x(i) + x(j)) / 2 - s.c) / s.r, v)
    targets.push({ feature, sign, x: cx, y: cy, z: cz })
  }
  anchor('eye', -1, 33, 133)
  anchor('eye', 1, 362, 263)
  anchor('brow', -1, 105)
  anchor('brow', 1, 334)
  anchor('mouth', 1, 13, 14)
  anchor('nose', 1, 1)
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  const edges = profiles((i) => {
    const v = (y(i) - top) / height
    const { r, c } = section(v)
    return [clamp(0.5 + (x(i) - c) / (2 * r)), clamp(v)]
  })
  return {
    id,
    profiles: edges,
    points,
    pixels,
    targets,
    fit,
    locks: hairProfile(scan, fit, width, height),
  }
}
