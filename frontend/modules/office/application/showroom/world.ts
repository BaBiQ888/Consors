import { pivot, position } from '../amenities'
import {
  amenities,
  bounds,
  fixtures,
  angle,
  type Fixture,
} from '../../../../../shared/domain/office/floor'
import type { Layout } from '../../../../../shared/domain/office/layout'
import * as T from 'three'
import type { Item } from '../../../../../shared/domain/office/model'
import { box, flatten, group } from '../../../../demos/fixtures'
import { sanitary, washroom } from '../wing'
import { shade } from '../shade'
import { furnishing } from '../art'
import type { Studio } from './geometry'
import { windowBay } from './atelier'
import {
  catalogue,
  fittings,
  layer,
  suites,
  type Fitting,
  type Suite,
} from '../../../../../shared/domain/office/fittings'

// The placement origin is the centre of the editable footprint. The seat is
// 61 cm behind it in the same local space used by offset() and seatPoint().
export function assemble(studio: Studio, parent: T.Object3D) {
  return (name: string, x: number, z: number, y = 0, angle = 0, size = 1) => {
    const part = studio.part(name)
    part.position.set(x, y, z)
    part.rotation.y = angle
    part.scale.setScalar(size)
    parent.add(part)
    return part
  }
}
export function furniture(studio: Studio, item: Item) {
  if (item.kind === 'stool') return furnishing(item)
  const root = new T.Group()
  const put = assemble(studio, root)
  if (item.kind === 'desk') {
    const style = Number(item.id.slice(1)) % 6
    put('worktop', 0, 0.41)
    put('drawer', 0.862, 0.415)
    put(
      'display',
      style % 2 ? -0.27 : -0.128,
      0.747,
      0.971,
      Math.PI - (style % 2 ? 0.23 : 0.1),
      0.94,
    )
    put('keyboard', 0, 0.164, 0.976, Math.PI, 0.99)
    put(style % 2 ? 'mug' : 'clayCup', 0.653, 0.072, 0.97, 1.36, 0.91)
    put('paper', -0.838, 0.089, 0.976, 0.08, 0.76)
    put(style % 2 ? 'succulent' : 'reading', -0.99, 0.722, 0.97, 0, style % 2 ? 0.485 : 1.19)
    put(style % 2 ? 'reading' : 'succulent', 0.94, 0.723, 0.97, Math.PI, style % 2 ? 1.2 : 0.51)
    const chair = put('chair' + style, 0, -0.61)
    chair.name = 'swivel'
    shade(root, 0, 0.35, 3.61, 1.94)
    shade(root, 0.89, 0.462, 1.55, 1.45)
    shade(root, 0, -0.61, 1.39, 1.41)
  } else {
    const dims = {
      plant: [1.1, 1.24, 1.1],
      lamp: [1, 1, 1],
      sofa: [0.64, 0.82, 0.72],
      shelf: [0.738, 1, 0.76],
    }[item.kind]
    put(item.kind, 0, 0).scale.set(dims[0], dims[1], dims[2])
    shade(
      root,
      0,
      0,
      item.kind === 'sofa' ? 3.4 : item.kind === 'shelf' ? 2.31 : 1.57,
      item.kind === 'sofa' ? 1.75 : 1.38,
    )
  }
  return root
}

// West glazing from end - depth to end on the plane x: the city backdrop
// per 11 m pane, the arched frames per bay of about 1.83 m, so the arches keep
// their proportion on any depth.
export function glaze(studio: Studio, parent: T.Object3D, x: number, end: number, depth: number) {
  const put = assemble(studio, parent)
  const panes = Math.max(1, Math.round(depth / 11))
  for (let i = 1; i <= panes; i++) put('sky', x, end - depth + (i * depth) / panes).scale.z = depth / (11 * panes)
  const bays = Math.max(1, Math.round(depth / windowBay))
  for (let i = 1; i <= bays; i++)
    put('windows', x, end - depth + (i * depth) / bays).scale.z = depth / (bays * windowBay)
}

// Tile the floor in bays; the terrazzo itself is drawn in world coordinates.
export function slab(studio: Studio, parent: T.Group, x: number, z: number, w: number, d: number) {
  const put = assemble(studio, parent)
  for (const name of ['base', 'floor']) {
    const m = put(name, x, z + (d * 11) / (11 + 44 / 37))
    m.scale.set(w / 11.6, 1, d / (11 + 44 / 37))
  }
}

