import * as T from 'three'
import { garment } from './garment'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import type { Studio } from './geometry'

type Limb = {
  side: number
  upper: T.Mesh
  lower: T.Mesh
  thigh: T.Mesh
  shin: T.Mesh
  shoe: T.Mesh
  sole: T.Mesh
  hand: T.Mesh
  thumb: T.Mesh
}
type Pose = {
  t: number
  stride: number
  phase: number
  gait: number
  breath: number
  posture: number
  typing: number
  speaking: number
  spread: number
  attention: number
  gesture: boolean
  meeting: boolean
}
const vec = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const up = vec(0, 1, 0)
const mix = T.MathUtils.lerp
const ease = T.MathUtils.smoothstep
const ball = (x: number, y: number, z: number, w: number, h: number, d: number) =>
  new T.SphereGeometry(1, 16, 12).scale(w, h, d).translate(x, y, z)

// Profiles run along the bone, with rounded ends under the next joint.
function section(profile: number[][]) {
  return new T.LatheGeometry(
    profile.map(([height, radius]) => new T.Vector2(radius, height)),
    20,
  )
}
function align(mesh: T.Mesh, a: T.Vector3, b: T.Vector3, width: number) {
  const axis = b.clone().sub(a)
  mesh.position.copy(a)
  mesh.scale.set(width, axis.length(), width)
  mesh.quaternion.setFromUnitVectors(up, axis.normalize())
}
// Solve the elbow or knee on the circle of intersection of two spheres.
// Project the pole onto the bend plane to keep the joint facing outwards.
export function joint(a: T.Vector3, b: T.Vector3, upper: number, lower: number, pole: T.Vector3) {
  const axis = b.clone().sub(a)
  const d = Math.max(0.001, axis.length())
  axis.divideScalar(d)
  const center = (upper * upper - lower * lower + d * d) / (2 * d)
  const bend = pole.addScaledVector(axis, -pole.dot(axis)).normalize()
  const height = Math.sqrt(Math.max(0, upper * upper - center * center))
  return a
    .clone()
    .addScaledVector(axis, d > upper + lower ? (d * upper) / (upper + lower) : center)
    .addScaledVector(bend, height)
}

// Head, hair and the close-up camera share one unit conversion.
export const naturalHeadScale = 0.342

