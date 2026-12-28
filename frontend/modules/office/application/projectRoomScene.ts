import * as T from 'three'
import type { Company } from '../../../../shared/domain/office/model'
import type { ProjectRoom } from '../../../../shared/domain/office/projectRooms'
import { ball, box, chair, cyl, flatten, group } from '../../../demos/fixtures'
import { free, furnishing, person } from './art'
import { EmployeeFigure } from './showroom/actor'
import type { Studio } from './showroom/geometry'
import { assemble, furniture, slab } from './showroom/world'
import { simpleFitting } from './simpleFitting'
import { shade } from './shade'
import { bayDepth, bayWidth, roomSeats, type Bay, type FloorView, type MeetingPlan } from './meetingPlan'

const paints = {
  oak: ['#efe2cc', '#b9976d', '#dcc29c'],
  mint: ['#d4e5d5', '#487866', '#9dc8a3'],
  sea: ['#d3e5ec', '#306485', '#91c6d6'],
  rose: ['#f5dcd3', '#9c5144', '#e3957e'],
}
// Bronze, like the arched windows of the office (atelier.ts).
const beam = '#3b3833'
const half = bayWidth / 2, deep = bayDepth / 2

function building(plan: MeetingPlan, studio?: Studio) {
  const root = new T.Group()
  const { width, depth, columns, rows } = plan
  const side = -width / 2, back = -depth / 2
  const frame = group(root)
  if (studio) {
    const put = assemble(studio, root)
    for (let col = 0; col < columns; col++) {
      const x = side + col * bayWidth
      for (let row = 0; row < rows; row++)
        slab(studio, root, x, back + row * depth / rows, bayWidth, depth / rows)
      put('wall', x, back + 11).scale.x = bayWidth / 11
    }
    for (let i = 1; i <= rows; i++) for (const part of ['windows', 'sky'])
      put(part, side, back + i * depth / rows).scale.z = depth / rows / 11
  } else {
    box(frame, '#dcc29c', 0, -0.13, 0, width, 0.25, depth)
    box(frame, '#ffe3be', 0, 1.9, back, width, 3.8, 0.14)
    box(frame, '#dae7e4', side, 1.9, 0, 0.12, 3.8, depth)
    for (let i = 0; i <= rows * 5; i++)
      box(frame, beam, side + 0.07, 1.9, back + depth * i / (rows * 5), 0.12, 3.8, 0.09)
    box(frame, beam, side + 0.07, 2.7, 0, 0.11, 0.09, depth)
  }
  for (let i = 0; i < rows; i++) {
    const z = plan.bays[i * columns].z + deep + 0.82
    box(frame, '#b9976d', 0, 0.02, z + 0.61, width - 0.45, 0.01, 0.045)
    box(frame, '#efe2cc', 0, 0.02, z + 0.53, width - 0.45, 0.01, 0.054)
  }
  flatten(frame)
  return root
}

// Mount the transparent panes separately from the opaque, baked rails. The
// opening by the runner has a sliding leaf, a brass pull and a safety stripe.
function glazing(parent: T.Group, frame: T.Group, pane: T.PlaneGeometry, glass: T.Material,
  x: number, z: number, width: number, side: boolean, doorway = false) {
  const angle = side ? Math.PI / 2 : 0
  const rail = group(frame, x, 0, z, angle)
  const panes = group(parent, x, 0, z, angle)
  const h = 3.12, end = width / 2
  const posts = doorway ? [-end, -2.48, -0.08, 2.36, end] : [-end, 0, end]
  const thickness = doorway ? 0.053 : 0.071
  box(rail, beam, 0, h, 0, width + 0.06, thickness, 0.082)
  for (const [i, edge] of posts.entries()) {
    box(rail, beam, edge, h / 2, 0, thickness, h, thickness)
    if (!i || (doorway && i === 3)) continue
    const span = edge - posts[i - 1]
    const middle = edge - span / 2
    const panel = new T.Mesh(pane, glass)
    panel.scale.set(span, h, 1)
    panel.position.set(middle, h / 2, 0)
    panes.add(panel)
    box(rail, beam, middle, 0.065, 0, span, 0.1, 0.08)
    box(rail, '#b7d7cf', middle, 1.08, 0, span - 0.08, 0.026, 0.012)
  }
  if (doorway) {
    box(rail, '#b9976d', -0.24, 1.23, 0.08, 0.065, 0.63, 0.065)
    for (const y of [0.95, 1.51]) box(rail, beam, -0.24, y, 0.04, 0.05, 0.04, 0.13)
  }
}

