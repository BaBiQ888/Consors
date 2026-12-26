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

export function appearanceFor(look: number): Appearance {
  const bun = look === 0 || look === 3
  return {
    face: 'round',
    width: 100,
    height: 100,
    build: 100,
    head: 100,
    hair: bun ? 'bun' : look === 4 ? 'pony' : 'short',
    fringe: 'side',
    eyes: 'oval',
    brows: 'arc',
    nose: 'dot',
    mouth: look === 1 ? 'laugh' : 'smile',
    glasses: look === 1 || look === 3 ? 'round' : 'none',
    headwear: look === 0 ? 'bow' : look === 2 ? 'headset' : look === 5 ? 'cap' : 'none',
    earrings: bun || look === 4 ? 'stud' : 'none',
    top: look === 1 ? 'jacket' : look === 2 || look === 5 ? 'hoodie' : 'knit',
    bottom: 'pants',
    shoes: 'trainers',
    skin: '#ffc198',
    iris: '#2b1a1a',
    hairColor:
      ['#61392b', '#392424', '#302326', '#432724', '#493025', '#48271e'][look] ?? '#61392b',
    topColor: ['#f1d5ab', '#445d4a', '#3d604f', '#f0cc95', '#d68a2d', '#f1cd8c'][look] ?? '#f1d5ab',
    bottomColor: '#665049',
    shoeColor: '#fff1d6',
    accent: look === 2 ? '#f1e5cb' : look === 5 ? '#d97437' : '#cd5c35',
  }
}
