import type { Period } from './studio'
import { shade, freeShadows } from './shade'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { hues, type Item } from './model'

const white = '#fff6e1',
  wood = '#ce915b',
  oak = '#efbb80',
  dark = '#29454a',
  off = '#f2e8cf',
  mint = '#4c8977',
  clay = '#df754d'
const cache = new Map<string, T.BufferGeometry>()
const paints = new Map<string, T.MeshLambertMaterial>()
function shape(key: string, create: () => T.BufferGeometry) {
  if (!cache.has(key)) cache.set(key, create())
  return cache.get(key)!
}
function mesh(p: T.Object3D, g: T.BufferGeometry, c: string, x: number, y: number, z: number) {
  if (!paints.has(c)) paints.set(c, new T.MeshLambertMaterial({ color: c }))
  const m = new T.Mesh(g, paints.get(c))
  m.position.set(x, y, z)
  p.add(m)
  m.castShadow = m.receiveShadow = true
  return m
}
export function group(p: T.Object3D, x = 0, y = 0, z = 0, ry = 0) {
  const m = new T.Group()
  p.add(m)
  m.position.set(x, y, z)
  m.rotation.y = ry
  return m
}
function box(
  p: T.Object3D,
  c: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0,
) {
  if (r > 0)
    return mesh(
      p,
      shape([w, h, d, r].join(), () => new RoundedBoxGeometry(w, h, d, 1, r)),
      c,
      x,
      y,
      z,
    )
  const m = mesh(
    p,
    shape('box', () => new T.BoxGeometry()),
    c,
    x,
    y,
    z,
  )
  m.scale.set(w, h, d)
  return m
}
function ball(p: T.Object3D, c: string, x: number, y: number, z: number, w: number, h = w, d = w) {
  const m = mesh(
    p,
    shape('ball', () => new T.SphereGeometry(1, 14, 10)),
    c,
    x,
    y,
    z,
  )
  m.scale.set(w, h, d)
  return m
}
function cyl(p: T.Object3D, c: string, x: number, y: number, z: number, r: number, h: number, b = r) {
  const ratio = b / r
  const m = mesh(
    p,
    shape('c' + ratio, () => new T.CylinderGeometry(1, ratio, 1, 20)),
    c,
    x,
    y,
    z,
  )
  m.scale.set(r, h, r)
  return m
}
function rod(p: T.Object3D, c: string, from: number[], to: number[], r: number) {
  const a = new T.Vector3(...from),
    b = new T.Vector3(...to),
    mid = a.clone().lerp(b, 0.5)
  const m = cyl(p, c, mid.x, mid.y, mid.z, r, a.distanceTo(b))
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.sub(a).normalize())
  return m
}
// Bake the solid parts of each movable object into one vertex-coloured mesh.
const paint = new T.MeshLambertMaterial({ vertexColors: true })
const lit = new T.MeshBasicMaterial({ vertexColors: true })
function luminous(group: T.Group) {
  flatten(group)
  group.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.material = lit
      o.castShadow = o.receiveShadow = false
      o.userData.lit = true
    }
  })
  return group
}
function bake(p: T.Group) {
  const parts: T.BufferGeometry[] = []
  for (const o of p.children) {
    if (!(o instanceof T.Mesh) || Array.isArray(o.material) || o.material.vertexColors) continue
    o.updateMatrix()
    const g: T.BufferGeometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
    g.applyMatrix4(o.matrix)
    g.deleteAttribute('uv')
    const col = o.material.color,
      n = g.getAttribute('position').count,
      colors = new Float32Array(3 * n)
    for (let i = 0; i < n; i++) col.toArray(colors, 3 * i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    parts.push(g)
  }
  if (parts.length) {
    p.remove(...p.children.filter((o) => o instanceof T.Mesh && !o.material.vertexColors))
    const m = new T.Mesh(mergeGeometries(parts), paint)
    m.castShadow = m.receiveShadow = true
    m.userData.baked = true
    p.add(m)
  }
}
function flatten(p: T.Group) {
  p.updateWorldMatrix(true, true)
  const inv = p.matrixWorld.clone().invert(),
    all: T.Mesh[] = []
  p.traverse((o) => {
    if (o instanceof T.Mesh) all.push(o)
  })
  for (const m of all) {
    m.matrix.multiplyMatrices(inv, m.matrixWorld)
    m.matrix.decompose(m.position, m.quaternion, m.scale)
    p.add(m)
  }
  p.remove(...p.children.filter((o) => o instanceof T.Group))
  bake(p)
}
export function free(p: T.Object3D) {
  p.traverse((o) => {
    if (o instanceof T.Mesh && o.userData.baked) o.geometry.dispose()
  })
  p.removeFromParent()
}
export function disposeArt() {
  freeShadows()
  cache.forEach((g) => g.dispose())
  cache.clear()
  paints.forEach((m) => m.dispose())
  paints.clear()
  paint.dispose()
  lit.dispose()
}
function leaves(p: T.Group, x: number, y: number, z: number, k: number, cl = '#ecc690') {
  const a = group(p, x, y, z)
  a.scale.setScalar(k)
  cyl(a, cl, 0, 0.26, 0, 0.38, 0.52, 0.28)
  cyl(a, '#885332', 0, 0.523, 0, 0.32, 0.014)
  for (let i = 0; i < 11; i++) {
    const t = 2.4 * i,
      h = 0.9 + 0.16 * (i % 4),
      r = 0.22 + 0.12 * (i % 3)
    const branch = group(a, 0, 0, 0, t)
    rod(branch, '#48794c', [0, 0.45, 0], [0, h, r], 0.018)
    ball(
      branch,
      ['#46815c', '#80ab55', '#33755b', '#63984d'][i % 4],
      0,
      h,
      r,
      0.17,
      0.36,
      0.085,
    ).rotation.x = 0.52 + 0.25 * (i % 4)
  }
}
function mug(p: T.Group, x: number, y: number, z: number, c: string) {
  cyl(p, c, x, y + 0.109, z, 0.1, 0.218, 0.086)
  cyl(p, '#76432a', x, y + 0.22, z, 0.077, 0.008)
  ball(p, c, x + 0.095, y + 0.12, z, 0.055, 0.068, 0.027)
}
function books(a: T.Group, x: number, y: number, z: number, n: number, s = 0.12) {
  for (let i = 0; i < n; i++) {
    const h = 0.36 + ((i * 7) % 5) * 0.041
    box(
      a,
      [mint, '#e6975e', off, '#d15d4a', '#3d6275', '#93a594'][i % 6],
      x + i * s,
      y + h / 2,
      z,
      s * 0.94,
      h,
      0.32,
    )
    box(a, white, x + i * s, y + 0.08, z + 0.163, s * 0.6, 0.032, 0.01)
  }
}
function chair(p: T.Group, x: number, z: number, rot: number, c: string) {
  const a = group(p, x, 0, z, rot)
  cyl(a, dark, 0, 0.31, 0, 0.06, 0.5)
  for (let i = 0; i < 4; i++) {
    const leg = group(a, 0, 0, 0, (Math.PI / 2) * i + 0.7)
    rod(leg, dark, [0, 0.2, 0], [0.34, 0.09, 0], 0.036)
    ball(leg, dark, 0.34, 0.07, 0, 0.066)
  }
  box(a, c, 0, 0.54, 0, 0.83, 0.18, 0.76, 0.087)
  box(a, c, 0, 0.93, -0.34, 0.8, 0.73, 0.162, 0.079).rotation.x = -0.14
}
function desk(a: T.Group, style: number) {
  chair(a, 0, -0.59, 0.02, ['#dd7d51', '#507a67', '#686963', '#607a8b'][style % 4])
  for (const x of [-1.12, 1.12])
    for (const z of [0.02, 0.88]) box(a, '#846348', x, 0.46, z, 0.097, 0.92, 0.1)
  box(a, off, -0.92, 0.44, 0.46, 0.54, 0.86, 0.78, 0.04)
  for (let i = 0; i < 3; i++) {
    box(a, '#d8c8ae', -0.92, 0.17 + i * 0.26, 0.854, 0.51, 0.24, 0.021)
    box(a, '#906543', -0.92, 0.2 + i * 0.26, 0.87, 0.14, 0.033, 0.034)
  }
  box(a, oak, 0, 0.955, 0.45, 2.66, 0.134, 1.18, 0.064)
  box(a, ['#b8cec1', '#e6ae84', '#a9bfc5', '#edbcaa'][style % 4], 0.06, 1.028, 0.35, 1.56, 0.017, 0.73)
  const m = group(a, 0.36, 1.04, 0.54, -0.23)
  box(m, '#c2c5b9', 0, 0.025, -0.2, 0.82, 0.05, 0.46, 0.02)
  box(m, '#53605a', 0, 0.052, -0.16, 0.71, 0.02, 0.21)
  const screen = group(m)
  screen.rotation.x = 0.18
  box(screen, '#344d50', 0, 0.34, 0, 0.91, 0.63, 0.065, 0.03)
  box(screen, '#667f7d', 0, 0.34, 0.03, 0.894, 0.615, 0.04, 0.018)
  box(screen, '#c8e0d7', 0, 0.35, -0.036, 0.82, 0.53, 0.013)
  ball(screen, '#daeadd', 0, 0.34, 0.056, 0.073, 0.073, 0.012)
  for (let i = 0; i < 3; i++)
    box(a, [clay, off, mint][i], -0.74, 1.055 + i * 0.059, 0.49, 0.36, 0.057, 0.48).rotation.y = i * 0.15
  mug(a, -0.49, 1.031, 0.09, iColor(style))
  if (style % 2) leaves(a, 1.039, 1.04, 0.56, 0.32, white)
  else {
    cyl(a, mint, 1.02, 1.17, 0.51, 0.13, 0.289, 0.097)
    for (let j = 0; j < 4; j++)
      rod(
        a,
        iColor(j),
        [1.025, 1.26, 0.516],
        [0.921 + 0.054 * j, 1.49 + j * 0.025, 0.48 + Math.sin(j) * 0.11],
        0.019,
      )
  }
  // Articulated brass task light on the back corner of each writing desk.
  const light = group(a, -1.106, 1.024, 0.56)
  cyl(light, dark, 0, 0.041, 0, 0.151, 0.077)
  rod(light, '#cc9451', [0, 0.05, 0], [-0.103, 0.53, 0], 0.033)
  rod(light, dark, [-0.103, 0.53, 0], [0.182, 0.74, -0.06], 0.031)
  ball(light, '#e6b368', -0.103, 0.53, 0, 0.055)
  const hood = group(light, 0.192, 0.68, -0.066)
  hood.rotation.z = 0.36
  cyl(hood, style % 2 ? '#3c6a5b' : '#dc7444', 0, 0, 0, 0.086, 0.204, 0.188)
  ball(hood, '#ffe393', 0, -0.105, 0, 0.162, 0.031, 0.162)
  // Ruled notes and a pencil beside the laptop.
  box(a, white, 0.968, 1.037, 0.138, 0.436, 0.016, 0.291).rotation.y = -0.16
  for (let n = 0; n < 3; n++)
    box(a, '#7c9d94', 0.95, 1.047, 0.069 + n * 0.058, 0.275, 0.005, 0.014).rotation.y = -0.16
  rod(a, clay, [1.092, 1.064, 0.327], [1.244, 1.064, 0.028], 0.023)
  if (style % 3 === 0) {
    box(a, dark, -1.08, 1.063, 0.084, 0.189, 0.043, 0.331, 0.021).rotation.y = -0.3
  }
}
const iColor = (i: number) => [mint, clay, white, '#f0b944'][i % 4]
function lamp(a: T.Group, x: number, z: number) {
  cyl(a, '#b07d48', x, 0.06, z, 0.36, 0.09)
  cyl(a, '#926338', x, 1, z, 0.039, 2)
  cyl(a, '#ffdb91', x, 2.04, z, 0.32, 0.56, 0.52)
  ball(a, '#fff2c6', x, 1.8, z, 0.27, 0.11, 0.27)
}
export function furnishing(item: Item) {
  const a = new T.Group()
  if (item.kind === 'desk') desk(a, parseInt(item.id.slice(1)) || 0)
  if (item.kind === 'plant') leaves(a, 0, 0, 0, 1.24, clay)
  if (item.kind === 'lamp') lamp(a, 0, 0)
  if (item.kind === 'stool') {
    cyl(a, mint, 0, 0.34, 0, 0.41, 0.54)
    ball(a, '#97b9a1', 0, 0.61, 0, 0.43, 0.112, 0.43)
  }
  flatten(a)
  if (item.kind === 'desk') {
    shade(a, 0.06, -0.04, 3.78, 2.88)
    shade(a, -0.91, 0.47, 1.52, 1.55)
    shade(a, 0, -0.58, 1.44, 1.38)
  } else shade(a, 0, 0, 1.47, 1.39)
  return a
}
function poster(g: T.Group, x: number, y: number, z: number, k: number) {
  const a = group(g, x, y, z)
  a.scale.setScalar(k)
  box(a, wood, 0, 0, 0, 1.63, 1.98, 0.096)
  box(a, white, 0, 0, 0.058, 1.51, 1.88, 0.03)
  box(a, '#efd9b5', 0, 0.06, 0.085, 1.27, 1.45, 0.01)
  ball(a, '#df6e43', 0.21, 0.365, 0.098, 0.286, 0.286, 0.012)
  ball(a, '#78a788', -0.235, -0.31, 0.122, 0.405, 0.407, 0.014)
  ball(a, '#335d53', 0.22, -0.42, 0.14, 0.42, 0.304, 0.013)
  box(a, white, 0, -0.783, 0.168, 1.4, 0.24, 0.015)
}
function kitchenette(a: T.Group) {
  const g = group(a, 1.9, 0, -4.87)
  for (let i = 0; i < 6; i++) {
    const x = i * 0.94 - 2
    box(g, '#65937c', x, 0.56, 0, 0.93, 1.08, 0.92, 0.031)
    box(g, '#83a890', x, 0.58, 0.46, 0.888, 0.99, 0.04)
    box(g, '#cda273', x + 0.28, 0.96, 0.5, 0.19, 0.049, 0.055)
  }
  box(g, oak, 0.35, 1.15, 0, 5.84, 0.14, 1.08, 0.05)
  // espresso machine, grinder, ceramics and a sink
  box(g, dark, -1.62, 1.66, 0, 1, 0.91, 0.64, 0.1)
  box(g, '#b5b9a4', -1.62, 1.94, 0.33, 0.96, 0.26, 0.08, 0.025)
  for (let i = 0; i < 3; i++) ball(g, i === 1 ? clay : white, -1.9 + i * 0.26, 1.94, 0.38, 0.05)
  box(g, '#7f8a82', -1.62, 1.26, 0.28, 0.98, 0.055, 0.38)
  mug(g, -1.62, 1.291, 0.313, off)
  mug(g, -0.66, 1.23, 0.1, clay)
  cyl(g, '#dbad7b', -0.21, 1.4, 0.08, 0.16, 0.36)
  cyl(g, '#74422f', -0.21, 1.61, 0.08, 0.18, 0.068)
  box(g, '#638575', 1.11, 1.23, 0.05, 1.14, 0.035, 0.59)
  cyl(g, '#c2c5ae', 1.11, 1.46, -0.28, 0.037, 0.5)
  box(g, '#c2c5ae', 1.11, 1.705, -0.12, 0.073, 0.066, 0.4)
  leaves(g, 2.62, 1.225, 0.02, 0.6, white)
  box(g, wood, -0.69, 2.55, -0.21, 3.4, 0.09, 0.5)
  books(g, -2.1, 2.602, -0.21, 5)
  for (let i = 0; i < 3; i++) cyl(g, iColor(i), -0.8 + i * 0.35, 2.76, -0.21, 0.141, 0.34)
  leaves(g, 0.655, 2.61, -0.23, 0.53)
  box(g, '#e8e5d9', 4.09, 1.34, 0, 1.32, 2.64, 1.03, 0.11)
  box(g, '#a8ad9c', 4.09, 1.74, 0.524, 1.31, 0.044, 0.035)
  box(g, '#8e988a', 3.646, 1.24, 0.55, 0.069, 0.6, 0.075)
  for (let i = 0; i < 3; i++)
    box(
      g,
      [clay, mint, '#ffcf72'][i],
      3.85 + 0.222 * i,
      2.22 - 0.093 * i,
      0.54,
      0.207,
      0.228,
      0.014,
    ).rotation.z = 0.2 * (i - 1)
}
export function architecture(period: Period = 'day') {
  const g = new T.Group()
  const glow = new T.Group()
  const night = period === 'night',
    sunset = period === 'sunset'
  const sky = night ? '#354c84' : sunset ? '#fba374' : '#9fd6ee'
  const city = night
    ? ['#192f52', '#203766', '#294273']
    : sunset
      ? ['#866b88', '#a78292', '#be8891']
      : ['#77b0c4', '#83becd', '#94cad1']
  box(g, '#bb8056', 0, -0.33, 0, 14.22, 0.61, 11.22, 0.24)
  box(g, '#f2c991', 0, -0.155, 0, 14.19, 0.29, 11.19, 0.11)
  for (let i = 0; i < 22; i++) {
    let start = -7
    for (let j = 0; start < 6.99; j++) {
      const w = Math.min(7 - start, j === 0 ? 1.38 + ((i * 1.71) % 2.44) : 3.45)
      box(
        g,
        ['#efc591', '#f5d1a0', '#f7d5a8', '#f1c996', '#f5ce9d'][(i * 7 + 3 * j) % 5],
        start + w / 2,
        -0.018,
        -5.25 + i * 0.5,
        w - 0.012,
        0.042,
        0.489,
      )
      start += w
    }
  }
  // Two cutaway walls. Sky, nearby buildings and clouds are miniature window inlays.
  box(g, '#b7cbb8', 0, 1.86, -5.54, 14.25, 3.76, 0.21, 0.064)
  box(g, '#ede1c8', -7.04, 1.86, 0, 0.21, 3.76, 11.12, 0.064)
  box(g, '#fdf2db', -7.04, 3.773, 0, 0.26, 0.098, 11.18, 0.04)
  box(g, '#dfebd6', 0, 3.773, -5.54, 14.31, 0.098, 0.28, 0.04)
  box(g, wood, 0, 0.12, -5.39, 14, 0.18, 0.13)
  box(g, wood, -6.89, 0.12, 0, 0.15, 0.18, 11)
  function glass(x: number, z: number, n: number, ry: number) {
    const a = group(g, x, 0, z, ry)
    const w = 1.54 * n
    const windowLight = group(glow, x, 0, z, ry)
    box(windowLight, sky, 0, 2.08, 0, w, 2.9, 0.04)
    for (let k = 0; k < 8; k++) {
      const t = k / 7
      const c = new T.Color(sky).lerp(new T.Color(night ? '#9182b7' : sunset ? '#ffe3ae' : '#e3f8f5'), t)
      box(windowLight, '#' + c.getHexString(), 0, 3.35 - k * 0.36, 0.023, w, 0.366, 0.004)
    }
    for (let i = 0; i < n * 3; i++) {
      const h = 0.48 + 0.148 * ((i * 13 + n) % 7)
      const cx = -w / 2 + ((i + 0.5) * w) / (3 * n)
      box(windowLight, city[i % 3], cx, 0.67 + h / 2, 0.034, 0.517, h, 0.015)
      if (i % 3 === 0) box(windowLight, city[i % 3], cx, 0.67 + h, 0.035, 0.262, 0.157, 0.013)
      for (let row = 0; row < Math.floor(h / 0.225); row++)
        for (let col = -1; col <= 1; col += 2) {
          if ((i + row * 2 + col * 3) % 4 === 0) continue
          box(
            windowLight,
            night || sunset ? ((i + row + col) % 3 ? '#ffdd8b' : '#96b3d5') : '#d0e8e7',
            cx + col * 0.107,
            0.798 + row * 0.216,
            0.046,
            0.089,
            0.113,
            0.004,
          )
        }
    }
    if (night) {
      for (let i = 0; i < n * 3; i++) {
        const px = ((i + 0.35) * w) / (3 * n) - w / 2,
          pz = 2.28 + ((i * 29 + n * 5) % 18) * 0.061
        ball(windowLight, '#fff4d2', px, pz, 0.043, 0.023, 0.028, 0.007)
        if (i % 4 === 1) box(windowLight, '#fff6cc', px, pz, 0.043, 0.015, 0.172, 0.01)
      }
    } else {
      for (let i = 0; i < n; i++) {
        const cx = 0.64 + i * 1.54 - w / 2,
          h = 2.48 + Math.sin(i * 2) * 0.31
        const cloud = sunset ? '#ffe4b4' : '#f7fffa'
        ball(windowLight, cloud, cx, h, 0.046, 0.462, 0.088, 0.009)
        ball(windowLight, cloud, cx - 0.1, h + 0.071, 0.046, 0.213, 0.125, 0.009)
      }
    }
    if (!ry) {
      const orb = night ? '#fff4c4' : sunset ? '#fff2ac' : '#ffe196'
      ball(windowLight, orb, -0.774, 2.48, 0.062, 0.272, 0.272, 0.012)
      if (night) ball(windowLight, '#505c91', -0.65, 2.556, 0.077, 0.242, 0.245, 0.011)
    }
    for (let i = 0; i <= n; i++) box(a, dark, -w / 2 + i * 1.54, 2.08, 0.096, 0.073, 2.96, 0.112)
    for (const v of [0.64, 2.91, 3.52]) box(a, dark, 0, v, 0.104, w + 0.117, 0.08, 0.126)
    box(a, oak, 0, 0.615, 0.131, w + 0.26, 0.13, 0.31)
  }
  glass(-3.73, -5.388, 4, 0)
  glass(-6.897, -1.06, 5, Math.PI / 2)
  poster(group(g, -6.89, 0, 3.88, Math.PI / 2), 0, 2.17, 0, 1.18)
  poster(g, 3.98, 2.56, -5.399, 0.81)
  kitchenette(g)
  // Pinboard and an illuminated rail above the tea counter.
  const board = group(g, 2.7, 2.008, -5.368)
  box(board, '#925f42', 0, 0, 0, 1.29, 0.731, 0.053, 0.025)
  box(board, '#d9a96d', 0, 0, 0.03, 1.205, 0.657, 0.03)
  for (let i = 0; i < 3; i++) {
    const note = group(board, -0.374 + i * 0.36, (i % 2) * 0.129 - 0.067, 0.055)
    note.rotation.z = 0.113 - i * 0.123
    box(note, [white, '#ffe385', '#89c9be'][i], 0, 0, 0, 0.302, 0.361, 0.015)
    ball(note, clay, 0, 0.12, 0.017, 0.034)
    for (let j = 0; j < 2; j++) box(note, '#a7866b', 0, 0.02 - j * 0.082, 0.011, 0.191, 0.022, 0.006)
  }
  if (period !== 'day') {
    box(glow, '#ffdb88', 1.21, 2.485, -5.057, 3.39, 0.051, 0.051)
    ball(glow, '#ffe49e', -6.12, 1.796, -1.172, 0.44, 0.071, 0.44)
  }
  // Meeting table with stationery, chairs and pendant.
  const m = group(g, -4.13, 0, -3.8)
  box(m, '#78a796', 0, 0.029, 0, 4.99, 0.048, 2.99, 0.024)
  for (const x of [-1, 1]) {
    chair(m, x, -1.01, 0, '#e6a555')
    chair(m, x, 1.03, Math.PI, '#d97c51')
    box(m, '#ac7349', x, 0.481, 0, 0.174, 0.93, 0.96)
  }
  box(m, '#f7ce92', 0, 0.97, 0, 3.92, 0.16, 1.44, 0.08)
  for (let i = 0; i < 3; i++) {
    const a = group(m, i * 1.25 - 1.23, 1.065, 0.043, Math.sin(i) * 0.3)
    box(a, white, 0, 0, 0, 0.62, 0.017, 0.77)
    box(a, iColor(i), 0, 0.013, 0.17, 0.5, 0.012, 0.259)
    box(a, '#a4b2a2', 0, 0.013, -0.16, 0.43, 0.012, 0.05)
    mug(a, 0.51, 0, -0.14, iColor(i + 1))
  }
  for (const x of [-1, 1]) {
    cyl(m, dark, x, 3.325, 0, 0.019, 0.99)
    cyl(m, '#e09546', x, 2.756, 0, 0.135, 0.38, 0.47)
    ball(glow, night ? '#ffd978' : '#fff1bf', x - 4.13, 2.572, -3.8, 0.411, 0.076, 0.412)
  }
  // Wall clock hands move independently from the static furniture.
  const dial = group(g, 5.234, 3.045, -5.318)
  cyl(dial, dark, 0, 0, 0, 0.464, 0.094).rotation.x = Math.PI / 2
  cyl(dial, white, 0, 0, 0.062, 0.412, 0.042).rotation.x = Math.PI / 2
  for (let i = 0; i < 12; i++) {
    const t = (i * Math.PI) / 6
    box(dial, dark, Math.sin(t) * 0.36, Math.cos(t) * 0.36, 0.088, 0.018, 0.063, 0.011).rotation.z = -t
  }
  ball(dial, clay, 0, 0, 0.12, 0.044)
  // Side shelving and a stack of archive boxes.
  const shelf = group(g, 6.29, 0, -2.12, -Math.PI / 2)
  for (const y of [0.15, 0.88, 1.61]) box(shelf, wood, 0, y, 0, 3.18, 0.107, 0.92)
  for (const x of [-1.53, 0, 1.53]) box(shelf, wood, x, 0.84, 0, 0.097, 1.57, 0.92)
  for (const x of [-0.75, 0.75]) {
    box(shelf, off, x, 0.51, 0, 1.12, 0.556, 0.795, 0.04)
    box(shelf, dark, x, 0.52, 0.411, 0.25, 0.067, 0.021)
    books(shelf, x - 0.61, 0.94, 0.09, 8, 0.157)
  }
  leaves(shelf, -1, 1.67, 0, 0.77, white)
  box(shelf, off, 0.67, 1.932, 0, 1.03, 0.56, 0.61, 0.06)
  box(shelf, dark, 0.67, 1.986, 0.31, 0.82, 0.061, 0.02)
  // Reading nook and striped rug.
  const nook = group(g, -5.99, 0, 1.89, Math.PI / 2)
  for (const x of [-1.33, 1.33]) for (const z of [-0.44, 0.48]) cyl(nook, wood, x, 0.13, z, 0.08, 0.26)
  box(nook, '#c95b35', 0, 0.47, 0, 3.53, 0.62, 1.52, 0.19)
  box(nook, '#df7541', 0, 1.02, -0.559, 3.61, 1.31, 0.43, 0.2)
  for (const i of [-1, 0, 1]) {
    box(nook, '#f09353', i, 0.789, 0.137, 0.988, 0.323, 1.15, 0.113)
    box(nook, '#ee8848', i, 1.259, -0.356, 0.993, 0.874, 0.344, 0.14)
  }
  for (const i of [-1, 1]) {
    box(nook, '#e77841', i * 1.65, 0.881, 0, 0.368, 0.791, 1.54, 0.17)
    box(nook, i > 0 ? mint : white, i * 1.13, 1.159, 0.119, 0.622, 0.62, 0.246, 0.12).rotation.z =
      i * -0.23
  }
  cyl(nook, wood, 0, 0.437, 1.649, 0.108, 0.81)
  cyl(nook, white, 0, 0.87, 1.649, 0.674, 0.093)
  mug(nook, 0.22, 0.927, 1.633, mint)
  leaves(nook, -0.26, 0.925, 1.694, 0.323, clay)
  lamp(g, -6.12, -1.172)
  leaves(g, -6.12, 0, 4.4, 1.57, white)
  leaves(g, 6.39, 0, 3.56, 1.14, mint)
  leaves(g, -1.094, 0, -4.72, 1.182, clay)
  cyl(g, '#cb8550', 4.566, 0.025, 3.12, 1.58, 0.04)
  cyl(g, '#fce3ac', 4.566, 0.05, 3.12, 1.52, 0.02)
  cyl(g, '#dda166', 4.566, 0.063, 3.12, 1.293, 0.009)
  cyl(g, '#ffdf9d', 4.566, 0.07, 3.12, 1.23, 0.01)
  ball(g, clay, 5.268, 0.241, 3.568, 0.167)
  // A short slatted screen separates the meeting area.
  for (let i = 0; i < 6; i++) box(g, wood, -6.69 + i * 0.229, 1.159, -2.035, 0.114, 2.29, 0.17)
  flatten(g)
  g.add(luminous(glow))
  const hands = group(g, 5.234, 3.045, -5.22)
  for (const [key, length] of [
    ['hour', 0.207],
    ['minute', 0.316],
  ] as const) {
    const hand = group(hands)
    hand.name = key
    box(hand, dark, 0, length * 0.5, 0, 0.032, length, 0.016)
    bake(hand)
  }
  shade(g, -4.08, -3.75, 5.2, 2.81, 0.058)
  shade(g, -5.78, 1.92, 2.41, 5.2)
  shade(g, -4.34, 1.92, 1.65, 1.53)
  shade(g, -6.04, 4.36, 1.85, 2.1)
  shade(g, 6.3, 3.57, 1.38, 1.8, 0.086)
  shade(g, 6.04, -2.11, 1.9, 4.52)
  shade(g, -6.1, -1.17, 1.51, 1.57)
  shade(g, 2.89, -4.5, 8.11, 2.03)
  shade(g, 5.27, 3.56, 0.65, 0.61, 0.085)
  return g
}
export function person(look: number) {
  const root = new T.Group(),
    body = group(root),
    head = group(body, 0, 1.611, 0)
  const skin = ['#ffcca0', '#ffd1a3', '#efb488', '#f7c69d', '#eab38a', '#ffce9f'][look]
  const hair = ['#512f25', '#342725', '#302421', '#703d2c', '#44322e', '#523726'][look]
  const shirt = hues[look],
    pants = ['#324750', '#445d4a', '#37404f', '#85472f', '#3a4057', '#684e41'][look]
  ball(body, shirt, 0, 1.035, 0, 0.382, 0.475, 0.308)
  cyl(body, white, 0, 1.266, 0, 0.211, 0.067)
  const limbs = [-1, 1].map((i) => {
    const arm = group(body, 0.323 * i, 1.193, 0.015)
    ball(arm, shirt, 0.036 * i, -0.16, 0, 0.128, 0.251, 0.145)
    ball(arm, skin, 0.038 * i, -0.417, 0.034, 0.113, 0.14, 0.119)
    const leg = group(root, 0.145 * i, 0.714, 0)
    ball(leg, pants, 0, -0.265, 0, 0.145, 0.369, 0.139)
    box(leg, white, 0, -0.596, 0.049, 0.274, 0.201, 0.385, 0.09)
    bake(arm)
    bake(leg)
    return { arm, leg }
  })
  ball(head, skin, 0, 0.049, 0, 0.524, 0.507, 0.487)
  ball(head, hair, 0, 0.238, -0.071, 0.567, 0.473, 0.531)
  for (const i of [-1, 1]) {
    ball(head, skin, 0.493 * i, 0, 0, 0.084, 0.113, 0.079)
    ball(head, '#34281e', 0.18 * i, 0.019, 0.454, 0.044, 0.069, 0.029)
    ball(head, white, 0.18 * i - 0.008, 0.043, 0.479, 0.014)
    ball(head, '#f29673', 0.294 * i, -0.077, 0.384, 0.073, 0.036, 0.026)
    ball(head, hair, 0.427 * i, 0.228, 0.223, 0.094, 0.238, 0.129).rotation.z = i * 0.27
    if (look === 1 || look === 4) {
      const lens = mesh(
        head,
        shape('lens', () => new T.TorusGeometry(0.143, 0.019, 6, 20)),
        dark,
        0.19 * i,
        0.029,
        0.476,
      )
      lens.rotation.y = i * 0.2
    }
  }
  if (look === 1 || look === 4) box(head, dark, 0, 0.036, 0.502, 0.106, 0.026, 0.023)
  for (const i of [-1, 1]) rod(head, '#9d4a38', [0, -0.135, 0.461], [i * 0.069, -0.107, 0.466], 0.012)
  for (let j = 0; j < 5; j++) {
    const x = j * 0.18 - 0.36
    ball(
      head,
      hair,
      x,
      0.396 + Math.sin(j * 1.7) * 0.056,
      0.354 - Math.abs(x) * 0.287,
      0.193,
      0.202,
      0.126,
    ).rotation.z = 0.4
  }
  if (look === 0 || look === 3) {
    ball(head, hair, 0, 0.566, -0.328, 0.309, 0.288, 0.26)
    ball(head, shirt, 0, 0.521, -0.178, 0.336, 0.093, 0.256)
    ball(head, hair, 0, 0.049, -0.277, 0.581, 0.573, 0.381)
    for (const i of [-1, 1]) ball(head, hair, i * 0.484, -0.051, -0.111, 0.152, 0.421, 0.235)
  }
  if (look === 2 || look === 3) {
    for (const i of [-1, 1]) {
      ball(head, dark, 0.55 * i, 0.079, 0, 0.097, 0.214, 0.211)
      ball(head, shirt, 0.612 * i, 0.076, 0.011, 0.068, 0.161, 0.17)
    }
    const hoop = mesh(
      head,
      shape('phones', () => new T.TorusGeometry(0.572, 0.044, 6, 24, Math.PI)),
      dark,
      0,
      0.104,
      0,
    )
    hoop.scale.y = 1.107
  }
  if (look === 5 || look === 1) {
    ball(head, shirt, 0, 0.516, -0.011, 0.553, 0.265, 0.51)
    ball(head, shirt, 0, 0.431, 0.339, 0.527, 0.049, 0.364)
    ball(head, white, 0, 0.768, -0.026, 0.05)
  }
  bake(head)
  bake(body)
  shade(root, 0, 0, 1.25, 1.01)
  function pose(t: number, walking: boolean, sitting: boolean, busy: boolean) {
    const swing = walking ? Math.sin(t * 9) : 0
    body.position.y =
      (sitting ? -0.081 : 0) + (walking ? Math.abs(swing) * 0.045 : 0.013 * Math.sin(t * 2.4))
    head.rotation.y = Math.sin(t * 0.913) * 0.116
    head.rotation.x = (sitting ? -0.14 : -0.085) + Math.sin(t * (busy ? 4 : 1.23)) * 0.047
    limbs.forEach(({ arm, leg }, i) => {
      const phase = i === 0 ? 1 : -1
      arm.rotation.x = sitting
        ? -1.34 + (busy ? 0.136 * Math.sin(t * 10 * phase) : 0.035 * Math.cos(t))
        : swing * 0.59 * phase - 0.12
      leg.rotation.x = sitting ? -1.39 : -swing * 0.71 * phase
      leg.position.y = sitting ? 0.734 : 0.714
    })
  }
  return { root, pose }
}
export function pet(dog: boolean) {
  const root = new T.Group(),
    head = group(root, 0, 0.625, 0.299),
    tail = group(root, 0, 0.523, -0.376)
  const coat = dog ? '#c57539' : '#ec9636',
    cream = '#fff7de'
  ball(root, coat, 0, 0.396, 0, 0.312, 0.281, 0.498)
  ball(root, cream, 0, 0.323, 0.117, 0.288, 0.206, 0.398)
  for (const i of [-1, 1])
    for (const j of [-1, 1]) ball(root, cream, i * 0.17, 0.15, j * 0.255, 0.098, 0.158, 0.103)
  ball(head, coat, 0, 0.048, 0, 0.385, 0.339, 0.313)
  for (const i of [-1, 1]) {
    const ear = cyl(head, coat, 0.241 * i, 0.382, -0.027, 0.018, 0.438, 0.167)
    ear.rotation.z = -i * 0.282
    cyl(head, '#ecac93', 0.254 * i, 0.38, 0.032, 0.001, 0.29, 0.142).rotation.z = -i * 0.282
    ball(head, cream, 0.109 * i, -0.069, 0.233, 0.181, 0.148, 0.117)
    ball(head, dark, 0.155 * i, 0.067, 0.286, 0.04, 0.049, 0.035)
  }
  if (dog) {
    ball(head, cream, 0, 0.131, 0.269, 0.066, 0.219, 0.04)
    ball(head, '#db7463', 0, -0.196, 0.284, 0.064, 0.087, 0.049)
    ball(tail, cream, 0, 0.11, -0.168, 0.116, 0.201, 0.145)
  } else {
    for (const i of [-1, 0, 1]) ball(head, '#ad622c', i * 0.083, 0.269, 0.202, 0.022, 0.085, 0.031)
    rod(tail, coat, [0, 0, 0], [0.013, 0.298, -0.308], 0.072)
    rod(tail, coat, [0, 0.29, -0.308], [0, 0.54, -0.296], 0.07)
    ball(tail, cream, 0, 0.54, -0.296, 0.074, 0.101, 0.076)
    root.scale.setScalar(0.874)
  }
  ball(head, dark, 0, -0.022, 0.352, 0.053, 0.038, 0.036)
  bake(head)
  bake(tail)
  bake(root)
  shade(root, 0, 0, 1.15, 1.57, 0)
  return {
    root,
    pose(t: number, happy: boolean) {
      tail.rotation.y = Math.sin(t * (happy ? 18 : 4)) * (happy ? 1 : 0.47)
      head.rotation.z = Math.sin(t * 1.215) * 0.154
      head.rotation.y = Math.sin(t * 1.51) * 0.312
      root.position.y = 0.09 + (happy ? Math.abs(Math.sin(7 * t)) * 0.317 : Math.sin(t * 2) * 0.009)
      root.children[root.children.length - 1].position.y = (0.088 - root.position.y) / root.scale.y
    },
  }
}

// Desk markers are modeled objects. The screen-space target remains easy
// to activate even when zoomed out, and follows the desk as the camera pans.
export function postMarker(review: boolean) {
  const a = new T.Group()
  if (review) {
    box(a, '#bc7233', 0, 0, 0, 0.805, 0.566, 0.136, 0.061)
    box(a, '#ffd678', 0, 0, 0.071, 0.764, 0.513, 0.045, 0.021)
    for (const i of [-1, 1]) {
      rod(a, '#af602b', [i * 0.357, 0.192, 0.105], [0, -0.059, 0.105], 0.025)
      rod(a, '#eda14d', [i * 0.357, -0.2, 0.105], [i * 0.107, -0.003, 0.105], 0.019)
    }
    ball(a, '#db6838', 0, -0.045, 0.134, 0.083, 0.083, 0.033)
  } else {
    ball(a, '#d75b3e', 0, 0, 0, 0.328, 0.328, 0.112)
    box(a, white, 0, 0.076, 0.114, 0.071, 0.256, 0.036, 0.016)
    ball(a, white, 0, -0.135, 0.115, 0.045)
  }
  return luminous(a)
}