function furnish(parent: T.Group, studio: Studio | undefined, kind: 'shelf' | 'plant' | 'lamp' | 'sofa',
  x: number, z: number, angle = 0) {
  const item = { id: 'F1', kind, x, z }
  const model = studio ? furniture(studio, item) : furnishing(item)
  model.position.set(x, 0, z)
  model.rotation.y = angle
  parent.add(model)
}

function lounge(b: Bay, studio?: Studio) {
  const root = new T.Group()
  root.position.set(b.x, 0, b.z)
  const frame = group(root)
  cyl(frame, '#b9976d', 0, 0.035, 0, 2.67, 0.035)
  cyl(frame, '#efe2cc', 0, 0.057, 0, 2.6, 0.02)
  furnish(root, studio, 'sofa', -0.55, -1.7)
  furnish(root, studio, 'plant', 3.85, 1.96)
  furnish(root, studio, 'plant', -3.58, -1.84)
  furnish(root, studio, 'lamp', 2.13, -1.87)
  furnish(root, studio, 'shelf', 4.03, -1.63, -Math.PI / 2)
  if (studio) assemble(studio, root)('teaTable', -0.31, 0.05, 0.07)
  else simpleFitting(group(frame), 'side')
  flatten(frame)
  return root
}

function populate(root: T.Group, room: ProjectRoom, c: Company, detail: boolean, studio?: Studio) {
  const figures: EmployeeFigure[] = []
  const [wall, trim, accent] = paints[room.color]
  const frame = group(root)
  box(frame, accent, 0, 0.034, 0.12, 7, 0.04, 5.2)
  box(frame, wall, 0, 0.06, 0.12, 6.78, 0.028, 4.98)
  if (room.board) {
    box(frame, trim, 0, 1.98, -2.95, 4.56, 2.05, 0.14)
    box(frame, '#fffae9', 0, 1.98, -2.84, 4.38, 1.88, 0.1)
    for (const i of [-1, 0, 1]) {
      box(frame, trim, i * 1.34, 2.61, -2.76, 1.03, 0.07, 0.03)
      for (const j of [0, 1, 2])
        box(frame, [accent, '#e08f6a', '#8fa88f'][j], i * 1.34, 2.31 - 0.39 * j, -2.76,
          0.97 - (j + i + 1) % 3 * 0.23, 0.26, 0.04)
    }
  }
  if (detail) {
    furnish(root, studio, 'shelf', 3.48, -2.42)
    furnish(root, studio, 'lamp', -3.85, -1.92)
  }
  if (room.plants) for (const x of [-3.93, 3.97]) {
    if (detail) furnish(root, studio, 'plant', x, 1.82)
    else cyl(frame, '#5f7f6f', x, 0.7, 1.82, 0.38, 1.3)
  }
  if (room.layout === 'circle') {
    cyl(frame, '#b9976d', 0, 0.5, 0, 0.58, 1)
    cyl(frame, '#dcc29c', 0, 0.99, 0, 1.44, 0.13)
    if (studio && detail) {
      const put = assemble(studio, root)
      put('succulent', 0, 0, 1.06, 0, 0.52)
      put('mug', -0.51, 0.74, 1.06, 1, 0.91)
      put('paper', 0.74, -0.38, 1.06, 0.8, 0.8)
    }
  } else {
    const pairs = room.layout === 'pairs'
    for (const x of pairs ? [-2.28, 0, 2.28] : [0]) {
      if (!detail) box(frame, '#dcc29c', x, 0.99, 0, pairs ? 1.98 : 5.45, 0.15, 1.7)
      else if (studio) assemble(studio, root)('conference', x, 0).scale.set(pairs ? 0.55 : 1.42, 1, 0.84)
      else simpleFitting(group(frame, x), pairs ? 'square' : 'conference')
    }
  }
  shade(root, 0, 0, 6.3, 3.9, 0.082)
  for (const [index, { x, z, face }] of roomSeats(room.layout).entries()) {
    const member = c.staff.find(s => s.id === room.members[index])
    if (!detail) {
      const seat = group(frame, x, 0, z, face)
      box(seat, trim, 0, 0.6, 0, 0.81, 0.16, 0.81)
      box(seat, trim, 0, 1.07, -0.39, 0.81, 0.86, 0.13)
      if (member) {
        cyl(seat, member.appearance?.topColor || '#4c8977', 0, 1.09, 0, 0.39, 0.84)
        ball(seat, member.appearance?.hairColor || '#5e3927', 0, 1.86, 0, 0.56, 0.58, 0.56)
      }
      continue
    }
    if (studio) assemble(studio, root)('chair' + (index % 2 ? 2 : 4), x, z, 0.07, face)
    else chair(frame, x, z, face, index % 2 ? accent : trim)
    shade(root, x, z, 1.5, 1.52, 0.084)
    if (!member) continue
    const actor = studio ? new EmployeeFigure(studio, member.look, member.appearance)
      : person(member.look, member.appearance)
    if (actor instanceof EmployeeFigure) {
      figures.push(actor)
      actor.pose(0, 0, 0, true, false, true)
    } else actor.pose(0, false, true, false)
    actor.root.position.set(x, 0.07, z)
    actor.root.rotation.y = face
    root.add(actor.root)
  }
  flatten(frame)
  return figures
}

