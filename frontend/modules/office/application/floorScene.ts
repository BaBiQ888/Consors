import * as T from 'three'
import type { Company, Item } from '../../../../shared/domain/office/model'
import { themes, staffLevel, type Floor } from '../../../../shared/domain/office/expansion'
import { box, flatten, group, chair } from '../../../demos/fixtures'
import { furnishing } from './art'
import { assemble, furniture, slab } from './showroom/world'
import type { Studio } from './showroom/geometry'
import { roomFurniture, roomsAt } from './seats'
import { simpleFitting } from './simpleFitting'
export { roomsAt } from './seats'

export function annexFrame(floor: Floor) {
  const extra = Math.ceil((floor.residents?.length ?? 0) / 5) * 3.45
  return { x: 0, z: extra / 2, width: 20, depth: 12 + extra }
}

// A display-only projection. Never send the generated coordinates to the layout editor.
export function floorScene(c: Company, level: number): Company {
  if (!c.m21?.floors.length) return c
  const staff = c.staff.filter(p => staffLevel(c, p.id) === level)
  const f = c.m21.floors[level - 2]
  if (!f) return { ...c, staff }
  const items: Item[] = []
  for (const [i, id] of (f.residents ?? []).entries()) {
    const person = c.staff.find(p => p.id === id)
    if (!person) continue
    const row = Math.floor(i / 5)
    const count = Math.min(5, (f.residents?.length ?? 0) - 5 * row)
    const x = (i % 5 - (count - 1) / 2) * 3.55
    items.push({ kind: 'desk', id: person.seat, x, z: 7.65 + row * 3.45 })
  }
  return { ...c, staff, items, layout: undefined, projects: [], m16: undefined }
}

// Four suites share a shell. The front bays grow with the permanent roster.
export function annexInterior(f: Floor, studio?: Studio) {
  const root = new T.Group()
  const structure = group(root)
  const { depth, width, z } = annexFrame(f)
  const colors = themes[f.theme]
  if (studio) {
    const put = assemble(studio, root)
    const rows = Math.ceil(depth / 14)
    for (let i = 0; i < rows; i++) {
      const start = -6 + i * depth / rows
      for (const x of [-10, 0]) slab(studio, root, x, start, 10, depth / rows)
      for (const part of ['windows', 'sky']) put(part, -10, start + depth / rows).scale.z = depth / rows / 11
    }
    for (const x of [-10, 0]) put('wall', x, 5).scale.x = 10 / 11
  } else {
    box(structure, colors.trim, 0, -0.21, z, width, 0.36, depth, 0.04)
    box(structure, colors.floor, 0, -0.014, z, width, 0.05, depth)
    box(structure, colors.wall, 0, 2.1, -6, width, 4.2, 0.12)
    box(structure, colors.wall, -10, 2.1, z, 0.12, 4.2, depth)
  }
  function decor(kind: Item['kind'], x: number, z: number, id = 'F1') {
    const item = { id, x, z, kind }
    const object = studio ? furniture(studio, item) : furnishing(item)
    object.position.set(x, 0, z)
    root.add(object)
    return object
  }
  function divider(x: number, z: number, w: number, d: number) {
    box(structure, colors.accent, x, 0.55, z, w, 1.1, d)
    box(structure, '#dea772', x, 1.13, z, w + 0.04, 0.1, d + 0.04, 0.02)
  }
  for (const { x, z } of roomsAt) {
    divider(x, z + 2.96, 7.3, 0.12)
    if (x < 0) divider(0, z, 0.12, 4.2)
  }
  for (const [index, room] of f.rooms.entries()) {
    const { x, z } = roomsAt[index]
    if (index < 2 || room.kind !== 'training') decor('plant', x - 4.15, z - 1.9)
    decor('plant', x + 4.16, z - 1.9)
    for (const part of roomFurniture(f, index)) {
      if (part.kind === 'chair') {
        const face = -part.rotation * Math.PI / 2
        if (studio) assemble(studio, root)(part.rotation ? 'chair4' : 'chair2', part.x, part.z, 0, face)
        else chair(structure, part.x, part.z, face, part.rotation ? '#809671' : '#e6a555')
      } else decor(part.kind, part.x, part.z).rotation.y = -part.rotation * Math.PI / 2
    }
    if (room.kind === 'training') {
      // In the front rooms, put the board on the side wall so it
      // doesn't hide the seats and people directly behind it.
      const board = index < 2
        ? group(structure, x, 0, z - 2.64)
        : group(structure, x - 4.35, 0, z, Math.PI / 2)
      box(board, '#ae764c', 0, 2.22, 0, 5.4, 2.5, 0.13, 0.05)
      box(board, '#faf4df', 0, 2.22, 0.11, 5.28, 2.38, 0.1)
      for (let i = 0; i < 4; i++) {
        const left = -1.86 + 1.23 * i
        box(board, colors.accent, left, 3.08, 0.18, 0.93, 0.08, 0.02)
        for (let j = 0; j < 1 + (i % 3); j++)
          box(board, ['#edaf79', '#e5c34c', '#93bd9a'][(i + j) % 3], left, 2.71 - j * 0.52, 0.19, 0.74, 0.42, 0.02)
      }
      if (index >= 2) for (const dx of [-2, 2]) box(board, colors.trim, dx, 0.6, -0.04, 0.08, 1.2, 0.08)
      if (studio) assemble(studio, root)('conference', x, z + 0.6).scale.set(1.1, 1, 0.8)
      else simpleFitting(group(structure, x, 0, z + 0.6), 'conference')
    } else if (room.kind === 'library') {
      for (const dx of [-2.43, 0, 2.43]) decor('shelf', x + dx, z - 2.18)
      decor('lamp', x - 2.71, z + 0.22)
      if (studio) assemble(studio, root)('teaTable', x, z + 1.87)
    } else if (room.kind === 'server') {
      for (let i = -2; i <= 2; i++) {
        const left = x + i * 1.32
        const rows = index < 2 ? 7 : 4
        const height = rows * 0.33 + 0.25
        box(structure, '#456373', left, height / 2, z - 2.08, 1.2, height, 1.13, 0.056)
        for (let j = 0; j < rows; j++) {
          const y = 0.32 + j * 0.33
          box(structure, '#193644', left, y, z - 1.5, 1.06, 0.24, 0.04)
          box(structure, j % 4 ? '#70efbe' : '#ffae59', left + 0.36, y, z - 1.47, 0.11, 0.07, 0.02)
        }
      }
    } else {
      for (const dx of [-1.5, 0, 1.5]) {
        box(structure, '#d29f6e', x + dx, 0.51, z - 1.84, 1.32, 1.02, 1.01, 0.04)
        box(structure, '#ffe0a9', x + dx, 0.61, z - 1.84, 0.25, 0.84, 1.04)
      }
    }
  }
  if (f.residents?.length) {
    for (const x of [-9, 9]) decor('plant', x, depth - 7)
  }
  flatten(structure)
  return root
}
