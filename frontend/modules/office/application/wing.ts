import type { Layout } from '../../../../shared/domain/office/layout'
import type { Fixture } from '../../../../shared/domain/office/floor'
import type * as T from 'three'
import {
  white,
  wood,
  oak,
  dark,
  mint,
  clay,
  group,
  box,
  ball,
  cyl,
  rod,
  leaves,
  mug,
  books,
  chair,
} from '../../../demos/fixtures'
import { barriers } from '../../../../shared/domain/office/rooms'

const walnut = '#925939',
  brass = '#dfa64e',
  pine = '#305a53',
  porcelain = '#f7fbf3'

// Use the same cutaway convention as the main floor. Leave the near walls
// below eye level so actors and desk surfaces remain visible from the south.
export function addRooms(
  wing: T.Group,
  section: (f: Fixture) => { body: T.Group; light: T.Group },
  layout?: Layout,
) {
  let g = section('meeting').body
  const rail = (x: number, z: number, w: number, d: number, height: number) => {
    box(g, pine, x, height / 2, z, w, height, d)
    box(g, oak, x, height + 0.04, z, w + 0.048, 0.08, d + 0.048, 0.034)
  }
  rail(-4.23, -2.21, 5.33, 0.13, 0.63)
  rail(-1.59, -4.6, 0.14, 1.53, 1.94)
  for (let i = 0; i < 6; i++) box(g, wood, -6.7 + i * 0.229, 1.19, -2.21, 0.114, 2.34, 0.17)
  for (let i = 0; i < 4; i++) box(g, oak, -5.38 + i * 1.19, 0.39, -2.13, 0.068, 0.65, 0.05)
  g = section('tea').body
  const glow = section('tea').light
  // Tiled tea area and a row of shaded pendants.
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 2; j++) {
      box(
        g,
        (i + j) % 2 ? '#e6c491' : '#f8dfb7',
        -1.04 + i * 0.59,
        0.008,
        -5.08 + j * 0.61,
        0.6,
        0.022,
        0.6,
      )
    }
  box(g, wood, 1.65, 0.022, -4.22, 5.9, 0.028, 0.075)
  if (!layout?.interiors?.tea)
    for (let i = 0; i < 3; i++) {
      const x = 3.38 + i * 0.46
      cyl(g, dark, x, 3.36, -4.14, 0.017, 0.89)
      cyl(g, mint, x, 2.92, -4.14, 0.135, 0.24, 0.21)
      ball(glow, '#ffe591', x, 2.79, -4.14, 0.156, 0.087, 0.156)
    }
  g = wing
  const { archiveWall, screen } = barriers
  rail(archiveWall.x, archiveWall.z, archiveWall.w, archiveWall.d, 1.68)
  rail(screen.x, screen.z, screen.w, screen.d, 0.54)
  for (let i = 0; i < 6; i++) box(g, wood, 7, 1.22, -5.17 + i * 0.26, 0.2, 2.43, 0.108)
  // Oak arch over the entrance from the archive aisle.
  for (const z of [0.06, 2.54]) box(g, walnut, 7, 1.33, z, 0.21, 2.66, 0.18, 0.025)
  box(g, oak, 7, 2.68, 1.3, 0.26, 0.17, 2.76, 0.035)
  for (let i = 0; i < 3; i++) box(g, white, 8.04, 0.023, 0.4 + i * 0.55, 0.66, 0.033, 0.24, 0.013)
  if (!layout?.interiors?.ceo) executiveOffice(section('ceo').body, section('ceo').light)
  washroom(section('wash').body, section('wash').light, !!layout?.interiors?.wash)
}