// The floor borrows the office renderer while its regular animation is paused.
// Moving the camera doesn't rebuild furniture or duplicate employee resources.
export function meetingScene(studio?: Studio, preview = false) {
  const scene = new T.Scene()
  const light = new T.DirectionalLight(0xfff3e2, 2.15)
  light.position.set(-5, 12, 6)
  scene.add(light, new T.HemisphereLight(0xfffdf3, 0xffe7d8, 2))
  const pane = new T.PlaneGeometry(1, 1)
  const glass = new T.MeshBasicMaterial({ color: '#8dd6dc', transparent: true, opacity: 0.12,
    depthWrite: false, side: T.DoubleSide })
  const interiors = new Map<number, { key: string; root: T.Group; figures: EmployeeFigure[] }>()
  let shell: T.Group | undefined
  let previous = -1
  function release(i: number) {
    const old = interiors.get(i)
    if (!old) return
    for (const employee of old.figures) employee.dispose()
    free(old.root)
    interiors.delete(i)
  }
  function update(c: Company, rooms: readonly ProjectRoom[], plan: MeetingPlan, view: FloorView) {
    if (!shell || previous !== rooms.length) {
      if (shell) free(shell)
      for (const i of interiors.keys()) release(i)
      previous = rooms.length
      shell = building(plan, studio)
      scene.add(shell)
      const rails = group(shell)
      for (const [i, b] of plan.bays.entries()) {
        if (i >= rooms.length) {
          shell.add(lounge(b, studio))
          continue
        }
        glazing(shell, rails, pane, glass, b.x + half, b.z, bayDepth, true)
        glazing(shell, rails, pane, glass, b.x, b.z + deep, bayWidth, false, true)
        if (b.row) glazing(shell, rails, pane, glass, b.x, b.z - deep, bayWidth, false)
      }
      flatten(rails)
    }
    const nearest = plan.bays.slice(0, rooms.length).map((b, i) => {
      const p = view.point(b.x, 1, b.z)
      const distance = Math.hypot(p.x - view.width / 2, p.y - view.height / 2)
      return { i, distance }
    }).sort((a, b) => a.distance - b.distance).slice(0, 8)
    for (const [i, room] of rooms.entries()) {
      const detail = !preview && (rooms.length <= 8 || (view.px >= 20 && nearest.some(n => n.i === i)))
      const key = JSON.stringify([detail, room.layout, room.color, room.plants, room.board, room.members.map(id => {
        const p = c.staff.find(s => s.id === id)
        return [id, p?.look, p?.appearance]
      })])
      if (interiors.get(i)?.key === key) continue
      release(i)
      const b = plan.bays[i], root = group(scene, b.x, 0, b.z)
      interiors.set(i, { key, root, figures: populate(root, room, c, detail, studio) })
    }
    return scene
  }
  function dispose() {
    for (const i of interiors.keys()) release(i)
    free(scene)
    pane.dispose()
    glass.dispose()
  }
  return { update, dispose }
}
