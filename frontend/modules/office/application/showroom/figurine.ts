import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import { stylizedRig } from './expressions'
import { complexion } from './contour'
import { detailedEyes, laughingMouth, detailedNose } from './details'
import { bindSculpt, surface, type FaceRange } from './sculpt'
import { anchors } from '../faceShape'

// Soft clay figurines, built entirely in code.
// The head keeps the shared face ellipsoid and feature anchors, so blinking,
// lip sync, sculpting, contours and photo portraits keep their coordinates.
// Hair is one sculpted mass grown from the skull, with grooves fanning out
// from the crown and rounded lock tips at every hairline.

type Face = Appearance['face']
type V = [number, number, number]
const smooth = T.MathUtils.smoothstep
const clamp = T.MathUtils.clamp
const lerp = T.MathUtils.lerp

export function mix(color: string, other: string, k: number) {
  return '#' + new T.Color(color).lerp(new T.Color(other), k).getHexString()
}

// Semi-axes of the skull. The front matches surface() in sculpt.ts exactly.
const SX = 0.495,
  SY = 0.505,
  FRONT = 0.464,
  BACK = 0.53

function warp(face: Face, x: number, y: number): [number, number] {
  if (face === 'round' || y >= -0.04) return [x, y]
  const k = smooth(-y, 0.04, 0.43)
  return [x * (1 + k * (face === 'oval' ? -0.18 : 0.27)), face === 'square' ? y * (1 - 0.065 * k) : y]
}

// A point on the skin for a unit direction, using the same parametrisation
// for the skull and everything grown from it.
function skin(face: Face, d: T.Vector3, out = new T.Vector3()) {
  const [x, y] = warp(face, d.x * SX, d.y * SY)
  return out.set(x, y, d.z * (d.z > 0 ? FRONT : BACK))
}
function skinNormal(face: Face, d: T.Vector3, out = new T.Vector3()) {
  const e = 0.002
  const p = skin(face, d)
  const t1 = new T.Vector3(-d.z, 0, d.x)
  if (t1.lengthSq() < 1e-6) t1.set(1, 0, 0)
  t1.normalize()
  const t2 = new T.Vector3().crossVectors(d, t1).normalize()
  const a = skin(face, d.clone().addScaledVector(t1, e).normalize()).sub(p)
  const b = skin(face, d.clone().addScaledVector(t2, e).normalize()).sub(p)
  out.crossVectors(a, b).normalize()
  if (out.dot(p) < 0) out.negate()
  return out
}
// Orientation on the face for a point given in face coordinates.
function onFace(face: Face, x: number, y: number, lift = 0) {
  const e = 0.002
  const z = surface(face, x, y)
  const p = new T.Vector3(x, y, z)
  const dx = new T.Vector3(2 * e, 0, surface(face, x + e, y) - surface(face, x - e, y))
  const dy = new T.Vector3(0, 2 * e, surface(face, x, y + e) - surface(face, x, y - e))
  const n = new T.Vector3().crossVectors(dx, dy).normalize()
  return { p: p.addScaledVector(n, lift), n }
}
function orient(g: T.BufferGeometry, at: { p: T.Vector3; n: T.Vector3 }, roll = 0) {
  g.rotateZ(roll)
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), at.n))
  g.translate(at.p.x, at.p.y, at.p.z)
  return g
}

// A tapered tube along a curve with rounded closed ends.
function sweep(points: V[], radius: (t: number) => number, segments = 20, radial = 10, squash = 1) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
  const frames = curve.computeFrenetFrames(segments, false)
  const position: number[] = [],
    index: number[] = []
  const n = new T.Vector3()
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const p = curve.getPointAt(t)
    // Round the tips: the radius falls on a quarter circle near both ends.
    const end = Math.min(t, 1 - t)
    const cap = end < 0.12 ? Math.sqrt(Math.max(0, 1 - ((0.12 - end) / 0.12) ** 2)) : 1
    const r = radius(t) * cap
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2
      n.copy(frames.normals[i])
        .multiplyScalar(Math.cos(a) * squash)
        .addScaledVector(frames.binormals[i], Math.sin(a))
      position.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r)
    }
  }
  for (let i = 0; i < segments; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j,
        b = a + radial + 1
      index.push(a, b, a + 1, b, b + 1, a + 1)
    }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

