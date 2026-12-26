import type { Appearance } from '../../../../../shared/domain/office/appearance'
import {
  revise,
  type Feature,
  type Adjustment,
  type Sculpt,
} from '../../../../../shared/domain/office/face'
import type { FaceScan } from './detect'

export type PortraitFit = Pick<
  Appearance,
  | 'face'
  | 'width'
  | 'eyes'
  | 'brows'
  | 'mouth'
  | 'nose'
  | 'iris'
  | 'skin'
  | 'hair'
  | 'fringe'
  | 'hairColor'
  | 'sculpt'
>
const clamp = (n: number, limit: number) => Math.round(Math.max(-limit, Math.min(n, limit)))
const light = (rgb: number[]) => 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]
const hex = (rgb: number[]) =>
  '#' +
  rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')

function pigments({ mesh, pixel }: FaceScan, w: number, h: number) {
  const x = (i: number) => mesh[3 * i],
    y = (i: number) => mesh[3 * i + 1]
  function sample(points: number[][], radius: number, q = 0.5) {
    const colors: number[][] = []
    for (const [cx, cy] of points) {
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          const rgb = pixel(cx + (i * radius * w) / 2, cy + (j * radius * w) / 2)
          if (rgb) colors.push(rgb)
        }
    }
    return colors.sort((a, b) => light(a) - light(b))[Math.floor(colors.length * q)] as
      | number[]
      | undefined
  }
  const location = (dx: number, dy: number) => [x(10) + dx * w, y(10) + dy * h]
  const skin = sample(
    [50, 280, 101, 330, 151].map((i) => [x(i), y(i)]),
    0.036,
    0.56,
  ) ?? [219, 159, 121]
  const pupils = sample(
    [
      [33, 133],
      [362, 263],
    ].map(([a, b]) => [(x(a) + x(b)) / 2, (y(a) + y(b)) / 2]),
    0.026,
    0.36,
  ) ?? [50, 35, 31]
  // Use robust patches rather than a single pixel of shadow or catchlight.
  const crown = sample(
    [-0.23, -0.14, 0.14, 0.23].flatMap((dx) => [-0.13, -0.17].map((dy) => location(dx, dy))),
    0.036,
    0.35,
  )
  const hair = crown ??
    sample(
      [70, 300, 105, 334].map((i) => [x(i), y(i)]),
      0.025,
      0.21,
    ) ?? [62, 41, 34]
  function covered(dx: number, dy: number) {
    const rgb = sample([location(dx, dy)], 0.034)
    if (!rgb) return false
    const difference = Math.hypot(...rgb.map((v, i) => v - hair[i]))
    return difference < 58 && (light(rgb) < light(skin) * 0.77 || difference < 34)
  }
  const sides = (dy: number) => [-0.61, -0.53, 0.53, 0.61].filter((dx) => covered(dx, dy)).length
  const aroundJaw = sides(0.72) + sides(0.9) >= 3
  const length = aroundJaw ? (sides(1.04) + sides(1.16) >= 3 ? 'long' : 'bob') : 'short'
  const bangs = [-0.2, 0, 0.2].filter((dx) => covered(dx, 0.15)).length
  return {
    // Keep some warmth in the shadows under the showroom lights.
    skin: hex(skin.map((c, i) => c * 1.04 + [6, 5, 2][i])),
    iris: hex(pupils.map((c) => Math.min(128, c * 0.91 + 4))),
    hairColor: hex(hair.map((c) => c * 0.97 + 5)),
    hair: length,
    fringe: bangs >= 2 ? 'straight' : bangs ? 'side' : aroundJaw ? 'split' : 'none',
  } as const
}

