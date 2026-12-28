import { validContour, type Contour } from './contour'
import { validSculpt, type Sculpt } from './face'
// The save file contains only selections. Geometry and preview controls stay local.
export const variants = {
  face: ['round', 'oval', 'square'],
  hair: ['short', 'bob', 'long', 'curly', 'pony', 'bun'],
  fringe: ['side', 'straight', 'split', 'none'],
  eyes: ['oval', 'round', 'happy'],
  brows: ['arc', 'flat', 'tilt'],
  nose: ['dot', 'button', 'soft'],
  mouth: ['smile', 'laugh', 'calm'],
  glasses: ['none', 'round', 'square'],
  headwear: ['none', 'cap', 'headset', 'bow'],
  earrings: ['none', 'stud', 'pearl'],
  top: ['knit', 'shirt', 'jacket', 'hoodie'],
  bottom: ['pants', 'skirt'],
  shoes: ['trainers', 'loafers'],
} as const
export const proportions = { width: 15, height: 10, build: 15, head: 10 }
export const pigments = [
  'skin',
  'iris',
  'hairColor',
  'topColor',
  'bottomColor',
  'shoeColor',
  'accent',
] as const
export type Appearance = {
  [K in keyof typeof variants]: (typeof variants)[K][number]
} & Record<keyof typeof proportions, number> &
  Record<(typeof pigments)[number], string> & {
    sculpt?: Sculpt
    contour?: Contour
    portrait?: string
    voice?: number
    voiceprint?: string
    bodyStyle?: 'natural' | 'classic'
  }

const count = Object.keys(variants).length + Object.keys(proportions).length + pigments.length
export function validAppearance(value: unknown): value is Appearance {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !==
      count +
        Number(Object.hasOwn(value, 'voice')) +
        Number(Object.hasOwn(value, 'voiceprint')) +
        Number(Object.hasOwn(value, 'bodyStyle')) +
        Number(Object.hasOwn(value, 'portrait')) +
        Number(Object.hasOwn(value, 'sculpt')) +
        Number(Object.hasOwn(value, 'contour'))
  )
    return false
  const a = value as Record<string, unknown>
  return (
    (!Object.hasOwn(a, 'voiceprint') ||
      (typeof a.voiceprint === 'string' && /^[a-f0-9]{32}$/.test(a.voiceprint))) &&
    (!Object.hasOwn(a, 'voice') ||
      (typeof a.voice === 'number' && Number.isInteger(a.voice) && a.voice >= 0 && a.voice < 8)) &&
    (!Object.hasOwn(a, 'bodyStyle') || a.bodyStyle === 'classic' || a.bodyStyle === 'natural') &&
    (!Object.hasOwn(a, 'portrait') ||
      (typeof a.portrait === 'string' && /^[a-f0-9]{32}$/.test(a.portrait))) &&
    (!Object.hasOwn(a, 'contour') || validContour(a.contour)) &&
    (!Object.hasOwn(a, 'sculpt') || validSculpt(a.sculpt)) &&
    Object.entries(variants).every(
      ([key, choices]) => Object.hasOwn(a, key) && (choices as readonly unknown[]).includes(a[key]),
    ) &&
    Object.entries(proportions).every(([key, limit]) => {
      const v = a[key]
      return (
        Object.hasOwn(a, key) &&
        typeof v === 'number' &&
        Number.isInteger(v) &&
        Math.abs(v - 100) <= limit
      )
    }) &&
    pigments.every(
      (key) =>
        Object.hasOwn(a, key) && typeof a[key] === 'string' && /^#[0-9a-f]{6}$/i.test(a[key]),
    )
  )
}

// The six default figures. Staff without a saved look render exactly these,
// and the editor starts from the same values, so opening it changes nothing.
const defaults = [
  { hair: 'bun', fringe: 'side', mouth: 'smile', glasses: 'none', headwear: 'none', earrings: 'stud', top: 'knit', bottom: 'pants', shoes: 'trainers', eyes: 'oval', brows: 'arc', skin: '#f6c7a3', hairColor: '#6a3a2a', topColor: '#efe2cc', bottomColor: '#38414f', shoeColor: '#f4ede2', accent: '#c8643b' },
  { hair: 'short', fringe: 'straight', mouth: 'calm', glasses: 'round', headwear: 'none', earrings: 'none', top: 'shirt', bottom: 'pants', shoes: 'loafers', eyes: 'oval', brows: 'arc', skin: '#eab48e', hairColor: '#29212a', topColor: '#cfdccb', bottomColor: '#4a4644', shoeColor: '#5a3c2e', accent: '#2f5d5a' },
  { hair: 'long', fringe: 'split', mouth: 'smile', glasses: 'none', headwear: 'headset', earrings: 'none', top: 'hoodie', bottom: 'pants', shoes: 'trainers', eyes: 'round', brows: 'arc', skin: '#f3c09c', hairColor: '#3d2822', topColor: '#2f5d5a', bottomColor: '#cdb79a', shoeColor: '#f4ede2', accent: '#d9a441' },
  { hair: 'pony', fringe: 'side', mouth: 'laugh', glasses: 'none', headwear: 'none', earrings: 'pearl', top: 'jacket', bottom: 'skirt', shoes: 'loafers', eyes: 'oval', brows: 'arc', skin: '#d9a07a', hairColor: '#7d3f27', topColor: '#d39b45', bottomColor: '#3a3532', shoeColor: '#3a2a24', accent: '#7e9b84' },
  { hair: 'curly', fringe: 'none', mouth: 'smile', glasses: 'square', headwear: 'none', earrings: 'none', top: 'jacket', bottom: 'pants', shoes: 'trainers', eyes: 'oval', brows: 'flat', skin: '#c98d68', hairColor: '#231b1d', topColor: '#33415a', bottomColor: '#b9a68c', shoeColor: '#efe8dc', accent: '#c8643b' },
  { hair: 'bob', fringe: 'straight', mouth: 'smile', glasses: 'none', headwear: 'cap', earrings: 'none', top: 'knit', bottom: 'pants', shoes: 'trainers', eyes: 'round', brows: 'arc', skin: '#f7cdb0', hairColor: '#8a6a52', topColor: '#8fa88f', bottomColor: '#3e4a56', shoeColor: '#f4ede2', accent: '#c8643b' },
] as const

export function appearanceFor(look: number): Appearance {
  return {
    face: 'round',
    width: 100,
    height: 100,
    build: 100,
    head: 100,
    nose: 'dot',
    iris: '#3b2620',
    ...defaults[((look % 6) + 6) % 6],
  }
}
