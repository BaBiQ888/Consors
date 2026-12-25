// Sides are defined as seen in a front view, independent of camera rotation.
export const features = ['eye', 'brow', 'nose', 'mouth', 'ear'] as const
export type Feature = (typeof features)[number]
export type Side = 'both' | 'left' | 'right'
export type Part = 'eyeL' | 'eyeR' | 'browL' | 'browR' | 'nose' | 'mouth' | 'earL' | 'earR'
export const axes = ['size', 'width', 'height', 'x', 'y', 'tilt', 'shape'] as const
export type Axis = (typeof axes)[number]
export type Adjustment = Partial<Record<Axis, number>>
export type Sculpt = Partial<Record<Part, Adjustment>>
export const paired = (feature: Feature) => feature !== 'nose' && feature !== 'mouth'
export function part(feature: Feature, sign: number): Part {
  if (feature === 'nose' || feature === 'mouth') return feature
  return sign < 0 ? `${feature}L` : `${feature}R`
}
const slots = features.flatMap((f) => (paired(f) ? [part(f, -1), part(f, 1)] : [part(f, 0)]))
const record = (v: unknown): v is Record<string, unknown> =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.prototype.toString.call(v) === '[object Object]'
export function validSculpt(s: unknown): s is Sculpt {
  return (
    record(s) &&
    Object.entries(s).every(
      ([key, adjustment]) =>
        slots.some((slot) => slot === key) &&
        record(adjustment) &&
        Object.entries(adjustment).every(
          ([axis, n]) =>
            axes.some((k) => k === axis) &&
            typeof n === 'number' &&
            Number.isInteger(n) &&
            Math.abs(n) <= 100,
        ),
    )
  )
}

// Setting a slider in linked mode changes only that axis on both sides.
// Removing zero entries also returns a neutral edit to the original save format.
export function revise(
  current: Sculpt | undefined,
  feature: Feature,
  side: Side,
  patch?: Adjustment,
): Sculpt | undefined {
  const next = { ...current }
  const targets = paired(feature) && side === 'both' ? [-1, 1] : [side === 'left' ? -1 : 1]
  for (const sign of targets) {
    const id = part(feature, sign)
    const values: Adjustment = patch ? { ...next[id], ...patch } : {}
    for (const axis of axes) {
      const n = values[axis]
      if (n !== undefined) values[axis] = Math.max(-100, Math.min(100, Math.round(n)))
      if (!values[axis]) delete values[axis]
    }
    if (Object.keys(values).length) next[id] = values
    else delete next[id]
  }
  return Object.keys(next).length ? next : undefined
}
