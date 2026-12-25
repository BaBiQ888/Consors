import type { Layout, Rect } from './layout'
import type { Point } from './model'
import type { Fixture } from './floor'

// Local metres relative to each facility centre. Keep wall pieces, lights and
// floor furniture on separate planes so a cabinet can go under its shelf.
export const catalogue = {
  conference: ['长会议桌', 3.1, 1.24],
  square: ['小会议桌', 1.72, 1.1],
  chair: ['会议椅', 0.78, 0.74],
  board: ['白板', 3.2, 0.14],
  coffee: ['咖啡机台', 1.1, 1.04],
  sink: ['水槽柜', 1.55, 1.04],
  prep: ['备餐柜', 1.19, 1.04],
  fridge: ['冰箱', 1.08, 1.08],
  rack: ['茶具架', 3.36, 0.4],
  pendant: ['吊灯', 0.5, 0.5],
  print: ['装饰画', 0.72, 0.08],
  fern: ['蕨盆栽', 0.68, 0.68],
  plant: ['小盆栽', 0.52, 0.52],
  palm: ['棕榈盆栽', 0.56, 0.56],
  lamp: ['落地灯', 0.64, 0.64],
  books: ['书柜', 1.2, 0.72],
  library: ['高书架', 1.7, 0.78],
  shelf: ['档案架', 1.96, 0.74],
  sofa: ['长沙发', 3.32, 1.28],
  side: ['圆茶几', 1.2, 1.2],
  executive: ['办公桌', 2.82, 1.1],
  swivel: ['转椅', 0.8, 0.74],
  art: ['风景画', 1.68, 0.1],
  vanity: ['洗手台', 1.95, 1.05],
  wc: ['坐便器', 1.1, 1.61],
  screen: ['隔板', 0.23, 2.97],
} as const
export type Kind = keyof typeof catalogue
export type Fitting = Point & { id: string; kind: Kind; rotation: number }
const plants = ['plant', 'palm', 'fern', 'lamp'] as const
export const choices = {
  meeting: ['conference', 'square', 'chair', 'board', ...plants],
  tea: ['coffee', 'sink', 'prep', 'fridge', 'rack', 'pendant', 'print', ...plants],
  lounge: ['sofa', 'side', 'library', 'books', ...plants],
  archive: ['shelf', 'books', ...plants],
  books: ['books', 'library', ...plants],
  lamp: plants,
  wash: ['vanity', 'wc', 'screen', 'plant', 'fern'],
  ceo: ['executive', 'swivel', 'art', 'books', 'library', 'side', 'sofa', ...plants],
} as const satisfies Partial<Record<Fixture, readonly Kind[]>>
export type Suite = keyof typeof choices
export const suites = Object.keys(choices) as Suite[]
export function editable(f: Fixture): f is Suite {
  return Object.hasOwn(choices, f)
}
export type Interiors = Partial<Record<Suite, Fitting[]>>
function set(...parts: [Kind, number, number, number?][]): Fitting[] {
  return parts.map(([kind, x, z, rotation = 0], i) => ({ id: 'p' + (i + 1), kind, x, z, rotation }))
}
const originals: Record<Suite, Fitting[]> = {
  meeting: set(
    ['conference', -0.03, -0.03],
    ['chair', -1.03, -1.06],
    ['chair', 0.97, -1.06],
    ['chair', -1.03, 0.98, 2],
    ['chair', 0.97, 0.98, 2],
    ['board', 0.05, -1.5],
    ['fern', -2.17, -0.94],
    ['palm', -2.23, 0.77],
  ),
  tea: set(
    ['coffee', -0.56, -0.074],
    ['prep', -1.705, -0.074],
    ['sink', 0.765, -0.074],
    ['fridge', 2.314, -0.092],
    ['plant', -2.608, -0.07],
    ['rack', -0.64, -0.44],
    ['pendant', -1.59, -0.014],
    ['pendant', 0.34, -0.014],
    ['print', 2.396, -0.525],
  ),
  lounge: set(
    ['sofa', 0.046, 0.779, 3],
    ['library', -0.34, -2.29, 3],
    ['plant', -0.231, -1.16],
    ['palm', 0.45, -2.714],
    ['lamp', -0.39, 2.81],
    ['fern', 0.32, 2.98],
  ),
  archive: set(['shelf', -0.142, -0.71, 3], ['plant', 0.17, 0.59], ['plant', 0.011, 1.123]),
  books: set(['books', -0.286, -0.2], ['palm', 0.845, -0.06]),
  wash: set(
    ['vanity', -1, -2.1],
    ['wc', 1.07, -1.49],
    ['screen', 0.17, -1.2],
    ['fern', 1.33, 2.21],
  ),
  lamp: set(['palm', 0.28, -0.3], ['lamp', -0.29, 0.34]),
  ceo: set(
    ['executive', 0.283, -0.048],
    ['swivel', 0.28, -1.103],
    ['books', -2.068, -2.09],
    ['library', 2.06, -2.127],
    ['art', -0.02, -2.371],
    ['fern', -2.185, -0.996],
  ),
}
export const sixSeats = [
  ...originals.meeting,
  ...set(['chair', -0.03, -1.06], ['chair', -0.03, 0.98, 2]).map((q) => ({
    ...q,
    id: 'extra' + q.id,
  })),
]
export const conversation = set(
  ['square', -0.45, 0, 1],
  ['chair', -1.5, -0.56, 3],
  ['chair', -1.5, 0.56, 3],
  ['chair', 0.6, -0.56, 1],
  ['chair', 0.6, 0.56, 1],
  ['board', -0.18, -1.5],
  ['fern', -2.26, -1.16],
  ['palm', -2.25, 1.16],
  ['lamp', 2, -1.12],
)
export function fittings(f: Suite, p?: Layout) {
  return p?.interiors?.[f] ?? originals[f]
}
export function furnish(p: Layout, f: Suite, list: Fitting[]): Layout {
  const interiors = { ...p.interiors }
  if (JSON.stringify(list) === JSON.stringify(originals[f])) delete interiors[f]
  else interiors[f] = list
  const next: Layout = { ...p, interiors }
  if (!Object.keys(interiors).length) delete next.interiors
  return next
}
export function layer(k: Kind) {
  if (k === 'pendant') return '灯具'
  if (k === 'board' || k === 'print' || k === 'rack' || k === 'art') return '墙面'
  return '地面'
}
export function size(q: Fitting): Rect {
  const [, w, d] = catalogue[q.kind]
  return { x: q.x, z: q.z, ...(q.rotation % 2 ? { w: d, d: w } : { w, d }) }
}
export function validInteriors(data: Interiors) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  return Object.entries(data).every(([k, list]) => {
    if (!Object.hasOwn(choices, k) || !Array.isArray(list) || list.length > 32) return false
    const ids = new Set<string>()
    for (const q of list) {
      if (
        !q ||
        typeof q.id !== 'string' ||
        !/^[a-zA-Z0-9]{1,64}$/.test(q.id) ||
        ids.has(q.id) ||
        !(choices[k as Suite] as readonly Kind[]).includes(q.kind) ||
        ![0, 1, 2, 3].includes(q.rotation) ||
        !Number.isFinite(q.x) ||
        !Number.isFinite(q.z)
      )
        return false
      ids.add(q.id)
    }
    return true
  })
}
