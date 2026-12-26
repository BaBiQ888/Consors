import * as T from 'three'
import type { Company } from '../../../../shared/domain/office/model'
import type { ProjectRoom } from '../../../../shared/domain/office/projectRooms'
import { box, chair, cyl, flatten, group } from '../../../demos/fixtures'
import { free, furnishing, person } from './art'
import { EmployeeFigure } from './showroom/actor'
import type { Studio } from './showroom/geometry'
import { assemble, furniture, slab } from './showroom/world'
import { simpleFitting } from './simpleFitting'

const paints = {
  oak: ['#ffe3be', '#bd7946', '#f7ba74'],
  mint: ['#d4e5d5', '#487866', '#9dc8a3'],
  sea: ['#d3e5ec', '#306485', '#91c6d6'],
  rose: ['#f5dcd3', '#9c5144', '#e3957e'],
}

// Furniture and people share local chair pivots. Each room is a view of the
// same staff identities, including an employee involved in multiple projects.
export function meetingSet(room: ProjectRoom, c: Company, studio?: Studio) {
  const scene = new T.Scene()
  const figures: EmployeeFigure[] = []
  const [wall, trim, accent] = paints[room.color]
  const frame = group(scene)
  const light = new T.DirectionalLight(0xfff3e2, 2.15)
  light.position.set(-5, 12, 6)
  scene.add(light, new T.HemisphereLight(0xfffdf3, 0xffe7d8, 2))
  if (studio) slab(studio, group(scene), -4.9, -3, 9.8, 6)
  else box(frame, '#f0c38e', 0, -0.13, 0, 9.8, 0.25, 6, 0.06)
  box(frame, wall, 0, 1.62, -2.94, 9.8, 3.24, 0.14, 0.04)
  box(frame, trim, 0, 3.27, -2.94, 9.87, 0.12, 0.21, 0.04)
  box(frame, trim, -4.83, 0.56, 0, 0.16, 1.14, 6, 0.03)
  box(frame, accent, 0, 0.034, 0.12, 7, 0.04, 5.2, 0.04)
  box(frame, '#f9ead0', 0, 0.06, 0.12, 6.7, 0.028, 4.9, 0.02)
  if (room.board) {
    box(frame, trim, 0, 1.98, -2.81, 4.56, 2.05, 0.14, 0.06)
    box(frame, '#fffae9', 0, 1.98, -2.7, 4.38, 1.88, 0.1, 0.03)
    for (const i of [-1, 0, 1]) {
      box(frame, trim, i * 1.34, 2.61, -2.62, 1.03, 0.07, 0.03)
      for (const j of [0, 1, 2])
        box(frame, [accent, '#e59872', '#91b393'][j], i * 1.34, 2.31 - 0.39 * j, -2.62,
          0.97 - (j + i + 1) % 3 * 0.23, 0.26, 0.04)
    }
  }
  function decor(kind: 'shelf' | 'plant' | 'lamp', x: number, z: number) {
    const item = { id: 'F1', kind, x, z }
    const model = studio ? furniture(studio, item) : furnishing(item)
    model.position.set(x, 0, z)
    scene.add(model)
  }
  decor('shelf', 3.54, -2.26)
  decor('lamp', -3.83, -1.78)
  if (room.plants) {
    decor('plant', -4.06, 1.8)
    decor('plant', 4.03, 1.87)
    decor('plant', -2.96, -2.28)
  }
  const seats: { x: number; z: number; face: number }[] = []
  if (room.layout === 'circle') {
    cyl(frame, '#bd7946', 0, 0.5, 0, 0.58, 1)
    cyl(frame, '#f2c58d', 0, 0.99, 0, 1.44, 0.13)
    for (let i = 0; i < 6; i++) {
      const face = (i % 2 ? 1 : -1) * (Math.floor(i / 2) + 0.5) * Math.PI / 3
      seats.push({ x: -1.95 * Math.sin(face), z: -1.95 * Math.cos(face), face })
    }
  } else {
    const pairs = room.layout === 'pairs'
    for (const x of pairs ? [-2.28, 0, 2.28] : [0]) {
      if (studio) assemble(studio, scene)('conference', x, 0).scale.set(pairs ? 0.55 : 1.42, 1, 0.84)
      else simpleFitting(group(frame, x), pairs ? 'square' : 'conference')
    }
    for (const side of [-1, 1]) for (const i of [0, -1, 1])
      seats.push({ x: i * (pairs ? 2.28 : 1.62), z: side * 1.21, face: side < 0 ? 0 : Math.PI })
  }
  for (const [index, { x, z, face }] of seats.entries()) {
    if (studio) assemble(studio, scene)('chair' + (index % 2 ? 2 : 4), x, z, 0.07, face)
    else chair(frame, x, z, face, index % 2 ? accent : trim)
    const member = c.staff.find(s => s.id === room.members[index])
    if (!member) continue
    const actor = studio ? new EmployeeFigure(studio, member.look, member.appearance)
      : person(member.look, member.appearance)
    if (actor instanceof EmployeeFigure) {
      figures.push(actor)
      actor.pose(0, 0, 0, true, false, true)
    } else actor.pose(0, false, true, false)
    actor.root.position.set(x, 0.07, z)
    actor.root.rotation.y = face
    scene.add(actor.root)
  }
  flatten(frame)
  return { scene, dispose() {
    for (const actor of figures) actor.dispose()
    free(scene)
  } }
}

// Only the active spread is drawn. Use the paused office renderer, then keep
// a small still instead of allocating an animation loop or context per room.
export function drawRoom(
  source: HTMLCanvasElement, target: HTMLCanvasElement,
  render: (scene: T.Scene, camera: T.OrthographicCamera) => void,
  c: Company, room: ProjectRoom, studio?: Studio,
) {
  const ctx = target.getContext('2d')
  if (!ctx?.drawImage || !source.width || !source.height) return
  const aspect = 1.43
  const width = Math.min(source.width, source.height * aspect)
  const height = width / aspect
  const halfX = 5.8 * source.width / width
  const halfY = (5.8 / aspect) * source.height / height
  const camera = new T.OrthographicCamera(-halfX, halfX, halfY, -halfY, 0.1, 100)
  camera.position.set(8, 18.7, 25)
  camera.lookAt(0, 1.23, 0)
  camera.updateMatrixWorld()
  const set = meetingSet(room, c, studio)
  try {
    render(set.scene, camera)
    target.width = Math.min(960, width)
    target.height = target.width / aspect
    ctx.drawImage(source, (source.width - width) / 2, (source.height - height) / 2,
      width, height, 0, 0, target.width, target.height)
  } finally {
    set.dispose()
  }
}
