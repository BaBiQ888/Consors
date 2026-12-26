import * as T from 'three'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import { clamp, smooth, type Surface } from '../photo/surface'

const { sin, cos, PI } = Math
const vec = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const noise = (i: number) => {
  const n = sin(i * 126.24 + 70.42) * 1347.16
  return n - Math.floor(n)
}

// One repeatable grain field follows the sweep's UVs. Short cuts instead use
// two-dimensional stippling, so the crown has no artificial centre part.
function grain(cropped: boolean, glint: number) {
  const w = 768,
    h = 128
  const data = new Uint8Array(w * h * 4)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4
      const u = i + 1.8 * sin(j * 0.096 + i * 0.11)
      const striation = 0.43 * noise(i) + 0.12 * sin(0.46 * u) + 0.19 * noise(Math.floor(u * 0.32))
      const shine = (0.062 + 0.132 * glint) * sin(j * 0.13 + i * 0.057)
      const n = cropped ? 0.53 + 0.52 * noise(k) : 0.51 + striation + shine + 0.067 * noise(k)
      const value = clamp(n) * 255
      data.set([value, value, value, 255], k)
    }
  const map = new T.DataTexture(data, w, h, T.RGBAFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// One indexed mesh for the scalp, flowing side panels, fine flyaways and ties.
export function strands(a: Appearance, profile: Surface['locks']) {
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    uv: number[] = []
  const tone = new T.Color(a.hairColor)
  const natural = a.bodyStyle !== 'classic'
  const loose = ['long', 'bob', 'curly'].includes(a.hair)
  const cascade = natural && loose && a.hair !== 'bob'
  const cropped = a.hair === 'short' && a.fringe === 'none'
  const cap = a.headwear === 'cap'
  const wave = a.hair === 'curly' ? 1.56 : profile.wave
  const lift = cap ? -0.068 : 0.033 * profile.lift
  const radius = 0.405 + 0.018 * profile.volume
  const part = a.fringe === 'side' ? -0.124 : a.fringe === 'split' ? profile.part : 0
  function grid(
    rows: number,
    columns: number,
    at: (i: number, j: number) => [T.Vector3, number],
    repeat = 1,
  ) {
    const start = positions.length / 3
    for (let j = 0; j <= columns; j++)
      for (let i = 0; i <= rows; i++) {
        const index = start + j * (rows + 1) + i
        const [p, value] = at(i / rows, j / columns)
        positions.push(p.x, p.y, p.z)
        uv.push((j / columns) * repeat, (i / rows) * (cropped ? 2.7 : 1))
        colors.push(tone.r * value, tone.g * value, tone.b * value)
        if (i && j)
          indices.push(
            index - rows - 2,
            index - 1,
            index,
            index - rows - 2,
            index,
            index - rows - 1,
          )
      }
  }
  const crown = 0.547 + lift
  const brow =
    a.fringe === 'straight' ? 0.248 : a.fringe === 'side' ? 0.323 : cropped ? 0.367 : 0.407
  grid(36, 168, (t, k) => {
    const theta = k * PI * 2
    const front = smooth((cos(theta) + 0.03) / 0.81)
    const line =
      -0.315 +
      0.32 * smooth((cos(theta) + 0.8) / 0.77) +
      front * brow -
      0.011 * Math.cos(theta * 4) +
      0.006 * sin(theta * 17)
    const phi = t * Math.acos((line - 0.047) / crown)
    const s = Math.pow(sin(phi), 0.81)
    const p = vec(
      radius * sin(theta) * s,
      0.047 + crown * cos(phi),
      (0.519 - 0.051 * front * smooth((t - 0.81) / 0.19)) * cos(theta) * s - 0.019,
    )
    const variation = cropped
      ? noise(k * 142 + t * 71)
      : sin(55 * theta - 3 * t) + 0.35 * sin(38 * theta + 7 * t)
    p.multiplyScalar(1 + (cropped ? 0.022 : 0.007) * variation)
    return [p, (cropped ? 0.82 + 0.51 * variation : 0.76 + 0.142 * variation) * (1 - 0.26 * t)]
  })

  // The surface flows continuously from the parting across the temples and
  // behind the shoulders. Each section is shared by the solid mass and wisps.
  for (const side of [-1, 1]) {
    if (cropped || (cap && !loose)) continue
    const curves = new Map<number, T.CatmullRomCurve3>()
    function section(f: number) {
      let curve = curves.get(f)
      if (curve) return curve
      const sweep = Math.sin(clamp(f / 0.59) * PI * 0.5)
      const back = smooth((f - 0.51) / 0.49)
      const x = 1 - back
      const z = 0.372 * Math.cos(f * PI) - 0.054 * f
      const height =
        0.396 + lift + 0.209 * sin(f * PI) - 0.074 * back + 0.011 * side * sin(8 * f + 0.44)
      const width = 0.031 * profile.volume
      const fringe =
        (a.fringe === 'straight' ? 0.143 : a.fringe === 'side' ? 0.069 : 0) * (1 - sweep)
      const length = a.hair === 'bob' ? 0.527 : cascade ? 1.31 + 0.12 * profile.volume : 0.782
      const root = part * (1 - f) + 0.012 * sin(9 * f) + 0.008 * side * sin(f * 11)
      const controls = [
        vec(root - side * 0.003, height - 0.009 - fringe, z - 0.018),
        vec(root * 0.79 + side * 0.106 * x, height + 0.018 - fringe, z + 0.016),
        vec(root * 0.32 + side * (0.19 + 0.047 * sweep) * x, height - 0.01 - fringe, z + 0.003),
        vec(
          side * (0.254 + 0.101 * sweep) * x,
          0.282 + 0.19 * sweep - 0.087 * back - fringe * 0.69,
          z - 0.029 - 0.073 * back,
        ),
        vec(
          side * (0.301 + 0.134 * sweep + width) * x,
          0.131 + 0.169 * sweep - 0.145 * back,
          z - 0.048 - 0.02 * back,
        ),
        vec(
          side * (0.348 + 0.102 * sweep + width) * x,
          -0.005 + 0.106 * sweep - 0.101 * back,
          z - 0.1 + 0.082 * sweep,
        ),
      ]
      if (loose) {
        for (let i = 1; i <= 6; i++) {
          const t = i / 6
          const flow = sin(t * 8 + f * 8 + side * 0.51) * (0.024 + wave * 0.044)
          // Spread over the shoulders, taking the front locks forward and
          // the rear ones behind the jacket. No cloth simulation is required.
          const shoulder = cascade ? smooth((t - 0.32) / 0.43) : 0
          const curtain = smooth((f - 0.18) / 0.24)
          controls.push(
            vec(
              side *
                x *
                (0.362 +
                  0.096 * sweep +
                  width +
                  flow -
                  0.022 * sin(t * PI) +
                  0.035 * t +
                  shoulder * (0.064 + 0.218 * sin(curtain * PI))),
              -0.017 -
                t * (length + 0.092 * sin(36 * f + side) + 0.069 * cos(71 * f) - 0.076 * back),
              z -
                0.157 +
                0.17 * sweep -
                0.083 * sin(t * PI) +
                flow +
                0.035 * cos(t * 6.28 + f * 4) +
                shoulder * (0.352 - 0.543 * curtain),
            ),
          )
        }
      } else {
        controls[4].x *= 0.92
        controls[5] = vec(side * 0.385 * x, 0.034 - 0.29 * f, 0.045 - 0.458 * f)
      }
      curve = new T.CatmullRomCurve3(controls)
      curves.set(f, curve)
      return curve
    }
    function flow(t: number, f: number, extra: number) {
      const p = section(f).getPoint(t)
      const direction = vec(p.x, Math.max(0, p.y - 0.14), p.z + 0.026).normalize()
      const ripple =
        0.6 * sin(f * 67 + t * 5) + 0.29 * sin(f * 123 - t * 7) + 0.22 * sin(f * 202 + t * 3)
      const offset =
        0.003 * ripple +
        0.006 * wave * sin(32 * f + 9 * t) +
        extra +
        0.016 * sin(5 * t + 19 * f + side) * sin(t * PI)
      p.addScaledVector(direction, offset)
      p.x +=
        0.015 * sin(8 * t + 5 * f) * sin(t * PI) + 0.008 * sin(11 * t + side * 2.62) * sin(t * PI)
      if (cap && p.y > 0.22) p.y = 0.22 + (p.y - 0.22) * 0.69
      return p
    }
    grid(loose ? 52 : 26, 156, (t, f) => [
      flow(t, f, 0),
      1.02 + 0.11 * sin(f * 67 + t * 5) + 0.18 * cos(204 * f) - 0.24 * t,
    ])
    // A rolled leading edge hides the scalp at glancing camera angles.
    grid(
      38,
      14,
      (t, k) => {
        const p = flow(t, 0, 0.002)
        p.x += side * (0.036 - 0.036 * cos(k * PI))
        p.z -= 0.086 * k
        p.y -= 0.051 * k
        return [p, 0.99 - 0.49 * k]
      },
      0.086,
    )
    // Overlapping tapered ribbons break up the silhouette and leave
    // wispy, uneven tips. The root of each ribbon remains on the same part.
    if (loose)
      for (let i = 0; i < 38; i++) {
        const seed = i + side * 97
        const f = noise(seed) ** 1.45
        const lift = 0.002 + 0.024 * noise(seed + 30)
        const width = 0.003 + 0.019 * noise(seed + 21)
        const tint = 0.68 + noise(seed - 8) * 0.97
        grid(
          38,
          3,
          (t, k) => {
            const u = clamp(f + k * width)
            const p = flow(t, u, lift * sin(t * PI) + 0.016 * sin(8 * t + seed) * smooth(t / 0.4))
            const end = smooth((t - 0.73) / 0.27)
            const extent = 0.024 + 0.097 * noise(seed + 8)
            p.y -= end * extent
            p.x += side * 0.031 * end * sin(seed + 6 * t)
            p.z += 0.023 * end * cos(seed - 6 * t)
            if (t > 0.84) {
              const tip = flow(t, f, 0.008)
              const close = smooth((t - 0.84) / 0.16)
              p.x += (tip.x - p.x) * close
              p.z += (tip.z - p.z) * close
              p.y += (tip.y - extent - p.y) * close
            }
            return [p, tint * (0.69 + 0.33 * sin(k * PI)) * (0.74 + 0.26 * sin(t * PI))]
          },
          width,
        )
      }
    for (let i = 0; i < 64; i++) {
      const f = noise(90 + i + side * 51) ** 1.55
      const offset = 0.002 + 0.013 * noise(140 + i)
      grid(
        40,
        1,
        (t, k) => {
          const p = flow(t, f, offset * sin(t * PI) + 0.008 * sin(8 * t + 0.52 * i))
          const radius = (0.0015 + 0.004 * noise(i)) * (1 - t * t)
          p.x += side * k * radius
          p.y += k * radius - 0.006 * sin(i * 0.822 + t * 6)
          p.z -= k * radius
          return [p, 0.88 + 1.01 * noise(i)]
        },
        0.004,
      )
    }
  }
  if (a.hair === 'bun' || a.hair === 'pony') {
    const bun = a.hair === 'bun',
      y = cap ? 0.025 : 0.349
    grid(32, 98, (t, k) => {
      const theta = k * PI * 2 + 0.7 * t
      const r = (bun ? 0.193 : 0.143) * sin(t * PI) ** 0.47 * (1 + 0.09 * cos(28 * theta))
      return [
        vec(
          r * sin(theta),
          y + (bun ? 0.299 : -0.931) * t,
          -0.363 - 0.198 * sin(t * 2.8) + r * cos(theta),
        ),
        0.84 + 0.21 * sin(theta * 24),
      ]
    })
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  g.computeVertexNormals()
  const mesh = new T.Mesh(
    g,
    new T.MeshStandardMaterial({
      vertexColors: true,
      map: grain(cropped, profile.glint),
      roughness: cropped ? 0.91 : 0.785,
      side: T.DoubleSide,
    }),
  )
  mesh.name = 'portrait-hair'
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
