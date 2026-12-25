import { pivot, position } from '../amenities'
import { amenities, bounds, type Fixture } from '../../../../../shared/domain/office/floor'
import type { Layout } from '../../../../../shared/domain/office/layout'
import * as T from 'three'
import type { Item } from '../../../../../shared/domain/office/model'
import { box, flatten, group } from '../../../../demos/fixtures'
import { washroom } from '../wing'
import { shade } from '../shade'
import { furnishing } from '../art'
import type { Studio } from './geometry'
import { meetingSeats } from './routes'

// The placement origin is the centre of the editable footprint. The seat is
// 61 cm behind it in the same local space used by offset() and seatPoint().
function assemble(studio: Studio, parent: T.Object3D) {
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
    put('worktop', 0, 0.41).scale.set(0.602, 1, 0.735)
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

// Tile the original oak in bays to retain the plank scale on large floors.
function slab(studio: Studio, parent: T.Group, x: number, z: number, w: number, d: number) {
  const put = assemble(studio, parent)
  for (const name of ['base', 'floor']) {
    const m = put(name, x, z + (d * 11) / (11 + 44 / 37))
    m.scale.set(w / 11.6, 1, d / (11 + 44 / 37))
  }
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
  for (const name of ['meeting', 'glass']) put(name, -7.56, 1.74).scale.set(0.98, 0.864, 0.65)
  put('conference', -4.13, -3.78, 0.146).scale.set(1.121, 1, 0.756)
  put('board', -4.05, -5.25, 2.12)
  put('fern', -6.27, -4.69, 0.15, 0, 1.12)
  put('palm', -6.33, -2.98, 0.15, 0, 0.85)
  for (const [n, seat] of meetingSeats.entries()) {
    put('chair' + (n + 1), seat.x, seat.z, 0.145, seat.face)
    shade(meeting, seat.x, seat.z, 1.33, 1.18, 0.16)
  }
  shade(meeting, -4.12, -3.8, 4.9, 2.37, 0.156)

  const tea = section('tea')
  put = assemble(studio, tea)
  put('pantry', 1.27, -4.894)
  put('fridge', 3.964, -4.912)
  put('plant', -0.958, -4.89, 0, 0, 1.27)
  put('print', 4.046, -5.345, 3.507, 0, 0.582)
  shade(tea, 1.45, -4.907, 7.2, 1.95)
  put = assemble(studio, section('books'))
  put('books', 5.534, -5.02)
  put('palm', 6.665, -4.88)
  const archive = section('archive')
  put = assemble(studio, archive)
  put('shelf', 6.078, -2.904, 0, Math.PI / 2, 0.96)
  put('plant', 6.381, -3.626, 0, 0, 0.82)
  put('plant', 6.231, -0.927, 0, 0, 1.36)
  shade(archive, 6.34, -2.1, 1.72, 3.85)
  put = assemble(studio, section('lamp'))
  put('palm', 6.413, 3.568, 0, 0, 1.44)
  put('lamp', 6.089, 3.957)
  const lounge = section('lounge')
  put = assemble(studio, lounge)
  put('library', -6.46, -0.57, 0, Math.PI / 2)
  put('plant', -6.351, 0.568, 0, 0, 1.15)
  put('palm', -5.67, -1.114, 0, 0, 0.85)
  put('sofa', -6.074, 2.379, 0, Math.PI / 2, 0.964)
  put('lamp', -6.389, 4.41)
  put('fern', -5.811, 4.79, 0, 0, 1.12)
  put('rug', -5.18, 2.362, 0, 0, 0.927)
  const table = section('table')
  put = assemble(studio, table)
  put('teaTable', -4.437, 2.218, 0.049, 0, 0.942)
  const cat = section('cat')
  shade(cat, -4.23, 4.02, 1.44, 1.41)
  put = assemble(studio, section('dog'))
  put('rug', 4.46, 3.153, 0, 0, 0.88)
  put('ball', 4.895, 3.642, 0.21)
  shade(lounge, -6.06, 2.339, 2.26, 4.487, 0.063)
  shade(table, -4.44, 2.23, 1.8, 1.47, 0.068)

  const executive = section('ceo')
  const east = assemble(studio, executive)
  east('books', 7.982, -5.04)
  east('library', 12.194, -5.077)
  east('print', 10.03, -5.321, 2.554, 0, 1.342)
  east('fern', 7.865, -3.946, 0, 0, 1.3)
  east('executive', 10.333, -4.033, 0.045, 0, 1.14)
  east('chair0', 10.33, -4.053, 0.048)
  east('rug', 10.313, -3.195).scale.set(1.311, 0.78, 0.93)
  shade(executive, 10.31, -3.334, 4, 2.43, 0.066)
  const wash = section('wash')
  washroom(wash, group(wash))
  flatten(wash)
  const fittings = group(wing)
  for (const [z, d] of [
    [-2.7, 5.6],
    [4, 3],
  ]) {
    box(fittings, '#526858', 7, 0.439, z, 0.15, 0.88, d)
    box(fittings, '#E1A36B', 7, 0.92, z, 0.21, 0.086, d, 0.018)
  }
  for (const z of [0.06, 2.54]) box(fittings, '#805735', 7, 1.33, z, 0.19, 2.66, 0.18, 0.026)
  box(fittings, '#E1AC71', 7, 2.68, 1.3, 0.26, 0.17, 2.76, 0.035)
  flatten(fittings)
  slab(studio, wing, 7, -5.5, 6, 11)
  assemble(studio, wing)('wall', 7, 5.5).scale.x = 6 / 11
  wing.visible = false
  // Pantries, boards and artwork need support when pulled away from the perimeter.
  function backing(parent: T.Group, x: number, z: number, w: number, h: number) {
    const back = group(parent)
    box(back, '#E7C198', x, h / 2, z, w, h, 0.12, 0.048)
    box(back, '#B67643', x, h, z, w + 0.03, 0.074, 0.16, 0.02)
    box(back, '#B67643', x, 0.13, z + 0.075, w, 0.21, 0.062)
    flatten(back)
    return back
  }
  const backTea = backing(tea, 1.65, -5.453, 5.96, 4.19)
  const backMeeting = backing(meeting, -4.1, -5.35, 5.33, 4.14)
  const backCeo = backing(executive, 10.05, -5.459, 5.81, 3.96)
  let previous = ''
  function arrange(p?: Layout) {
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
    const panes = Math.round(b.depth / 11)
    for (let i = 0; i < panes; i++) {
      const z = b.top + ((i + 1) * b.depth) / panes
      for (const name of ['windows', 'sky'])
        assemble(studio, shell)(name, b.left, z).scale.z = b.depth / (11 * panes)
    }
  }
  arrange()
  studio.scene.add(root)
  return { root, south, wing, units, arrange }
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
