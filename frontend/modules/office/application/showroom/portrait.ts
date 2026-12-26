import * as T from 'three'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import type { Feature } from '../../../../../shared/domain/office/face'
import {
  clamp,
  columns,
  rows,
  smooth,
  textureHeight,
  textureWidth,
  type Surface,
} from '../photo/surface'
import { expressionRig } from './expressions'
import { shapeOf } from '../faceShape'
import { strands } from './strands'
import { neutral } from '../../../../../shared/domain/office/contour'

const ring = columns + 27

function skin(a: Appearance, surface: Surface) {
  const texture = new T.DataTexture(surface.pixels, textureWidth, textureHeight, T.RGBAFormat)
  texture.colorSpace = T.SRGBColorSpace
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  const tint = new T.Color(a.skin)
  const base = new T.Color(surface.fit.skin)
  for (const channel of ['r', 'g', 'b'] as const)
    tint[channel] = clamp(tint[channel] / Math.max(0.01, base[channel]), 0.13, 4)
  const material = new T.MeshStandardMaterial({
    map: texture,
    color: tint,
    roughness: 0.79,
    side: T.DoubleSide,
    emissiveMap: texture,
    emissive: tint,
    emissiveIntensity: 0.16,
    vertexColors: true,
    bumpMap: a.contour?.refined ? texture : null,
    bumpScale: 0.0025,
  })
  const geometry = new T.BufferGeometry()
  const position = new T.BufferAttribute(new Float32Array((rows * ring + 2) * 3), 3)
  const uv = new T.BufferAttribute(new Float32Array(position.count * 2), 2)
  const color = new T.BufferAttribute(new Float32Array(position.count * 3).fill(1), 3)
  const index: number[] = []
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < ring; j++) {
      const n = i * ring + j,
        m = i * ring + ((j + 1) % ring)
      const u = j < columns ? 0.5 + 0.5 * Math.sin((j / (columns - 1) - 0.5) * Math.PI) : 1
      if (j < columns) uv.setXY(n, u, i / (rows - 1))
      else {
        const rear = (j - columns + 1) / (ring - columns + 1)
        uv.setXY(
          n,
          rear < 0.5 ? 1 : 0,
          (i / (rows - 1)) * smooth((Math.abs(rear - 0.5) - 0.04) * 3.5),
        )
      }
      if (i < rows - 1) index.push(n, n + ring, m, m, n + ring, m + ring)
      if (i === 0) index.push(n, m, rows * ring)
      if (i === rows - 1) index.push(m, n, rows * ring + 1)
      if (a.iris !== surface.fit.iris && j < columns) {
        const k = (i * columns + j) * 3
        for (const target of surface.targets)
          if (target.feature === 'eye') {
            const d = Math.hypot(surface.points[k] - target.x, surface.points[k + 1] - target.y)
            const c = new T.Color(1, 1, 1).lerp(
              new T.Color(a.iris).multiplyScalar(3),
              smooth((0.043 - d) / 0.022) * 0.77,
            )
            color.setXYZ(n, c.r, c.g, c.b)
          }
      }
    }
  }
  geometry.setAttribute('position', position)
  geometry.setAttribute('uv', uv)
  geometry.setAttribute('color', color)
  geometry.setIndex(index)
  const mesh = new T.Mesh(geometry, material)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.name = 'portrait-skin'
  return { mesh, position, texture }
}

const sizes: Record<Feature, [number, number]> = {
  eye: [0.126, 0.062],
  brow: [0.152, 0.064],
  nose: [0.104, 0.086],
  mouth: [0.208, 0.089],
  ear: [0.04, 0.09],
}
const gaussian = (x: number, y: number) => Math.exp(-(x * x + y * y))

