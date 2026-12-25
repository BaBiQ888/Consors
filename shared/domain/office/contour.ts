// Dimensions of the stylised rig, in slider units. No image-space coordinates.
export const dimensions = ['bridge', 'tip', 'cheek', 'lip', 'chin', 'jaw', 'length'] as const
export type Dimension = (typeof dimensions)[number]
export type Contour = Record<Dimension, number> & { refined: boolean }
export const neutral: Contour = {
  refined: false,
  bridge: 0,
  tip: 0,
  cheek: 0,
  lip: 0,
  chin: 0,
  jaw: 0,
  length: 0,
}

export function validContour(value: unknown): value is Contour {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== dimensions.length + 1
  )
    return false
  const c = value as Record<string, unknown>
  return (
    Object.hasOwn(c, 'refined') &&
    typeof c.refined === 'boolean' &&
    dimensions.every((key) => {
      const n = c[key]
      return (
        Object.hasOwn(c, key) && typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= 100
      )
    })
  )
}
export function reviseContour(
  current: Contour | undefined,
  patch: Partial<Contour>,
): Contour | undefined {
  const next = { ...(current ?? neutral), ...patch }
  return next.refined || dimensions.some((key) => next[key] !== 0) ? next : undefined
}
