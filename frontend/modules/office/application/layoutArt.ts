import * as T from 'three'
import { allWalls, segments, tones, along, type Layout, type Wall } from '../../../../shared/domain/office/layout'
import {
  box,
  group,
  ball,
  cyl,
  flatten,
  books,
  oak,
  wood,
  mint,
  dark,
  white,
  clay,
} from '../../../demos/fixtures'

export function loungeSeat(a: T.Group) {
  for (const x of [-0.91, 0.91])
    for (const z of [-0.37, 0.37]) cyl(a, dark, x, 0.16, z, 0.057, 0.29)
  box(a, '#a44d30', 0, 0.35, 0, 2.22, 0.34, 1, 0.09)
  box(a, clay, 0, 0.81, -0.39, 2.24, 1.04, 0.28, 0.134)
  for (const i of [-1, 1]) {
    box(a, '#f29a65', i * 0.466, 0.584, 0.1, 0.918, 0.24, 0.864, 0.108)
    box(a, '#eb8956', i * 0.466, 0.987, -0.212, 0.92, 0.66, 0.296, 0.104).rotation.x = -0.131
    box(a, clay, i * 1.02, 0.65, 0, 0.23, 0.616, 1.02, 0.104)
    box(a, i === 1 ? mint : white, i * 0.664, 0.973, 0.06, 0.432, 0.44, 0.2, 0.09).rotation.z =
      -i * 0.205
  }
}

export function bookcase(a: T.Group) {
  for (const x of [-0.71, 0.71]) box(a, wood, x, 0.78, 0, 0.086, 1.53, 0.61)
  box(a, '#a06948', 0, 0.78, -0.279, 1.41, 1.5, 0.05)
  for (const y of [0.16, 0.83, 1.53]) box(a, oak, 0, y, 0, 1.54, 0.088, 0.65, 0.024)
  books(a, -0.54, 0.88, 0.078, 8, 0.142)
  for (const x of [-0.31, 0.31]) {
    box(a, '#e8dcc0', x, 0.456, 0, 0.563, 0.481, 0.469, 0.04)
    box(a, dark, x, 0.526, 0.244, 0.194, 0.054, 0.021)
  }
}

function divider(g: T.Group, wall: Wall) {
  const horiz = wall.axis === 'x',
    rotation = horiz ? 0 : -Math.PI / 2
  for (const r of segments(wall)) {
    const a = group(g, r.x, 0, r.z, rotation),
      length = horiz ? r.w : r.d
    const count = Math.ceil(length / 0.34)
    if (wall.style === 'sage') {
      box(a, '#467666', 0, 0.31, 0, length, 0.57, 0.35, 0.037)
      box(a, oak, 0, 0.604, 0, length, 0.074, 0.36, 0.021)
      for (let i = 0; i < count; i++) {
        const x = ((i + 0.5) * length) / count - length / 2
        for (const side of [-1, 1]) {
          const leaf = ball(
            a,
            ['#447b57', '#8ab455', '#699e60'][(i + side + 1) % 3],
            x,
            0.74 + (i % 2) * 0.035,
            0.056 * side,
            0.148,
            0.22,
            0.092,
          )
          leaf.rotation.z = 0.47 * side
        }
      }
    } else if (wall.style === 'books') {
      box(a, '#86503a', 0, 0.57, 0, length, 1.04, 0.18)
      for (const y of [0.1, 0.62, 1.17]) box(a, oak, 0, y, 0, length, 0.08, 0.36)
      for (let i = 0; i < Math.floor(length / 0.143); i++) {
        const x = -length / 2 + 0.077 + i * 0.143
        for (const y of [0.14, 0.66]) {
          const h = 0.31 + (i % 4) * 0.038
          box(
            a,
            [mint, '#c86540', white, '#efb44a', '#588295'][(i + (y > 0.4 ? 3 : 0)) % 5],
            x,
            y + h / 2,
            0,
            0.132,
            h,
            0.293,
          )
          box(a, white, x, y + 0.09, 0, 0.083, 0.027, 0.3)
        }
      }
    } else {
      box(a, '#4b786e', 0, 0.31, 0, length, 0.6, 0.11)
      for (let i = 0; i < count; i++)
        box(a, wood, ((i + 0.5) * length) / count - length / 2, 0.86, 0, 0.086, 1.68, 0.129)
      for (const y of [0.63, 1.72]) box(a, oak, 0, y, 0, length, 0.082, 0.166, 0.024)
    }
    for (const x of [-1, 1])
      box(a, '#895a3b', x * (length / 2 - 0.036), 0.38, 0, 0.071, 0.75, 0.158)
  }
  if (wall.door) {
    const p = along(wall, wall.length / 2),
      a = group(g, p.x, 0, p.z, rotation)
    box(a, '#b3814f', 0, 0.026, 0, 1.5, 0.033, 0.18)
    for (const x of [-0.795, 0.795]) {
      box(a, dark, x, 0.994, 0, 0.108, 1.98, 0.168, 0.018)
      box(a, '#ffcf73', x, 2.02, 0, 0.13, 0.11, 0.18, 0.024)
    }
  }
}
export function construction(plan: Layout, floor?: string, includeSlab = true) {
  const g = new T.Group()
  if (plan.expanded && includeSlab) {
    box(g, '#bb8056', 0, -0.33, 8.5, 14.22, 0.61, 6.204, 0.14)
    box(g, '#f2c991', 0, -0.155, 8.5, 14.19, 0.29, 6.165, 0.09)
    for (let row = 0; row < 12; row++) {
      for (let col = 0; col < 6; col++) {
        box(
          g,
          floor ?? ['#edc68e', '#f7d5ad', '#f0c697', '#f4d6a7'][(row + col) % 4],
          -7 + ((col + 0.5) * 14) / 6,
          -0.018,
          5.75 + row * 0.5,
          14 / 6 - 0.014,
          0.042,
          0.488,
        )
      }
    }
    box(g, wood, 0, 0.009, 5.5, 14, 0.011, 0.066)
  }
  for (const a of plan.areas) {
    const x = a.x + a.w / 2,
      z = a.z + a.d / 2
    box(g, tones[a.tone], x, 0.008, z, a.w, 0.011, a.d)
    for (const sign of [-1, 1]) {
      box(g, white, x, 0.014, z + sign * (a.d / 2 - 0.11), a.w - 0.17, 0.002, 0.042)
      box(g, white, x + sign * (a.w / 2 - 0.11), 0.014, z, 0.042, 0.002, a.d - 0.17)
    }
  }
  for (const w of allWalls(plan)) divider(g, w)
  flatten(g)
  return g
}