// A painted lens on the skin: rings of vertices with per-vertex colour and a
// gentle bulge. Used for eyes and cheeks; it costs no texture or draw call.
function lens(
  face: Face,
  cx: number,
  cy: number,
  w: number,
  h: number,
  lift: number,
  bulge: number,
  paint: (u: number, v: number, out: T.Color) => void,
  rings = 12,
  sectors = 36,
) {
  const position: number[] = [],
    color: number[] = [],
    index: number[] = []
  const c = new T.Color()
  for (let r = 0; r <= rings; r++) {
    const k = r / rings
    for (let s = 0; s < (r ? sectors : 1); s++) {
      const a = (s / sectors) * Math.PI * 2
      const u = k * Math.cos(a),
        v = k * Math.sin(a)
      const x = cx + u * w,
        y = cy + v * h
      const z = surface(face, x, y) + lift + bulge * Math.sqrt(Math.max(0, 1 - k * k))
      position.push(x, y, z)
      paint(u, v, c)
      color.push(c.r, c.g, c.b)
    }
  }
  for (let s = 0; s < sectors; s++) index.push(0, 1 + s, 1 + ((s + 1) % sectors))
  for (let r = 1; r < rings; r++) {
    const a0 = 1 + (r - 1) * sectors,
      b0 = 1 + r * sectors
    for (let s = 0; s < sectors; s++) {
      const s1 = (s + 1) % sectors
      index.push(a0 + s, b0 + s, b0 + s1, a0 + s, b0 + s1, a0 + s1)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

// A sheet over a (u, v) grid with thickness, closed along its open edges.
function slab(
  rows: number,
  cols: number,
  outer: (u: number, v: number) => T.Vector3,
  inner: (u: number, v: number) => T.Vector3,
) {
  const position: number[] = [],
    index: number[] = []
  const grid = (f: (u: number, v: number) => T.Vector3) => {
    const start = position.length / 3
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        const p = f(j / cols, i / rows)
        position.push(p.x, p.y, p.z)
      }
    return start
  }
  const o = grid(outer),
    n = grid(inner)
  const at = (base: number, i: number, j: number) => base + i * (cols + 1) + j
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      index.push(at(o, i, j), at(o, i + 1, j), at(o, i, j + 1))
      index.push(at(o, i + 1, j), at(o, i + 1, j + 1), at(o, i, j + 1))
      index.push(at(n, i, j), at(n, i, j + 1), at(n, i + 1, j))
      index.push(at(n, i + 1, j), at(n, i, j + 1), at(n, i + 1, j + 1))
    }
  // Stitch the four borders between the outer and inner sheets.
  const edge = (pairs: [number, number][]) => {
    for (let k = 0; k < pairs.length - 1; k++) {
      const [i0, j0] = pairs[k],
        [i1, j1] = pairs[k + 1]
      index.push(at(o, i0, j0), at(n, i0, j0), at(o, i1, j1))
      index.push(at(n, i0, j0), at(n, i1, j1), at(o, i1, j1))
    }
  }
  const range = (count: number) => Array.from({ length: count + 1 }, (_, k) => k)
  edge(range(cols).map((j): [number, number] => [rows, j]))
  edge(range(cols).map((j): [number, number] => [0, cols - j]))
  edge(range(rows).map((i): [number, number] => [i, 0]).reverse())
  edge(range(rows).map((i): [number, number] => [i, cols]))
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(position, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

// Collapsed tips and flattened rims leave vertices on zero-area triangles.
// Point those normals away from the part's centre instead of leaving them empty.
function heal(g: T.BufferGeometry) {
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  const pos = g.getAttribute('position'),
    normal = g.getAttribute('normal')
  g.computeBoundingBox()
  const centre = g.boundingBox!.getCenter(new T.Vector3())
  const n = new T.Vector3()
  for (let i = 0; i < normal.count; i++) {
    n.fromBufferAttribute(normal, i)
    if (n.lengthSq() < 1e-10) {
      n.fromBufferAttribute(pos, i).sub(centre)
      if (n.lengthSq() < 1e-10) n.set(0, 0, 1)
    }
    n.normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  }
}

const blob = (w: number, h: number, d: number, x = 0, y = 0, z = 0, seg = 20) =>
  new T.SphereGeometry(1, seg, Math.round(seg * 0.7)).scale(w, h, d).translate(x, y, z)

// Hair styles share one field: a hairline height for each direction around
// the head, a thickness, and grooves that fan out from a crown.
type Fringe = Appearance['fringe']
function hairline(a: Appearance, x: number, z: number, groove: number) {
  // Azimuth from the face: 0 in front, 1 at the ears, 2 at the back.
  const around = Math.abs(Math.atan2(x, z)) / (Math.PI / 2)
  const long = a.hair === 'long' || a.hair === 'bob'
  const nape = a.hair === 'short' ? -0.3 : a.hair === 'curly' ? -0.28 : long ? -0.34 : -0.36
  const temple = a.hair === 'curly' ? 0.02 : long ? -0.2 : 0.04
  const front = fringeLine(a.fringe, x)
  let line =
    around < 1
      ? lerp(front, temple, smooth(around, 0.42, 1))
      : lerp(temple, nape, smooth(around, 1, 1.75))
  // Lock tips hang between grooves; deeper at the forehead.
  const tip = around < 0.7 ? 0.034 : 0.016
  line -= tip * (0.5 - 0.5 * Math.cos(groove))
  return line
}
function fringeLine(fringe: Fringe, x: number) {
  switch (fringe) {
    case 'straight':
      return 0.16
    case 'side':
      // Swept from the parting on the right down to the left temple.
      return 0.15 + 0.22 * smooth(x, -0.1, 0.42) - 0.04 * smooth(-x, 0.1, 0.4)
    case 'split':
      // Curtains part high in the middle and rest just above the brows.
      return 0.34 - 0.19 * smooth(Math.abs(x), 0.0, 0.28)
    default:
      return 0.3 + 0.02 * Math.cos(x * 9)
  }
}

function hairMass(a: Appearance, capped: boolean) {
  const face = a.face
  // Only the upper part of the sphere can carry hair; curtains and tails add the rest.
  const columns = 150,
    rows = 100
  const g = new T.SphereGeometry(1, columns, rows, 0, Math.PI * 2, 0, Math.PI * 0.8)
  const pos = g.getAttribute('position')
  const lift = new Float32Array(pos.count),
    base = new Float32Array(pos.count * 3),
    normal = new Float32Array(pos.count * 3)
  const d = new T.Vector3(),
    p = new T.Vector3(),
    n = new T.Vector3()
  // The crown sits behind the top; a side parting moves it over the right brow.
  const crown = new T.Vector3(a.fringe === 'side' ? 0.28 : 0, 0.82, a.fringe === 'side' ? 0.05 : -0.42).normalize()
  const basisA = new T.Vector3(1, 0, 0).addScaledVector(crown, -crown.x).normalize()
  const basisB = new T.Vector3().crossVectors(crown, basisA)
  const lines = a.hair === 'curly' ? 0 : a.hair === 'short' ? 15 : 13
  const curls = a.hair === 'curly' ? fibonacci(130) : []
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize()
    skin(face, d, p)
    skinNormal(face, d, n)
    const q = d.clone().addScaledVector(crown, -d.dot(crown))
    const angle = Math.atan2(q.dot(basisB), q.dot(basisA))
    const fromCrown = Math.acos(clamp(d.dot(crown), -1, 1))
    // Irregular locks: the spacing wanders and each groove has its own depth.
    const phase = angle * lines + 0.55 * Math.sin(angle * 3 + 1.3) + 0.3 * Math.sin(angle * 7)
    const lock = Math.round(phase / (Math.PI * 2))
    const depth = 0.55 + 0.45 * Math.abs(Math.sin(lock * 12.9898 + 4.1))
    const line = hairline(a, p.x, p.z, phase)
    const below = p.y - line
    const cover = smooth(below, -0.018, 0.056)
    let t = 0.05 + 0.055 * smooth(d.y, -0.2, 0.75) * (a.hair === 'short' ? 0.7 : 1)
    if (a.hair === 'curly') {
      let bump = 0
      for (const c of curls) bump += Math.max(0, 1 - d.distanceToSquared(c) / 0.03) ** 2
      t = 0.095 + 0.03 * Math.min(1.4, bump) + 0.03 * smooth(d.y, 0, 0.8)
    } else {
      const fan = smooth(fromCrown, 0.1, 0.55)
      const groove = Math.pow(0.5 + 0.5 * Math.cos(phase), 5)
      // Each lock swells a little between its grooves.
      t *= 1 - 0.26 * depth * groove * fan + 0.06 * fan * (1 - groove)
      if (p.z > 0.18 && p.y > 0) t += 0.016 * smooth(p.z, 0.18, 0.4) * (1 - groove)
    }
    if (capped) t = Math.min(t, 0.03 + 0.07 * smooth(-d.y, -0.25, 0.2))
    lift[i] = -0.012 + (t + 0.012) * Math.pow(cover, 0.7)
    p.toArray(base, i * 3)
    n.toArray(normal, i * 3)
  }
  // Soften the hairline where it cuts diagonally across the grid. Two passes
  // of a small blur round off the steps and keep the wide grooves.
  const width = columns + 1
  const at = (row: number, col: number) => row * width + (((col % columns) + columns) % columns)
  for (let pass = 0; pass < 2; pass++) {
    const copy = lift.slice()
    for (let row = 1; row < rows; row++)
      for (let col = 0; col <= columns; col++) {
        let sum = 4 * copy[at(row, col)]
        sum += 2 * (copy[at(row - 1, col)] + copy[at(row + 1, col)] + copy[at(row, col - 1)] + copy[at(row, col + 1)])
        sum += copy[at(row - 1, col - 1)] + copy[at(row - 1, col + 1)] + copy[at(row + 1, col - 1)] + copy[at(row + 1, col + 1)]
        lift[row * width + col] = sum / 16
      }
  }
  for (let i = 0; i < pos.count; i++) {
    const r = lift[i]
    pos.setXYZ(
      i,
      base[i * 3] + normal[i * 3] * r,
      base[i * 3 + 1] + normal[i * 3 + 1] * r,
      base[i * 3 + 2] + normal[i * 3 + 2] * r,
    )
  }
  // Drop triangles that lie entirely inside the skull; they can never show.
  const index = g.index!
  const kept: number[] = []
  for (let k = 0; k < index.count; k += 3) {
    const a = index.getX(k),
      b = index.getX(k + 1),
      c = index.getX(k + 2)
    if (lift[a] > -0.008 || lift[b] > -0.008 || lift[c] > -0.008) kept.push(a, b, c)
  }
  // Keep only the vertices those triangles use.
  const remap = new Int32Array(pos.count).fill(-1)
  const used: number[] = []
  for (const v of kept) if (remap[v] < 0) remap[v] = used.push(v) - 1
  const compact = new T.BufferGeometry()
  const points = new Float32Array(used.length * 3)
  used.forEach((v, i) => points.set([pos.getX(v), pos.getY(v), pos.getZ(v)], i * 3))
  compact.setAttribute('position', new T.BufferAttribute(points, 3))
  compact.setIndex(kept.map((v) => remap[v]))
  compact.computeVertexNormals()
  g.dispose()
  return compact
}
function fibonacci(count: number) {
  const out: T.Vector3[] = []
  for (let i = 0; i < count; i++) {
    const y = 1 - (i + 0.5) / count * 1.7
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const a = i * 2.39996
    out.push(new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r))
  }
  return out
}

// A curtain of hair that falls from the head behind the ears and the face.
function curtain(a: Appearance) {
  const long = a.hair === 'long'
  const top = 0.06,
    bottom = long ? -0.98 : -0.44
  const lines = 16
  const surfaceAt = (u: number, v: number, inset: number) => {
    // u runs around the back from one cheek to the other.
    const angle = Math.PI + lerp(-1, 1, u) * (Math.PI - 1.22)
    const y = lerp(top, bottom, v)
    const scallop = 0.035 * (0.5 - 0.5 * Math.cos(u * lines * Math.PI * 2))
    const yy = v > 0.98 ? y - scallop : y
    const flare = long
      ? 0.555 + 0.05 * Math.sin(Math.min(1, v * 1.6) * Math.PI * 0.5) - 0.03 * smooth(v, 0.6, 1)
      : 0.56 + 0.04 * Math.sin(v * Math.PI * 0.8) - 0.07 * smooth(v, 0.82, 1)
    const groove = Math.pow(0.5 + 0.5 * Math.cos(u * lines * Math.PI * 2), 8)
    const r = flare - inset - 0.012 * groove * (1 - inset * 10)
    // Narrow towards the front so the strands sit behind the cheeks.
    const side = Math.abs(Math.sin(angle))
    return new T.Vector3(Math.sin(angle) * r * (1 - 0.04 * side), yy, Math.cos(angle) * r * (0.96 + 0.06 * side))
  }
  return slab(28, 72, (u, v) => surfaceAt(u, v, 0), (u, v) => surfaceAt(u, v, 0.075))
}

export type Figurine = {
  head: T.Mesh
  body: T.Mesh
  skirt?: T.Mesh
  accessories: (eyeLevel: number) => T.Mesh | undefined
  sculpt: ReturnType<typeof bindSculpt>
  // Shared default geometry belongs to the studio, not to one employee.
  shared?: boolean
}

export function figurine(material: T.Material, a: Appearance): Figurine {
  const parts: T.BufferGeometry[] = []
  const regions: FaceRange[] = []
  let feature: FaceRange['feature'] | undefined
  let vertex = 0
  let shine = 0
  function add(g: T.BufferGeometry, hex?: string) {
    g.deleteAttribute('uv')
    if (!g.index) {
      const count = g.getAttribute('position').count
      g.setIndex(Array.from({ length: count }, (_, i) => i))
    }
    const pos = g.getAttribute('position')
    heal(g)
    g.setAttribute('gloss', new T.BufferAttribute(new Float32Array(pos.count).fill(shine), 1))
    const colors =
      g.getAttribute('color') ?? new T.BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3)
    if (hex) {
      const c = new T.Color(hex)
      for (let i = 0; i < pos.count; i++)
        colors.setXYZ(i, c.r * colors.getX(i), c.g * colors.getY(i), c.b * colors.getZ(i))
    }
    g.setAttribute('color', colors)
    const end = vertex + pos.count
    if (feature) {
      const last = regions.at(-1)
      if (last?.feature === feature && last.end === vertex) last.end = end
      else regions.push({ feature, start: vertex, end })
    }
    vertex = end
    parts.push(g)
    return g
  }
  function finish(name: string) {
    const mesh = new T.Mesh(mergeGeometries(parts), material)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    parts.length = 0
    vertex = 0
    return mesh
  }
  const face = a.face
  const ink = mix(a.hairColor, '#1a1214', 0.55)
  const light = mix(a.hairColor, '#ffe0b8', 0.16)
  const blush = mix(a.skin, '#e0574a', 0.42)
  const capped = a.headwear === 'cap'

  // Skin: the whole skull, so nothing behind the hair can show a gap.
  if (a.contour) feature = 'skin'
  const skull = new T.SphereGeometry(1, 72, 56)
  {
    const pos = skull.getAttribute('position')
    const d = new T.Vector3(),
      p = new T.Vector3()
    for (let i = 0; i < pos.count; i++) {
      d.fromBufferAttribute(pos, i).normalize()
      skin(face, d, p)
      pos.setXYZ(i, p.x, p.y, p.z)
    }
    skull.computeVertexNormals()
  }
  add(skull, a.skin)
  if (a.contour?.refined) complexion(skull, a.skin)
  else
    for (const s of [-1, 1])
      add(
        lens(face, s * 0.262, -0.128, 0.085, 0.05, 0.0015, 0.002, (u, v, c) => {
          const k = Math.exp(-2.4 * (u * u + v * v))
          c.set(a.skin).lerp(new T.Color(blush), 0.75 * k)
        }),
      )

  feature = 'ear'
  for (const s of [-1, 1]) {
    const [ex, ey, ez] = anchors.ear
    add(blob(0.07, 0.115, 0.085, s * ex, ey, ez), a.skin)
    add(blob(0.03, 0.07, 0.05, s * (ex + 0.045), ey - 0.005, ez + 0.01), mix(a.skin, blush, 0.5))
    if (a.earrings === 'stud') add(blob(0.019, 0.019, 0.019, s * (ex + 0.055), ey - 0.085, ez + 0.02, 12), '#d8a14e')
    if (a.earrings === 'pearl') {
      add(blob(0.014, 0.014, 0.014, s * (ex + 0.05), ey - 0.085, ez + 0.02, 10), '#c8913f')
      add(blob(0.034, 0.04, 0.034, s * (ex + 0.05), ey - 0.135, ez + 0.022, 14), '#fbf2e2')
    }
  }

  feature = 'nose'
  if (a.contour?.refined) add(detailedNose(a))
  else {
    const [, ny] = anchors.nose
    const tone = mix(a.skin, '#b3503b', 0.24)
    const size = a.nose === 'button' ? [0.04, 0.03, 0.03] : a.nose === 'soft' ? [0.05, 0.022, 0.018] : [0.024, 0.02, 0.02]
    add(orient(blob(size[0], size[1], size[2], 0, 0, 0, 16), onFace(face, 0, ny, size[2] * 0.25)), tone)
  }

  feature = 'mouth'
  {
    const [, my] = anchors.mouth
    const lip = '#7d2f2c'
    if (a.mouth === 'laugh' && a.contour?.refined) add(laughingMouth(face))
    else if (a.mouth === 'laugh') {
      // An open D-shaped mouth with a soft tongue; the top edge is the lip line.
      const top = my + 0.012
      const g = add(
        lens(face, 0, top, 0.064, 0.056, 0.004, 0, (u, v, c) => {
          c.set('#5a1d24')
          if (Math.hypot(u / 0.62, (v + 0.78) / 0.42) < 1) c.set('#e5776c')
        }, 10, 32),
      )
      const pos = g.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i),
          x = pos.getX(i)
        if (y > top) pos.setXYZ(i, x, top, surface(face, x, top) + 0.004)
      }
      g.computeVertexNormals()
    } else {
      const width = a.mouth === 'calm' ? 0.04 : 0.062
      const dip = a.mouth === 'calm' ? 0.004 : 0.024
      const pts: V[] = [-1, -0.5, 0, 0.5, 1].map((t) => {
        const x = t * width
        const y = my + dip * (t * t - 0.4)
        return [x, y, surface(face, x, y) + 0.006]
      })
      add(sweep(pts, () => 0.011, 18, 8, 0.6), lip)
    }
  }

  feature = 'eye'
  {
    const [ex, ey] = anchors.eye
    if (a.eyes !== 'happy' && a.contour?.refined) for (const g of detailedEyes(a)) add(g)
    else if (a.eyes !== 'happy') {
      const round = a.eyes === 'round'
      const w = round ? 0.054 : 0.048,
        h = round ? 0.058 : 0.064
      const iris = new T.Color(a.iris)
      const deep = iris.clone().lerp(new T.Color('#140c10'), 0.72)
      const lower = iris.clone().lerp(new T.Color('#f0c49a'), 0.28)
      const glint = new T.Color('#fffaf0').multiplyScalar(1.35)
      for (const s of [-1, 1]) {
        add(
          lens(face, s * ex, ey, w, h, 0.003, 0.008, (u, v, c) => {
            const r = Math.hypot(u, v)
            // Dark rim, a warm lower iris, a pupil and two glints.
            c.copy(deep).lerp(lower, smooth(-v, -0.3, 0.75) * 0.85)
            if (Math.hypot(u, v - 0.05) < 0.4) c.lerp(new T.Color('#120a0d'), 0.85)
            if (r > 0.86) c.copy(deep).multiplyScalar(0.7)
            if (Math.hypot(u - s * 0.32, v - 0.38) < 0.28) c.copy(glint)
            if (Math.hypot(u + s * 0.3, v + 0.42) < 0.13) c.copy(glint)
          }, 14, 40),
        )
        // An upper lid line with a small flick towards the temple.
        const lid: V[] = []
        const flick = round ? 0 : 0.022
        for (let k = 0; k <= 6; k++) {
          const t = k / 6
          const ang = lerp(Math.PI * 0.95, Math.PI * 0.05, t)
          let x = s * ex + Math.cos(ang) * w * 1.08 * s
          let y = ey + Math.sin(ang) * h * 1.02
          if (t > 0.8) {
            x += s * flick * (t - 0.8) * 5
            y += flick * 0.4 * (t - 0.8) * 5
          }
          lid.push([x, y, surface(face, x, y) + 0.006])
        }
        add(sweep(lid, (t) => (round ? 0.006 : 0.0085) * (0.55 + 0.45 * Math.sin(t * Math.PI)), 18, 6, 0.7), ink)
      }
    } else
      for (const s of [-1, 1]) {
        const pts: V[] = [-1, -0.5, 0, 0.5, 1].map((t) => {
          const x = s * ex + t * 0.05
          const y = ey - 0.012 + 0.026 * (1 - t * t)
          return [x, y, surface(face, x, y) + 0.006]
        })
        add(sweep(pts, () => 0.011, 16, 8, 0.7), ink)
      }
  }

  feature = 'brow'
  {
    const [bx, by] = anchors.brow
    for (const s of [-1, 1]) {
      const rise = a.brows === 'arc' ? 0.012 : 0
      const tilt = a.brows === 'tilt' ? 0.03 : 0
      const pts: V[] = [-1, -0.5, 0, 0.5, 1].map((t) => {
        const x = s * (bx + t * 0.05)
        const y = by + rise * (1 - t * t) + tilt * t * 0.5 - 0.004 * t
        return [x, y, surface(face, x, y) + 0.006]
      })
      add(sweep(pts, (t) => 0.012 * (1 - 0.45 * t), 16, 8, 0.55), ink)
    }
  }
  feature = undefined

  // Glasses sit just in front of the eyes and hook behind the ears.
  const framesStart = parts.length
  if (a.glasses !== 'none') {
    const frame = '#2f3236'
    const [ex, ey] = anchors.eye
    for (const s of [-1, 1]) {
      const ring: V[] = []
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2
        const sx = a.glasses === 'square' ? Math.sign(Math.cos(ang)) * Math.pow(Math.abs(Math.cos(ang)), 0.35) : Math.cos(ang)
        const sy = a.glasses === 'square' ? Math.sign(Math.sin(ang)) * Math.pow(Math.abs(Math.sin(ang)), 0.35) : Math.sin(ang)
        const x = s * ex + sx * 0.094,
          y = ey - 0.006 + sy * (a.glasses === 'square' ? 0.07 : 0.088)
        ring.push([x, y, surface(face, Math.min(0.47, Math.abs(x)) * Math.sign(x), y) + 0.05])
      }
      const curve = new T.CatmullRomCurve3(ring.map((p) => new T.Vector3(...p)), true)
      add(new T.TubeGeometry(curve, 48, 0.0105, 6, true), frame)
      const ox = s * (ex + 0.094)
      add(sweep([[ox, ey + 0.01, surface(face, ox, ey) + 0.05], [s * 0.47, ey + 0.02, 0.2], [s * 0.5, ey + 0.0, 0.02]], () => 0.009, 10, 6), frame)
    }
    add(sweep([[-0.075, ey + 0.03, 0.505], [0, ey + 0.045, 0.515], [0.075, ey + 0.03, 0.505]], () => 0.009, 10, 6), frame)
  }
  const frames = parts.slice(framesStart)

  // Hair.
  shine = 1
  add(hairMass(a, capped), a.hairColor)
  if (a.hair === 'long' || a.hair === 'bob') add(curtain(a), mix(a.hairColor, ink, 0.12))
  if (a.hair === 'pony') {
    const lift = capped ? -0.2 : 0
    const tail: V[] = [
      [0, 0.3 + lift, -0.5],
      [0, 0.22 + lift, -0.66],
      [0, 0.0 + lift, -0.72],
      [0, -0.3 + lift, -0.68],
      [0, -0.54 + lift, -0.6],
    ]
    add(sweep(tail, (t) => 0.075 + 0.14 * Math.sin(Math.min(1, t * 1.25) * Math.PI) * (1 - 0.5 * t), 28, 16), a.hairColor)
    shine = 0
    add(new T.TorusGeometry(0.075, 0.028, 10, 24).rotateX(0.35).translate(0, 0.3 + lift, -0.555), a.accent)
    shine = 1
  }
  if (a.hair === 'bun') {
    const y = capped ? 0.15 : 0.5,
      z = capped ? -0.48 : -0.16
    const bun = blob(0.21, 0.2, 0.21, 0, y + 0.08, z, 32)
    // A swirl groove wraps the bun.
    const pos = bun.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i),
        py = pos.getY(i) - y - 0.08,
        pz = pos.getZ(i) - z
      const swirl = Math.pow(0.5 + 0.5 * Math.cos(Math.atan2(pz, px) * 3 + py * 22), 8)
      const k = 1 - 0.08 * swirl
      pos.setXYZ(i, px * k, py * k + y + 0.08, pz * k + z)
    }
    bun.computeVertexNormals()
    add(bun, a.hairColor)
    shine = 0
    add(new T.TorusGeometry(0.15, 0.03, 10, 28).rotateX(Math.PI / 2 - (capped ? 1.1 : 0.4)).translate(0, y - 0.07, z + (capped ? 0.06 : 0.03)), a.accent)
    shine = 1
  }
  shine = 0

  // Headwear.
  const hatStart = parts.length
  if (a.headwear === 'cap') {
    const crown = new T.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.55)
    crown.scale(0.6, 0.5, 0.62).translate(0, 0.12, -0.02)
    add(crown, a.accent)
    // Panel seams and a button.
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + Math.PI / 6
      const seam: V[] = []
      for (let j = 0; j <= 8; j++) {
        const phi = (j / 8) * Math.PI * 0.52
        seam.push([Math.sin(phi) * Math.sin(ang) * 0.605, 0.12 + Math.cos(phi) * 0.505, Math.sin(phi) * Math.cos(ang) * 0.625 - 0.02])
      }
      add(sweep(seam, () => 0.006, 12, 5), mix(a.accent, '#3a1f18', 0.35))
    }
    add(blob(0.04, 0.025, 0.04, 0, 0.625, -0.02, 12), mix(a.accent, '#3a1f18', 0.35))
    const brim = new T.CylinderGeometry(0.52, 0.52, 0.03, 48, 1, false, -Math.PI * 0.4, Math.PI * 0.8)
    brim.scale(1, 1, 1.32).translate(0, 0.075, 0.1)
    {
      // Curve the brim down at the front and the sides.
      const pos = brim.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        const z = pos.getZ(i),
          x = pos.getX(i)
        pos.setY(i, pos.getY(i) - 0.08 * Math.max(0, z - 0.45) - 0.07 * x * x)
      }
      brim.computeVertexNormals()
    }
    add(brim, mix(a.accent, '#3a1f18', 0.18))
  } else if (a.headwear === 'headset') {
    const band: V[] = []
    for (let k = 0; k <= 12; k++) {
      const ang = lerp(-1.42, 1.42, k / 12)
      band.push([Math.sin(ang) * 0.6, 0.05 + Math.cos(ang) * 0.6, -0.03])
    }
    add(sweep(band, () => 0.03, 30, 10, 0.55), '#ece3d4')
    for (const s of [-1, 1]) {
      add(new T.CylinderGeometry(0.15, 0.15, 0.09, 28).rotateZ(Math.PI / 2).translate(s * 0.555, -0.06, -0.02), '#ece3d4')
      add(new T.CylinderGeometry(0.105, 0.105, 0.03, 24).rotateZ(Math.PI / 2).translate(s * 0.607, -0.06, -0.02), a.accent)
    }
    add(sweep([[-0.6, -0.12, 0.02], [-0.5, -0.27, 0.25], [-0.2, -0.27, 0.42]], () => 0.014, 14, 6), '#3a3a3e')
    add(blob(0.03, 0.026, 0.03, -0.2, -0.27, 0.43, 12), '#3a3a3e')
  } else if (a.headwear === 'bow') {
    // Rest the bow on top of the hair, above the right temple.
    const d = new T.Vector3(0.5, 0.78, 0.25).normalize()
    const at = skin(face, d).addScaledVector(skinNormal(face, d), a.hair === 'curly' ? 0.15 : 0.11)
    for (const s of [-1, 1])
      add(blob(0.1, 0.065, 0.045, 0, 0, 0, 18).rotateZ(s * 0.35 - 0.5).translate(at.x + s * 0.075, at.y - s * 0.05, at.z), a.accent)
    add(blob(0.04, 0.045, 0.045, at.x, at.y, at.z + 0.01, 14), mix(a.accent, '#fff4d6', 0.25))
  }
  const hat = parts.slice(hatStart)
  const head = finish('custom-head')

  function accessories(eyeLevel: number) {
    const pieces = [
      ...frames.map((piece) => piece.clone().scale(0.93, 0.86, 0.96).translate(0, eyeLevel + 0.034, 0)),
      ...hat.map((piece) => piece.clone()),
    ]
    if (!pieces.length) return
    const extra = new T.Mesh(mergeGeometries(pieces), material)
    extra.castShadow = extra.receiveShadow = true
    return extra
  }
  const sculpt = bindSculpt(head.geometry, regions, a.face, a.contour)
  sculpt(a.sculpt)
  if (!a.portrait) {
    stylizedRig(head.geometry, regions)
    head.updateMorphTargets()
  }

  // Body, in torso coordinates. The neck meets the head at 1.31.
  add(new T.CylinderGeometry(0.1, 0.12, 0.26, 20).translate(0, 1.36, 0.0), a.skin)
  const cloth = a.topColor
  const seam = mix(cloth, '#2c2228', 0.3)
  // Lathe a smooth profile; dense enough to paint crisp openings into it.
  const torso = (
    profile: [number, number][],
    depth = 0.84,
    paint?: (x: number, y: number, z: number) => string | undefined,
  ) => {
    const curve = new T.SplineCurve(profile.map(([r, y]) => new T.Vector2(r, y)))
    const g = new T.LatheGeometry(curve.getPoints(profile.length * 6), 72).scale(1, 1, depth)
    if (paint) {
      const pos = g.getAttribute('position')
      const color = new Float32Array(pos.count * 3)
      const c = new T.Color()
      for (let i = 0; i < pos.count; i++) {
        c.set(paint(pos.getX(i), pos.getY(i), pos.getZ(i)) ?? cloth)
        color.set([c.r, c.g, c.b], i * 3)
      }
      g.setAttribute('color', new T.BufferAttribute(color, 3))
    }
    return g
  }
  // A gentle A-line: narrow shoulders, a soft chest and a slightly wider hem.
  const shape: [number, number][] = [
    [0.0, 0.6],
    [0.27, 0.6],
    [0.312, 0.64],
    [0.312, 0.78],
    [0.296, 0.96],
    [0.305, 1.12],
    [0.288, 1.24],
    [0.235, 1.33],
    [0.14, 1.385],
    [0.0, 1.4],
  ]
  const tee = '#f5ecdc'
  const opening =
    a.top === 'knit' ? 1.07 : a.top === 'jacket' ? 0.94 : undefined
  add(
    torso(shape, 0.84, (x, y, z) =>
      opening === undefined || z <= 0 ? undefined : mix(cloth, tee, smooth((y - opening) * 0.52 - Math.abs(x), -0.008, 0.008)),
    ),
  )
  const front = (y: number) => {
    // The front of the torso at the centre line, for trim placement.
    let r = 0.3
    for (let k = 0; k < shape.length - 1; k++)
      if (y >= shape[k][1] && y <= shape[k + 1][1])
        r = lerp(shape[k][0], shape[k + 1][0], (y - shape[k][1]) / (shape[k + 1][1] - shape[k][1]))
    return r * 0.84
  }
  const frontAt = (x: number, y: number) => {
    const r = front(y) / 0.84
    return 0.84 * Math.sqrt(Math.max(0, r * r - x * x))
  }
  // A ribbed hem band.
  const hem = torso([[0.3, 0.6], [0.318, 0.61], [0.32, 0.69], [0.31, 0.7]], 0.86)
  {
    const pos = hem.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const ang = Math.atan2(pos.getX(i), pos.getZ(i))
      const k = 1 + 0.018 * Math.pow(0.5 + 0.5 * Math.cos(ang * 36), 2)
      pos.setX(i, pos.getX(i) * k)
      pos.setZ(i, pos.getZ(i) * k)
    }
    hem.computeVertexNormals()
  }
  if (a.top !== 'jacket') add(hem, mix(cloth, '#1c1418', a.top === 'knit' ? 0.12 : 0.06))
  if (a.top === 'knit') {
    // A cardigan: V opening over a cream tee, buttons down the placket.
    const vee: V[] = [[-0.13, 1.33, front(1.33) + 0.01], [0, 1.08, front(1.08) + 0.012], [0.13, 1.33, front(1.33) + 0.01]]
    add(sweep(vee, () => 0.028, 20, 8, 0.5), mix(cloth, '#ffffff', 0.18))
    for (let k = 0; k < 3; k++) add(blob(0.019, 0.019, 0.01, 0, 1.02 - k * 0.11, front(1.02 - k * 0.11) + 0.012, 10), mix(cloth, '#4a2a1a', 0.5))
  } else if (a.top === 'shirt') {
    for (const s of [-1, 1]) {
      const flap = new T.BufferGeometry().setFromPoints([
        new T.Vector3(s * 0.02, 1.32, front(1.32) + 0.02),
        new T.Vector3(s * 0.15, 1.36, front(1.34) - 0.04),
        new T.Vector3(s * 0.085, 1.2, front(1.2) + 0.012),
      ])
      flap.setIndex(s > 0 ? [0, 2, 1] : [0, 1, 2])
      flap.computeVertexNormals()
      add(flap, '#fbf4e6')
    }
    add(new T.BoxGeometry(0.04, 0.5, 0.012).translate(0, 1.0, front(1.0) + 0.004), mix(cloth, '#ffffff', 0.12))
    for (let k = 0; k < 4; k++) add(blob(0.012, 0.012, 0.008, 0, 1.18 - k * 0.12, front(1.18 - k * 0.12) + 0.012, 8), '#fbf4e6')
    add(blob(0.05, 0.045, 0.012, 0.14, 1.12, frontAt(0.14, 1.12) - 0.002, 16), mix(cloth, '#1c1418', 0.08))
  } else if (a.top === 'jacket') {
    // A soft blazer over a cream tee: lapels, pocket flaps and one button.
    for (const s of [-1, 1]) {
      const lapel: V[] = [1.36, 1.25, 1.14, 1.03, 0.95].map((y) => {
        const x = s * ((y - 0.94) * 0.52 + 0.022)
        return [x, y, frontAt(x, y) + 0.01]
      })
      add(sweep(lapel, (t) => 0.034 * (1 - 0.55 * t), 18, 8, 0.35), mix(cloth, '#ffffff', 0.08))
      add(blob(0.065, 0.014, 0.016, s * 0.17, 0.82, frontAt(s * 0.17, 0.82) - 0.002, 16), seam)
    }
    add(blob(0.02, 0.02, 0.012, 0.03, 0.93, front(0.93) + 0.012, 10), seam)
    add(torso([[0.3, 0.6], [0.322, 0.62], [0.322, 0.66], [0.31, 0.67]], 0.86), seam)
  } else {
    // A hoodie: hood folded behind the neck, a pouch pocket and drawstrings.
    add(new T.TorusGeometry(0.2, 0.085, 14, 32, Math.PI * 1.35).rotateX(Math.PI / 2 + 0.25).rotateY(Math.PI * 0.82).translate(0, 1.38, -0.04), mix(cloth, '#ffffff', 0.04))
    add(blob(0.17, 0.08, 0.022, 0, 0.82, front(0.82) - 0.006, 24), mix(cloth, '#1c1418', 0.06))
    for (const s of [-1, 1]) {
      add(sweep([[s * 0.06, 1.33, front(1.33) + 0.02], [s * 0.07, 1.18, front(1.18) + 0.02], [s * 0.065, 1.08, front(1.08) + 0.018]], () => 0.009, 12, 6), '#f5ecdc')
      add(blob(0.013, 0.025, 0.013, s * 0.065, 1.06, front(1.06) + 0.018, 8), '#d6a85c')
    }
  }
  const body = finish('custom-body')
  if (a.bottom === 'pants') return { head, accessories, body, sculpt }
  const flare = torso([[0.0, 0.33], [0.43, 0.33], [0.44, 0.355], [0.36, 0.6], [0.31, 0.72], [0.0, 0.72]], 0.9)
  flare.translate(0, -0.72, 0)
  add(flare, a.bottomColor)
  add(torso([[0.432, -0.392], [0.446, -0.385], [0.446, -0.36], [0.432, -0.355]], 0.9), mix(a.bottomColor, '#fff1dc', 0.3))
  const skirt = finish('custom-skirt')
  return { head, accessories, body, skirt, sculpt }
}