function model(studio: Studio, room: Suite, q: Fitting, chair: number) {
  const root = new T.Group(),
    k = q.kind
  const y = room === 'meeting' ? 0.145 : room === 'ceo' ? 0.047 : 0
  const put = assemble(studio, root)
  root.position.set(q.x, y, q.z)
  root.rotation.y = angle(q)
  root.name = 'fitting-' + q.id
  const [, w, d] = catalogue[k]
  switch (k) {
    case 'screen':
    case 'vanity':
    case 'wc':
      sanitary(root, k)
      break
    case 'conference':
    case 'square':
      put('conference', 0, 0).scale.set(
        k === 'square' ? 0.61 : 1.121,
        1,
        k === 'square' ? 0.66 : 0.756,
      )
      break
    case 'chair':
      put('chair' + (1 + (chair % 4)), 0, 0)
      break
    case 'swivel':
      put('chair0', 0, 0)
      break
    case 'art':
    case 'print':
      put('print', 0, 0, k === 'art' ? 2.51 : 3.507, 0, k === 'art' ? 1.342 : 0.582)
      break
    case 'board':
      put('board', 0, 0, 1.975)
      if (q.z > -1.43 || q.rotation) {
        for (const x of [-1.22, 1.22]) {
          box(root, '#886145', x, 0.66, 0, 0.055, 1.32, 0.05)
          box(root, '#886145', x, 0.041, 0, 0.17, 0.082, 0.34)
        }
      }
      break
    case 'executive':
      put(k, 0, -0.938, 0, 0, 1.14)
      break
    case 'side':
      put('teaTable', 0, 0, 0, 0, 0.942)
      break
    case 'palm':
      put(k, 0, 0, 0, 0, 0.85)
      break
    case 'fern':
      put(k, 0, 0, 0, 0, room === 'ceo' ? 1.3 : 1.12)
      break
    case 'plant':
      put(k, 0, 0, 0, 0, room === 'tea' ? 1.27 : 1)
      break
    case 'sofa':
    case 'shelf':
      put(k, 0, 0, 0, 0, 0.964)
      break
    default:
      put(k, 0, 0)
  }
  if (layer(k) === '地面') shade(root, 0, 0, w * 1.5 + 0.2, d * 1.43 + 0.2)
  return root
}