export function naturalBody(
  a: Appearance,
  root: T.Group,
  torso: T.Group,
  head: T.Mesh,
  costume: ReturnType<Studio['costume']>,
  limbs: Limb[],
) {
  const { body, skirt } = costume
  const height = a.height / 100,
    width = a.build / 100,
    radius = Math.sqrt(width)
  const headSize = (a.head * naturalHeadScale) / 100
  head.scale.set((headSize * a.width) / 100, headSize / height, headSize)
  head.position.set(0, 1.411 + (0.47 * headSize) / height, 0.038)
  const owned = new Set<T.BufferGeometry>()
  function model(mesh: T.Mesh, g: T.BufferGeometry) {
    owned.add(g)
    mesh.geometry = g
    mesh.scale.setScalar(1)
  }
  body.geometry.dispose()
  body.geometry = garment(a)
  const pelvis = new T.Mesh(ball(0, 0, 0, 0.229, 0.142, 0.156), limbs[0].thigh.material)
  pelvis.castShadow = pelvis.receiveShadow = true
  root.add(pelvis)
  owned.add(pelvis.geometry)
  const sleeve = section([
    [-0.179, 0],
    [-0.146, 0.52],
    [-0.09, 0.89],
    [0, 1],
    [0.27, 0.96],
    [0.6, 0.88],
    [0.89, 0.82],
    [1, 0.82],
    [1.11, 0.59],
    [1.15, 0],
  ])
  const forearm = section([
    [-0.14, 0],
    [-0.11, 0.56],
    [0, 0.98],
    [0.21, 1],
    [0.53, 0.87],
    [0.85, 0.69],
    [0.88, 0.735],
    [1, 0.715],
    [1.01, 0],
  ])
  const thigh = section([
    [-0.18, 0],
    [-0.12, 0.67],
    [0, 0.96],
    [0.18, 1],
    [0.41, 0.926],
    [0.69, 0.81],
    [0.95, 0.71],
    [1.07, 0.62],
    [1.13, 0],
  ])
  const shin = section([
    [-0.13, 0],
    [-0.09, 0.64],
    [0, 0.9],
    [0.1, 0.935],
    [0.27, 1],
    [0.48, 0.92],
    [0.82, 0.75],
    [0.91, 0.797],
    [1.035, 0.79],
    [1.045, 0],
  ])
  for (const l of limbs) {
    const s = l.side
    model(l.upper, sleeve)
    model(l.lower, forearm)
    model(l.thigh, thigh)
    model(l.shin, shin)
    const fingers = [-0.048, -0.016, 0.016, 0.048].map((x, k) => {
      const length = [0.052, 0.06, 0.058, 0.048][k]
      return ball(x * s, -0.008, 0.104, 0.015, length * 0.36, length).rotateX(0.15)
    })
    model(l.hand, mergeGeometries([ball(0, 0, 0.043, 0.067, 0.034, 0.071), ...fingers]))
    model(l.thumb, ball(-0.063 * s, -0.008, 0.047, 0.024, 0.026, 0.05))
    const loafer = a.shoes === 'loafers'
    model(
      l.shoe,
      mergeGeometries([
        ball(0, 0.098, 0.006, 0.087, 0.078, 0.12),
        ball(0, 0.071, 0.091, 0.096, loafer ? 0.05 : 0.061, 0.152),
      ]),
    )
    model(l.sole, ball(0, 0.027, 0.069, 0.097, 0.027, 0.178))
  }

  function pose({
    t,
    stride,
    phase,
    gait,
    breath,
    posture: f,
    typing,
    speaking,
    spread,
    attention,
    gesture,
    meeting,
  }: Pose) {
    const mid = 4 * f * (1 - f)
    const hipY = mix(1.252 * height, 0.707, f) + 0.024 * Math.abs(stride)
    const hipZ = 0.134 * mid - 0.024 * f
    const shift = 0.031 * stride
    torso.position.set(shift, hipY - 0.66 * height + breath, hipZ)
    torso.rotation.set(
      0.105 * mid + 0.052 * typing + 0.053 * speaking,
      0.061 * stride + 0.13 * attention,
      -0.016 * stride,
    )
    pelvis.position.set(shift, hipY + 0.015, hipZ)
    pelvis.scale.set(width, 1, radius)
    if (skirt) {
      skirt.position.set(shift, hipY + 0.089, hipZ)
      skirt.rotation.x = -f * 1.39
      skirt.scale.set(0.782 * width, 1.29 + 0.16 * f, 0.56 - 0.107 * f)
    }
    for (const l of limbs) {
      const s = l.side
      const swing = stride * s,
        lift = gait * Math.max(0, s * Math.cos(phase))
      const hip = vec(0.112 * s * width + shift, hipY, hipZ)
      const ankle = vec(0.128 * s, 0.124 + 0.102 * lift, mix(0.302 * swing, 0.555, f))
      const knee = joint(hip, ankle, 0.58 * height, 0.552 * height, vec(0.041 * s, 0, 1))
      align(l.thigh, hip, knee, 0.116 * radius)
      align(l.shin, knee, ankle, 0.085 * radius)
      l.shoe.position.set(ankle.x, ankle.y - 0.124, ankle.z)
      l.shoe.rotation.set(0.24 * lift, s * 0.07, 0)
      l.shoe.position.y += 0.046 * lift
      l.sole.position.copy(l.shoe.position)
      l.sole.rotation.copy(l.shoe.rotation)

      const shoulder = vec(0.232 * s * width, 1.191 * height, 0.004)
        .applyQuaternion(torso.quaternion)
        .add(torso.position)
      const tap = Math.sin(16 * t + s * 1.52)
      const wrist = vec(
        s * mix(0.317 * width, 0.206, f) + 0.034 * typing * Math.sin(4 * t + s),
        mix(1.026 * height + 0.089 * Math.abs(swing), 1.102, f) +
          0.043 * typing * tap +
          0.095 * mid,
        mix(0.029 - 0.344 * swing, 0.626, f) + typing * (0.039 + 0.027 * Math.cos(8 * t + s)),
      )
      if (!meeting && !gesture) {
        wrist.z -= 0.333 * f * (1 - typing)
        wrist.y -= 0.181 * f * (1 - typing)
      }
      if (s < 0 && speaking > 0)
        wrist.lerp(
          vec(-0.37, 1.29, 0.52),
          Math.max(spread, 0.48 * speaking * Math.max(0, Math.cos(2.7 * t))),
        )
      if (s > 0 && (gesture || speaking > 0)) {
        wrist.lerp(
          vec(0.356 + 0.052 * Math.sin(3 * t), 1.51 + 0.071 * Math.sin(5 * t), 0.414),
          gesture && !speaking ? 1 : speaking,
        )
      }
      const elbow = joint(shoulder, wrist, 0.391 * height, 0.371 * height, vec(0.21 * s, -0.69, -1))
      align(l.upper, shoulder, elbow, 0.087 * radius)
      align(l.lower, elbow, wrist, 0.074 * radius)
      l.hand.position.copy(wrist)
      l.hand.rotation.set(
        mix(1.39 + 0.49 * swing, 0.121 - 0.072 * tap * typing, f) -
          0.46 * speaking * (s > 0 ? 1 : 0),
        -0.13 * s - 0.42 * spread * s,
        -s * (1 - f) * 1.25,
      )
      l.thumb.position.copy(wrist)
      l.thumb.rotation.copy(l.hand.rotation)
    }
  }
  return {
    pose,
    dispose() {
      owned.forEach((g) => g.dispose())
      pelvis.removeFromParent()
    },
  }
}
