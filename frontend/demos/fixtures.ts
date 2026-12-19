import * as T from 'three'
import { freeShadows } from '../modules/office/application/shade'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export const white = '#fff6e1',
  wood = '#ce915b',
  oak = '#efbb80',
  dark = '#29454a',
  off = '#f2e8cf',
  mint = '#4c8977',
  clay = '#df754d'
const cache = new Map<string, T.BufferGeometry>()
const paints = new Map<string, T.MeshLambertMaterial>()
export function shape(key: string, create: () => T.BufferGeometry) {
  if (!cache.has(key)) cache.set(key, create())
  return cache.get(key)!
}
export function mesh(p: T.Object3D, g: T.BufferGeometry, c: string, x: number, y: number, z: number) {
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
export function box(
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
export function ball(
  p: T.Object3D,
  c: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h = w,
  d = w,
) {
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
export function cyl(
  p: T.Object3D,
  c: string,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  b = r,
) {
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
export function rod(p: T.Object3D, c: string, from: number[], to: number[], r: number) {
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
export function luminous(group: T.Group) {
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
export function bake(p: T.Group) {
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
export function flatten(p: T.Group) {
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
export function leaves(p: T.Group, x: number, y: number, z: number, k: number, cl = '#ecc690') {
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
export function mug(p: T.Group, x: number, y: number, z: number, c: string) {
  cyl(p, c, x, y + 0.109, z, 0.1, 0.218, 0.086)
  cyl(p, '#76432a', x, y + 0.22, z, 0.077, 0.008)
  ball(p, c, x + 0.095, y + 0.12, z, 0.055, 0.068, 0.027)
}
export function books(a: T.Group, x: number, y: number, z: number, n: number, s = 0.12) {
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
export function chair(p: T.Group, x: number, z: number, rot: number, c: string) {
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