function executiveOffice(g: T.Group, glow: T.Group) {
  box(g, pine, 10.05, 1.86, -5.54, 6.09, 3.76, 0.21, 0.055)
  box(g, oak, 10.05, 3.773, -5.54, 6.15, 0.098, 0.28, 0.04)
  // Inlaid landscape with a brass sun and two wooded ridges.
  const print = group(g, 10.36, 2.38, -5.36)
  box(print, brass, 0, 0, 0, 2.96, 1.86, 0.092, 0.045)
  box(print, white, 0, 0, 0.051, 2.82, 1.72, 0.05)
  box(print, '#f1cc9b', 0, 0, 0.09, 2.58, 1.48, 0.028)
  ball(print, clay, 0.49, 0.26, 0.117, 0.321, 0.321, 0.015)
  for (const [x, h, col] of [
    [-0.58, 0.48, '#91ad88'],
    [0.57, 0.38, mint],
    [-0.17, 0.27, pine],
  ] as const)
    ball(print, col, x, -0.8 + h, 0.2 - h * 0.1, 0.68, h, 0.013)
  box(print, white, 0, -0.81, 0.224, 2.75, 0.147, 0.02)
  // Low credenza and open shelves at either side of the picture.
  for (const x of [7.94, 12.48]) {
    box(g, walnut, x, 1.8, -5.31, 1.04, 3.51, 0.15)
    for (const y of [1.05, 1.84, 2.63, 3.42]) box(g, oak, x, y, -5.08, 1.09, 0.088, 0.64)
    books(g, x - 0.38, 1.094, -4.97, 6, 0.146)
    books(g, x - 0.38, 2.674, -4.97, 5, 0.155)
    leaves(g, x, 1.89, -4.99, 0.44, white)
  }
  for (let i = 0; i < 5; i++) {
    const x = 7.9 + i * 1.12
    box(g, wood, x, 0.54, -5, 1.108, 0.98, 0.72, 0.025)
    box(g, brass, x, 0.82, -4.62, 0.32, 0.045, 0.08)
  }
  leaves(g, barriers.plant.x, 0, barriers.plant.z, 1.41, white)
  box(g, '#4e8877', 10.45, 0.025, -2.69, 4.49, 0.04, 3.91, 0.02)
  box(g, '#f2d59f', 10.45, 0.049, -2.69, 4.23, 0.012, 3.62)
  box(g, '#76a18b', 10.45, 0.057, -2.69, 4.14, 0.004, 3.54)
  const a = group(g, barriers.executive.x, 0, -2.91)
  chair(a, 0, -0.968, 0, '#703e2a')
  box(a, walnut, 0, 1.31, -1.34, 1.02, 1.25, 0.22, 0.1).rotation.x = -0.14
  for (const x of [-1.16, 1.16]) {
    box(a, walnut, x, 0.52, 0, 0.67, 0.98, 1.15, 0.044)
    for (const y of [0.33, 0.75]) {
      box(a, wood, x, y, 0.58, 0.585, 0.38, 0.04)
      box(a, brass, x, y + 0.078, 0.61, 0.23, 0.051, 0.05)
    }
  }
  box(a, walnut, 0, 0.76, 0.31, 2.18, 0.59, 0.13)
  box(a, oak, 0, 1.056, 0, 3.23, 0.149, 1.36, 0.07)
  box(a, pine, 0, 1.14, 0, 1.67, 0.018, 1.05)
  box(a, dark, 0, 1.17, -0.135, 0.98, 0.043, 0.61)
  box(a, '#48646a', 0, 1.47, 0.18, 0.98, 0.613, 0.063, 0.026).rotation.x = 0.21
  ball(a, white, 0, 1.49, 0.22, 0.083, 0.08, 0.016)
  mug(a, 0.96, 1.14, -0.2, white)
  for (let i = 0; i < 3; i++)
    box(a, i === 1 ? white : clay, 1.1, 1.17 + i * 0.076, 0.252, 0.64, 0.074, 0.425).rotation.y =
      i * 0.097
  cyl(a, pine, -1.18, 1.16, 0, 0.219, 0.052)
  rod(a, brass, [-1.18, 1.18, 0], [-1.18, 1.87, 0], 0.024)
  cyl(a, pine, -1.18, 1.87, 0, 0.185, 0.266, 0.328)
  ball(glow, '#ffe997', 9.17, 1.71, -2.91, 0.27, 0.067, 0.27)
  for (const x of [7.11, 8.92]) box(g, wood, x, 1.32, -0.25, 0.17, 2.64, 0.18)
  box(g, brass, 8.02, 0.016, -0.25, 1.76, 0.03, 0.12)
}