// Ratios are measured in the roll-corrected face crop. Neutral points and
// gains are art-direction choices for the small stylised head. Damp small
// bilateral differences to avoid baking in camera yaw or a passing blink.
export function fit(scan: FaceScan): PortraitFit {
  const { mesh } = scan
  const x = (i: number) => mesh[3 * i],
    y = (i: number) => mesh[3 * i + 1]
  const d = (a: number, b: number) => Math.hypot(x(a) - x(b), y(a) - y(b))
  const w = x(454) - x(234),
    h = y(152) - y(10)
  const jaw = d(172, 397) / w,
    chin = d(136, 365) / w
  const ratio = h / w
  const sides = [
    { outer: 33, inner: 133, top: 159, bottom: 145, start: 107, arch: 105, end: 70 },
    { outer: 263, inner: 362, top: 386, bottom: 374, start: 336, arch: 334, end: 300 },
  ].map(({ outer, inner, top, bottom, start, arch, end }) => ({
    span: d(outer, inner) / w,
    gap: d(top, bottom) / w,
    center: (x(outer) + x(inner)) / 2,
    level: ((y(top) + y(bottom)) / 2 - y(10)) / h,
    tilt: (y(inner) - y(outer)) / w,
    lift: (y(top) - y(arch)) / h,
    brow: d(start, end) / w,
    slope: (y(start) - y(end)) / w,
    arch: ((y(start) + y(end)) / 2 - y(arch)) / w,
  }))
  const [left, right] = sides
  const mean = (k: keyof typeof left) => (left[k] + right[k]) / 2
  const spacing = (right.center - left.center) / w
  let sculpt: Sculpt | undefined
  function adjust(feature: Feature, patch: Adjustment, side: 'left' | 'right' | 'both' = 'both') {
    const scaled: Adjustment = {}
    for (const [key, v] of Object.entries(patch)) scaled[key as keyof Adjustment] = clamp(v, 60)
    sculpt = revise(sculpt, feature, side, scaled)
  }
  sides.forEach((s, i) => {
    const side = i ? 'right' : 'left'
    const avg = (k: keyof typeof s) => 0.65 * mean(k) + 0.35 * s[k]
    adjust(
      'eye',
      {
        size: (avg('span') - 0.21) * 800 + (avg('gap') - 0.071) * 440,
        height: (avg('gap') - 0.074) * 1200,
        width: (avg('span') - 0.21) * 540,
        x: (spacing - 0.46) * 680,
        y: (0.358 - avg('level')) * 515,
        tilt: (avg('tilt') - 0.012) * 730,
        shape: (avg('gap') - 0.077) * 720,
      },
      side,
    )
    adjust(
      'brow',
      {
        width: (avg('brow') - 0.315) * 530,
        shape: (avg('arch') - 0.038) * 1000,
        x: (spacing - 0.46) * 480,
        y: (avg('lift') - 0.09) * 550 + (0.358 - avg('level')) * 310,
        tilt: (avg('slope') + 0.036) * 610,
      },
      side,
    )
  })
  const nose = d(98, 327) / w,
    noseLength = d(168, 2) / h
  adjust('nose', {
    width: (nose - 0.265) * 660,
    height: (noseLength - 0.29) * 660,
    shape: ((mesh[168 * 3 + 2] - mesh[5]) / w - 0.14) * 690,
    y: (0.59 - (y(2) - y(10)) / h) * 410,
  })
  const open = d(13, 14) / w,
    smile = (y(13) + y(14) - y(61) - y(291)) / (2 * w)
  const mouth = open > 0.047 ? 'laugh' : smile > 0.018 ? 'smile' : 'calm'
  adjust('mouth', {
    width: (d(61, 291) / w - 0.415) * 485,
    height: (d(0, 17) / w - open - 0.107) * 540,
    y: (0.733 - ((y(13) + y(14)) / 2 - y(10)) / h) * 520,
    shape: (smile - (mouth === 'laugh' ? 0.025 : mouth === 'smile' ? 0.036 : 0)) * 620,
  })
  return {
    ...pigments(scan, w, h),
    face: chin > 0.71 && jaw > 0.81 ? 'square' : ratio > 1.23 || chin < 0.665 ? 'oval' : 'round',
    width: 100 + clamp((1.214 - ratio) * 76 + (jaw - 0.805) * 40, 13),
    // In the showroom the round preset has shorter lids and no upper lashes.
    eyes: mean('gap') / mean('span') < 0.32 ? 'round' : 'oval',
    brows: mean('slope') > 0.01 ? 'tilt' : mean('arch') > 0.034 ? 'arc' : 'flat',
    nose: nose > 0.29 ? 'button' : nose < 0.235 ? 'soft' : 'dot',
    mouth,
    sculpt,
  }
}

export function compose(
  base: Appearance,
  fit: PortraitFit,
  strength: number,
  matchHair: boolean,
  keepAccessories: boolean,
): Appearance {
  const { hair, hairColor, fringe, width, sculpt, ...face } = fit
  const next: Appearance = {
    ...base,
    ...face,
    width: 100 + clamp(((width - 100) * strength) / 100, 15),
  }
  delete next.portrait
  if (matchHair) Object.assign(next, { hair, hairColor, fringe })
  if (!keepAccessories) Object.assign(next, { glasses: 'none', headwear: 'none', earrings: 'none' })
  const tuned: Sculpt = {}
  for (const [part, edits] of Object.entries(sculpt ?? {})) {
    const values: Adjustment = {}
    for (const [axis, n] of Object.entries(edits)) {
      const v = clamp((n * strength) / 100, 85)
      if (v) values[axis as keyof Adjustment] = v
    }
    if (Object.keys(values).length) tuned[part as keyof Sculpt] = values
  }
  // These landmarks do not cover the ears. Keep any hand-authored edits.
  if (base.sculpt?.earL) tuned.earL = base.sculpt.earL
  if (base.sculpt?.earR) tuned.earR = base.sculpt.earR
  if (Object.keys(tuned).length) next.sculpt = tuned
  else delete next.sculpt
  return next
}