export function portrait(head: T.Mesh, a: Appearance, surface: Surface) {
  const { mesh, position, texture } = skin(a, surface)
  const hair = strands(
    a,
    a.hair === surface.fit.hair ? surface.locks : { ...surface.locks, part: 0 },
  )
  const neck = new T.Mesh(
    new T.SphereGeometry(1, 24, 16),
    new T.MeshStandardMaterial({ color: a.skin, roughness: 0.84 }),
  )
  neck.scale.set(0.151, 0.21, 0.154)
  neck.position.set(0, -0.359, -0.014)
  head.add(neck)
  const targets = new Map<string, T.Vector3>()
  head.userData.targets = targets
  const ears = [-1, 1].map((sign) => {
    const group = new T.Group()
    const outer = new T.Mesh(
      new T.SphereGeometry(1, 20, 16),
      new T.MeshStandardMaterial({ color: a.skin }),
    )
    outer.scale.set(0.058, 0.105, 0.055)
    group.add(outer)
    const inner = new T.Mesh(
      new T.SphereGeometry(1, 16, 10),
      new T.MeshStandardMaterial({ color: new T.Color(a.skin).multiplyScalar(0.61) }),
    )
    inner.scale.set(0.028, 0.061, 0.025)
    inner.position.set(0.021 * sign, 0.009, 0.031)
    group.add(inner)
    if (a.earrings !== 'none') {
      const stud = new T.Mesh(
        new T.SphereGeometry(a.earrings === 'pearl' ? 0.029 : 0.017, 14, 10),
        new T.MeshStandardMaterial({
          color: a.earrings === 'pearl' ? '#fff5de' : '#e3b661',
          roughness: 0.28,
        }),
      )
      stud.position.set(sign * 0.021, -0.079, 0.037)
      group.add(stud)
    }
    head.add(group)
    return { group, sign }
  })
  head.geometry.setDrawRange(0, 0)
  head.add(mesh, hair)
  const { fit, points } = surface
  const nose = surface.targets.find((t) => t.feature === 'nose')!
  const mouth = surface.targets.find((t) => t.feature === 'mouth')!
  function sculpt(edits: Appearance['sculpt'], contour?: Appearance['contour']) {
    const c = contour ?? neutral
    const fields = surface.targets.map((t) => {
      const f = t.feature
      const before = shapeOf(f, t.sign, fit.sculpt)
      const now = shapeOf(f, t.sign, edits)
      const [rx, ry] = sizes[f]
      const dx = (now.x - before.x) * 0.68,
        dy = (now.y - before.y) * 0.68
      const preset =
        f === 'eye'
          ? a.eyes !== fit.eyes
          : f === 'brow'
            ? a.brows !== fit.brows
            : f === 'nose'
              ? a.nose !== fit.nose
              : a.mouth !== fit.mouth
      const sx =
        (now.width - before.width) * 0.52 +
        (preset && f === 'nose' ? (a.nose === 'button' ? 0.14 : -0.09) : 0)
      const sy =
        (now.height - before.height) * 0.52 +
        (preset && f === 'eye'
          ? a.eyes === 'happy'
            ? -0.31
            : 0.12
          : preset && f === 'mouth'
            ? a.mouth === 'laugh'
              ? 0.24
              : -0.21
            : 0)
      const tilt =
        (now.angle - before.angle) * 0.5 +
        (preset && f === 'brow' && a.brows === 'tilt' ? 0.14 * t.sign : 0)
      const shape =
        (now.shape - before.shape) * 0.5 +
        (preset && f === 'mouth'
          ? a.mouth === 'calm'
            ? -0.84
            : 0.43
          : preset && f === 'brow'
            ? a.brows === 'flat'
              ? -0.65
              : 0.39
            : 0)
      targets.set(f + t.sign, new T.Vector3(t.x + dx, t.y + dy, t.z))
      return { t, rx, ry, dx, dy, sx, sy, tilt, shape }
    })
    const outline = (v: string) => (v === 'oval' ? -0.06 : v === 'square' ? 0.084 : 0)
    for (let row = 0; row < rows; row++) {
      const start = row * ring
      for (let col = 0; col < columns; col++) {
        const k = (row * columns + col) * 3,
          x = points[k],
          y = points[k + 1],
          z = points[k + 2]
        const lower = smooth((-y - 0.05) / 0.32)
        let px = x * (1 + (outline(a.face) - outline(fit.face) + c.jaw * 0.0011) * lower)
        let py = y - c.length * 0.00046 * lower
        let pz =
          z +
          smooth(z / 0.24) *
            0.00046 *
            (c.bridge * gaussian(x / 0.064, (y - nose.y - 0.104) / 0.124) +
              c.tip * gaussian((x - nose.x) / 0.069, (y - nose.y) / 0.064) +
              c.lip * gaussian((x - mouth.x) / 0.146, (y - mouth.y) / 0.081) +
              c.cheek * gaussian((Math.abs(x) - 0.208) / 0.14, y / 0.121) +
              c.chin * gaussian(x / 0.19, (y + 0.36) / 0.104))
        for (const { t, rx, ry, dx, dy, sx, sy, tilt, shape } of fields) {
          const u = x - t.x,
            v = y - t.y
          const q = (u / rx) ** 2 + (v / ry) ** 2
          if (q > 4) continue
          const weight = Math.exp(-q * q * 0.65) * smooth(z / 0.23)
          px += weight * (dx + sx * u - tilt * v)
          py +=
            weight *
            (dy +
              sy * v +
              tilt * u +
              shape *
                (t.feature === 'brow'
                  ? 0.032 * (1 - q)
                  : t.feature === 'mouth'
                    ? 0.051 * q
                    : t.feature === 'eye'
                      ? v * 0.3
                      : 0))
          if (t.feature === 'nose') pz += weight * shape * 0.046
        }
        position.setXYZ(start + col, px, py, pz)
      }
      // Complete each cross section behind the ears and close both poles.
      const edge = start + columns - 1,
        r = position.getX(edge)
      const depth = 0.471 * Math.pow(smooth((rows - 1 - row) / 34) * smooth((row + 5) / 25), 0.4)
      for (let j = columns; j < ring; j++) {
        const angle = ((j - columns + 1) * Math.PI) / (ring - columns + 1)
        const d = Math.sin(angle)
        position.setXYZ(
          start + j,
          r * Math.cos(angle),
          position.getY(edge) +
            0.066 * d * d * smooth((row - 53) / 26) * smooth((rows - 1 - row) / 9),
          position.getZ(edge) - depth * d,
        )
      }
    }
    position.setXYZ(rows * ring, 0, 0.49, 0.091)
    position.setXYZ(rows * ring + 1, 0, position.getY((rows - 1) * ring), 0.267)
    position.needsUpdate = true
    mesh.geometry.computeVertexNormals()
    const normal = mesh.geometry.getAttribute('normal')
    // Soften the join between the measured front and the less dense rear arc.
    for (let i = 1; i < rows - 1; i++)
      for (const j of [0, columns - 1]) {
        const k = i * ring + j,
          dir = j === 0 ? 1 : -1
        const n = new T.Vector3().fromBufferAttribute(normal, k - dir)
        const m = new T.Vector3().fromBufferAttribute(normal, k + dir * 5)
        for (let t = 0; t < 5; t++) {
          const v = n
            .clone()
            .lerp(m, (t + 1) / 6)
            .normalize()
          normal.setXYZ(k + t * dir, v.x, v.y, v.z)
        }
      }
    mesh.geometry.computeBoundingSphere()
    for (const { group, sign } of ears) {
      const q = shapeOf('ear', sign, edits)
      group.position.set(sign * 0.373 + q.x - q.cx, q.y - q.cy - 0.01, 0.028)
      group.rotation.z = q.angle
      group.scale.set(q.width, q.height, 1 + q.shape * 0.36)
      targets.set('ear' + sign, group.position)
    }
  }
  sculpt(a.sculpt, a.contour)
  const animate = expressionRig(mesh, surface, hair)
  return {
    animate,
    sculpt,
    dispose() {
      texture.dispose()
      hair.material.map?.dispose()
      for (const item of [mesh, hair, neck, ...ears.map((e) => e.group)]) {
        item.removeFromParent()
        item.traverse((child) => {
          if (child instanceof T.Mesh) {
            child.geometry.dispose()
            child.material.dispose()
          }
        })
      }
      delete head.userData.targets
    },
  }
}
