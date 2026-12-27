import * as T from 'three'
import type { Period } from './studio'

// Elliptical cross sections from fingertip to wrist, in centimetres.
// The narrow radii at the joints make a bent finger continuous through the knuckles.
type Ring = [x: number, y: number, z: number, width: number, depth: number]
function surface(rings: Ring[]) {
  const points: number[] = [], indices: number[] = []
  const sides = 20
  for (const [i, [x, y, z, w, d]] of rings.entries()) {
    const a = rings[Math.max(0, i - 1)], b = rings[Math.min(i + 1, rings.length - 1)]
    const axis = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()
    const rotate = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), axis)
    for (let j = 0; j < sides; j++) {
      const angle = j * Math.PI * 2 / sides
      const p = new T.Vector3(w * Math.cos(angle), d * Math.sin(angle), 0).applyQuaternion(rotate)
      points.push(x + p.x, y + p.y, z + p.z)
      if (i) {
        const n = (i - 1) * sides + j, m = (i - 1) * sides + (j + 1) % sides
        indices.push(n, m, n + sides, m, m + sides, n + sides)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export class PatrolHands {
  readonly scene = new T.Scene()
  readonly camera = new T.PerspectiveCamera(56, 1, 0.5, 180)
  private readonly hands: T.Group[] = []
  private readonly fill = new T.HemisphereLight(0xfffcf4, 0xffd4be, 1.54)
  private readonly key = new T.DirectionalLight(0xffe9cf, 2.05)
  private readonly geometries = new Set<T.BufferGeometry>()
  private readonly paints = new Map<string, T.MeshStandardMaterial>()
  constructor(skin: string, jacket: string, trim: string) {
    this.key.position.set(-3, 6, -2)
    const rim = new T.DirectionalLight(0xfff1d9, 0.78)
    rim.position.set(4, 1, 5)
    this.scene.add(this.key, this.fill, rim)
    const ball = new T.SphereGeometry(1, 20, 14)
    const cylinder = new T.CylinderGeometry(1, 1, 1, 40)
    const mesh = (parent: T.Group, geometry: T.BufferGeometry, color: string) => {
      this.geometries.add(geometry)
      let paint = this.paints.get(color)
      if (!paint) {
        paint = new T.MeshStandardMaterial({ color, roughness: color === trim ? 0.37 : 0.79 })
        this.paints.set(color, paint)
      }
      const part = new T.Mesh(geometry, paint)
      parent.add(part)
      return part
    }
    const hand = new T.Group()
    mesh(hand, surface([
      [0, 0, -10.3, 0, 0], [0, 0, -9.5, 3.7, 1.07], [0, 0, -8.6, 4.23, 1.55],
      [0, -0.04, -6, 4.15, 1.74], [-0.3, -0.17, -3.7, 3.82, 1.97],
      [0, 0, -0.7, 3.18, 1.86], [0, 0, 3.1, 3.17, 2.16], [0, 0, 8, 3.6, 2.57],
    ]), skin)
    for (const [i, length] of [7.25, 7.85, 7.29, 5.91].entries()) {
      const x = (i - 1.5) * 2.04, r = [1.02, 1.07, 0.99, 0.87][i]
      const bend = 0.32 + i * 0.22
      const z = -8.7 + Math.abs(x) * 0.12
      const ring = (u: number, drop: number, width: number): Ring =>
        [x * (1 + u * 0.14), 0.2 - drop * bend, z - length * u, r * width, r * width * 0.95]
      mesh(hand, surface([ring(0.96, 3.85, 0), ring(0.95, 3.51, 0.58), ring(0.92, 3.03, 0.83),
        ring(0.8, 1.78, 0.87), ring(0.62, 0.68, 0.87), ring(0.5, 0.16, 0.97),
        ring(0.38, 0.01, 0.96), ring(0.09, -0.12, 1.09), ring(-0.21, 0, 1.02)]), skin)
      const nail = mesh(hand, ball, '#ffd2b1')
      nail.position.set(x * 1.12, 0.9 - 2.1 * bend, z - length * 0.895)
      nail.scale.set(r * 0.58, 0.14, 0.76)
      nail.rotation.x = -Math.atan(bend * 1.36)
    }
    mesh(hand, surface([
      [-5.94, -1.13, -10.43, 0, 0], [-6, -1.24, -10.06, 0.86, 0.88],
      [-6.13, -1.42, -9.36, 1.09, 1.13], [-6.08, -1.48, -7.86, 1.06, 1.07],
      [-5.95, -1.48, -7.24, 1.16, 1.16], [-5.01, -1.14, -5, 1.34, 1.39],
      [-3.05, -0.85, -3.3, 1.6, 1.62], [-1.52, -0.62, -2.38, 1.44, 1.29],
    ]), skin)
    const thumb = mesh(hand, ball, '#ffd2b1')
    thumb.position.set(-6.94, -0.92, -9.21)
    thumb.rotation.z = 1.05
    thumb.scale.set(0.7, 0.16, 0.81)
    const band = (color: string, ...profile: [number, number, number][]) =>
      mesh(hand, surface(profile.map(([z, w, h]) => [0, 0, z, w, h])), color)
    band(jacket, [5, 3.4, 2.5], [5.3, 4.13, 3.28], [8, 4.46, 3.72], [8.4, 5, 4.4],
      [10, 5.62, 4.81], [12, 5.33, 4.44], [15, 5.96, 5.3], [30, 7.4, 6.6])
    band('#152f33', [4.75, 3.31, 2.43], [4.9, 3.97, 3.17], [5.32, 4.15, 3.31])
    band(trim, [6.3, 4.32, 3.51], [6.64, 4.36, 3.55])
    band('#f9ebd1', [6.88, 4.39, 3.59], [7.12, 4.42, 3.62])
    const left = hand.clone()
    left.scale.x = -1
    this.hands.push(left, hand)
    this.scene.add(left, hand)
    // A watch on the left wrist also makes handedness clear when turning.
    mesh(left, surface([[0, 0, 0.85, 3.33, 2.09], [0, 0, 1.1, 3.52, 2.26],
      [0, 0, 3.35, 3.56, 2.44], [0, 0, 3.59, 3.42, 2.33]]), '#263337')
    const watch = new T.Group()
    watch.position.set(0, 2.15, 2.24)
    left.add(watch)
    const disk = (color: string, y: number, r: number, d: number) => {
      const item = mesh(watch, cylinder, color)
      item.position.y = y
      item.scale.set(r, d, r)
      return item
    }
    disk('#243130', 0, 2.17, 0.7)
    disk(trim, 0.38, 2.18, 0.21)
    disk('#113337', 0.5, 1.96, 0.11)
    const bar = new T.BoxGeometry()
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6
      const mark = mesh(watch, bar, '#fbefda')
      mark.position.set(1.65 * Math.sin(a), 0.58, 1.65 * Math.cos(a))
      mark.rotation.y = a
      mark.scale.set(0.1, 0.05, i % 3 ? 0.19 : 0.34)
    }
    for (const [angle, length] of [[-2.12, 1.07], [2.23, 1.46]]) {
      const needle = mesh(watch, bar, '#fbefda')
      needle.position.set(0.5 * length * Math.sin(angle), 0.63, 0.5 * length * Math.cos(angle))
      needle.rotation.y = angle
      needle.scale.set(0.12, 0.08, length)
    }
    disk(trim, 0.69, 0.14, 0.08)
  }

  pose(aspect: number, time: number, swing: number, pace: number, period: Period) {
    const narrow = Math.min(1, aspect / 1.32)
    this.camera.aspect = aspect
    this.camera.updateProjectionMatrix()
    this.fill.intensity = period === 'night' ? 0.83 : 1.54
    this.key.intensity = period === 'night' ? 0.87 : 2.05
    this.key.color.set(period === 'day' ? 0xffeccf : 0xffbe8c)
    for (const [index, hand] of this.hands.entries()) {
      const side = index ? 1 : -1, step = side * swing
      const z = 42 / Math.pow(narrow, 0.62)
      const half = z * 0.532
      const breathe = Math.sin(time * 1.84 + side * 0.24)
      hand.position.set(side * (half * aspect * 0.605 - step * 1.35),
        -half * (0.724 + 0.038 * side - 0.086 * (1 - narrow)) + step * 2.4 + breathe * 0.34 + pace * 1.1, -z - step * 3)
      hand.rotation.set(0.235 + step * 0.078 + pace * 0.12, side * (0.32 + step * 0.08),
        side * (0.17 - side * 0.096 + breathe * 0.025 + step * 0.062), 'YXZ')
    }
  }
  draw(renderer: T.WebGLRenderer) {
    const clear = renderer.autoClear
    renderer.autoClear = false
    try {
      renderer.clearDepth()
      renderer.render(this.scene, this.camera)
    } finally { renderer.autoClear = clear }
  }
  dispose() {
    this.geometries.forEach(g => g.dispose())
    this.paints.forEach(p => p.dispose())
    this.scene.clear()
  }
}