export function interior(studio: Studio) {
  const root = new T.Group()
  const shell = group(root)
  const wing = group(root)
  const south = group(root)
  const units = new Map<Fixture, T.Group>()
  function section(f: Fixture) {
    const content = new T.Group()
    units.set(f, pivot(root, f, content))
    return content
  }
  const meeting = section('meeting')
  let put = assemble(studio, meeting)
  for (const name of ['meeting', 'meetingFront', 'glass'])
    put(name, -7.56, 1.74).scale.set(0.98, 0.864, 0.65)
  const tea = section('tea'),
    lounge = section('lounge')
  assemble(studio, lounge)('rug', -5.18, 2.362, 0, 0, 0.927)
  const executive = section('ceo')
  assemble(studio, executive)('rug', 10.313, -3.195).scale.set(1.311, 0.78, 0.93)
  const wash = section('wash')
  washroom(wash, group(wash), true)
  flatten(wash)
  const rooms = {
    meeting,
    tea,
    wash,
    lounge,
    ceo: executive,
    books: section('books'),
    archive: section('archive'),
    lamp: section('lamp'),
  }
  const contents = new Map<Suite, T.Group>()
  for (const f of suites) contents.set(f, group(rooms[f], fixtures[f].x, 0, fixtures[f].z))
  function decorate(p?: Layout) {
    for (const [f, parent] of contents) {
      const list = fittings(f, p),
        key = JSON.stringify(list)
      if (parent.userData.layout === key) continue
      parent.userData.layout = key
      parent.clear()
      let n = 0
      for (const q of list) {
        const item = model(studio, f, q, q.kind === 'chair' ? n++ : 0)
        if (
          q.kind === 'rack' &&
          list.some((v) => v.kind === 'fridge' && Math.abs(v.x - q.x) < 2.23)
        )
          item.position.y += 0.29
        parent.add(item)
      }
    }
  }
  const table = section('table')
  put = assemble(studio, table)
  put('teaTable', -4.437, 2.218, 0.049, 0, 0.942)
  const cat = section('cat')
  shade(cat, -4.23, 4.02, 1.44, 1.41)
  put = assemble(studio, section('dog'))
  put('rug', 4.46, 3.153, 0, 0, 0.88)
  put('ball', 4.895, 3.642, 0.21)
  shade(table, -4.44, 2.23, 1.8, 1.47, 0.068)

  const fittingsGroup = group(wing)
  for (const [z, d] of [
    [-2.7, 5.6],
    [4, 3],
  ]) {
    box(fittingsGroup, '#2f5d5a', 7, 0.439, z, 0.15, 0.88, d)
    box(fittingsGroup, '#dcc29c', 7, 0.92, z, 0.21, 0.086, d, 0.018)
  }
  for (const z of [0.06, 2.54]) box(fittingsGroup, '#b9976d', 7, 1.33, z, 0.19, 2.66, 0.18, 0.026)
  box(fittingsGroup, '#dcc29c', 7, 2.68, 1.3, 0.26, 0.17, 2.76, 0.035)
  flatten(fittingsGroup)
  slab(studio, wing, 7, -5.5, 6, 11)
  assemble(studio, wing)('wall', 7, 5.5).scale.x = 6 / 11
  // Pantries, boards and artwork need support when pulled away from the perimeter.
  function backing(parent: T.Group, x: number, z: number, w: number, h: number) {
    const back = group(parent)
    box(back, '#ebe2d4', x, h / 2, z, w, h, 0.12, 0.048)
    box(back, '#b9976d', x, h, z, w + 0.03, 0.074, 0.16, 0.02)
    box(back, '#b9976d', x, 0.13, z + 0.075, w, 0.21, 0.062)
    flatten(back)
    return back
  }
  const backTea = backing(tea, 1.65, -5.453, 5.96, 4.19)
  const backMeeting = backing(meeting, -4.1, -5.35, 5.33, 4.14)
  const backCeo = backing(executive, 10.05, -5.459, 5.81, 3.96)
  let previous = ''
  function arrange(p?: Layout) {
    decorate(p)
    const b = bounds(p)
    for (const a of amenities(p)) position(units.get(a.facility)!, a)
    backTea.visible = !!(p?.placements?.tea || b.top !== -5.5)
    backMeeting.visible = !!(p?.placements?.meeting || b.top !== -5.5)
    backCeo.visible = !!p?.placements?.ceo
    const key = JSON.stringify(b)
    if (key === previous) return
    previous = key
    shell.clear()
    south.clear()
    wing.position.x = b.right - 7
    south.visible = !!p?.expanded
    const cols = Math.ceil(b.width / 14),
      w = b.width / cols
    for (let col = 0; col < cols; col++) {
      const x = b.left + col * w
      slab(studio, shell, x, -5.5, w, 11)
      if (b.top < -5.5) slab(studio, shell, x, b.top, w, -5.5 - b.top)
      if (b.bottom > 5.5) slab(studio, south, x, 5.5, w, b.bottom - 5.5)
      assemble(studio, shell)('wall', x, b.top + 11).scale.x = w / 11
    }
    glaze(studio, shell, b.left, b.top + b.depth, b.depth)
  }
  arrange()
  studio.scene.add(root)
  const front = meeting.getObjectByName('meetingFront')!
  return { root, south, wing, units, arrange, front }
}

export function companionModel(studio: Studio, dog: boolean) {
  const root = new T.Group()
  const body = studio.part(dog ? 'dog' : 'cat')
  body.scale.setScalar(dog ? 1.06 : 0.987)
  root.add(body)
  const y = dog ? -0.035 : -0.025
  shade(root, 0, 0, 1.56, 1.25, -0.015)
  function pose(t: number, happy: boolean, moving: boolean, resting: boolean) {
    body.position.y =
      y +
      (happy ? 0.135 * Math.abs(Math.sin(t * 7)) : moving ? 0.044 * Math.abs(Math.sin(t * 10)) : 0)
    body.rotation.z = happy ? 0.106 * Math.sin(9 * t) : moving ? 0.059 * Math.sin(t * 10) : 0
    body.rotation.x = resting ? 0.022 * Math.cos(t * 2) : 0
  }
  return { root, pose }
}