export function washroom(g: T.Group, glow: T.Group, shellOnly = false) {
  const tile = '#99ccc6',
    grout = '#d5eee4',
    rim = '#497c7a'
  const { divider, washScreen, cubicle, fern } = barriers
  box(g, grout, divider.x, 1.14, divider.z, divider.w, 2.28, divider.d)
  box(g, rim, divider.x, 2.295, divider.z, divider.w + 0.06, 0.087, 0.25)
  for (let i = 0; i < 8; i++) {
    const x = 9.25 + 0.5 * i
    for (let j = 0; j < 11; j++)
      box(g, (i + j) % 2 ? '#c1e1db' : '#ddf1e2', x, 0.021, 0.25 + j * 0.5, 0.488, 0.041, 0.488)
    for (let j = 0; j < 5; j++) box(g, tile, x, 0.225 + j * 0.45, -0.135, 0.487, 0.439, 0.034)
  }
  if (!shellOnly) {
    sanitary(group(g, barriers.vanity.x, 0, 0.45), 'vanity')
    sanitary(group(g, cubicle.x, 0, 1.06), 'wc')
    sanitary(group(g, cubicle.x - cubicle.w / 2, 0, 1.35), 'screen')
    leaves(g, fern.x, 0.04, fern.z, 1.31, white)
    box(glow, '#fffac7', 10, 2.51, 0.02, 1.15, 0.065, 0.08)
  }
  box(g, rim, washScreen.x, 0.665, washScreen.z, washScreen.w, 1.33, washScreen.d, 0.052)
  box(g, oak, washScreen.x, 1.36, washScreen.z, 0.2, 0.11, washScreen.d, 0.044)
  box(g, rim, 10.19, 0.055, 3.84, 1.54, 0.026, 1.035)
  for (let i = 0; i < 5; i++) box(g, tile, 10.19, 0.074, 3.47 + i * 0.18, 1.44, 0.018, 0.077)
}

export function sanitary(g: T.Group, k: 'vanity' | 'wc' | 'screen') {
  const tile = '#99ccc6',
    grout = '#d5eee4',
    rim = '#497c7a'
  if (k === 'vanity') {
    const basin = g
    box(basin, rim, 0, 0.51, 0, 1.81, 0.832, 0.79, 0.052)
    for (const x of [-0.429, 0.429]) {
      box(basin, tile, x, 0.536, 0.4, 0.831, 0.716, 0.05)
      ball(basin, brass, x * 0.35, 0.717, 0.445, 0.045)
    }
    box(basin, porcelain, 0, 0.968, 0, 1.95, 0.134, 0.97, 0.058)
    ball(basin, porcelain, 0, 1.08, 0.02, 0.57, 0.204, 0.367)
    ball(basin, '#a6d7d9', 0, 1.224, 0.02, 0.425, 0.078, 0.25)
    rod(basin, rim, [0, 1.04, -0.34], [0, 1.485, -0.34], 0.049)
    rod(basin, rim, [0, 1.462, -0.34], [0, 1.462, -0.056], 0.045)
    leaves(basin, 0.72, 1.045, -0.11, 0.346, clay)
    box(basin, '#e7b558', -0.732, 1.18, -0.066, 0.195, 0.31, 0.195, 0.049)
    box(basin, rim, -0.69, 1.39, -0.066, 0.158, 0.062, 0.082)
    for (const [r, z, c] of [
      [0.565, -0.07, brass],
      [0.51, -0.022, '#b0dcf0'],
    ] as const)
      cyl(g, c, 0, 1.902, z - 0.45, r, 0.07).rotation.x = Math.PI / 2
    for (let i = 0; i < 2; i++)
      box(
        g,
        porcelain,
        -0.16 + i * 0.153,
        1.972,
        -0.42,
        0.048,
        0.481 - i * 0.12,
        0.018,
      ).rotation.z = -0.57
    box(g, '#fffac7', 0, 2.51, -0.43, 1.15, 0.065, 0.08)
  } else if (k === 'screen') {
    const stallX = 0
    box(g, rim, stallX, 1.08, 0, 0.123, 2.15, 2.97, 0.046)
    box(g, grout, stallX - 0.07, 1.12, -0.01, 0.05, 1.91, 2.75)
    rod(g, brass, [stallX - 0.19, 1.33, 0.04], [stallX - 0.19, 1.33, 0.99], 0.036)
    box(g, white, stallX - 0.2, 1.016, 0.54, 0.082, 0.682, 0.55, 0.031)
    box(g, tile, stallX - 0.246, 0.798, 0.54, 0.011, 0.075, 0.55)
  } else {
    const wc = group(g, 0, 0, -0.59)
    box(wc, porcelain, 0, 0.768, 0, 1, 1.22, 0.427, 0.1)
    box(wc, rim, 0, 1.392, 0, 0.17, 0.026, 0.082)
    cyl(wc, porcelain, 0, 0.336, 0.59, 0.398, 0.616, 0.31)
    ball(wc, porcelain, 0, 0.592, 0.704, 0.503, 0.275, 0.644)
    ball(wc, rim, 0, 0.756, 0.704, 0.526, 0.113, 0.681)
    ball(wc, white, 0, 0.81, 0.704, 0.54, 0.126, 0.691)
  }
}
