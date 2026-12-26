import type { PortraitFit } from './fit'
import type { Feature } from '../../../../../shared/domain/office/face'

export const columns = 73,
  rows = 89,
  textureWidth = 384,
  textureHeight = 448
export type Target = { feature: Feature; sign: number; x: number; y: number; z: number }
export type Surface = {
  id: string
  fit: PortraitFit
  targets: Target[]
  // Rest pose in head-local units. No source photograph, metadata or detector output.
  profiles?: Float32Array
  points: Float32Array
  pixels: Uint8Array
  locks: { part: number; volume: number; wave: number; lift: number; glint: number }
}
export const clamp = (v: number, min = 0, max = 1) => Math.max(min, Math.min(max, v))
export const smooth = (x: number) => {
  const n = clamp(x)
  return n * n * (3 - 2 * n)
}
export const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
