import { stylizedRig } from './expressions'
import { complexion } from './contour'
import { detailedEyes, laughingMouth, detailedNose } from './details'
import { smoothFace } from './smoothFace'
import { bindSculpt, type FaceRange } from './sculpt'
import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import type { Instance } from './geometry'

// Partition the original Blender instances before batching. Only these small
// templates survive decoding, never the JSON scene or an employee's colours.
export function patterns(
  groups: Record<string, Instance[]>,
  bake: (batch: Instance[]) => T.BufferGeometry,
) {
  const pieces = new Map<string, T.BufferGeometry>()
  function save(name: string, batch: Instance[], tinted = true) {
    if (!batch.length) throw new Error('缺少角色部件 ' + name)
    pieces.set(
      name,
      bake(tinted ? batch.map(([i, , m, ao]) => [i, [255, 255, 255], m, ao]) : batch),
    )
  }
  function by(group: string, ...colors: number[]) {
    return groups[group].filter(([, [r, g, b]]) => colors.includes((r << 16) + (g << 8) + b))
  }
  const h = groups.head2
  // The bun model has two ears, a separate face, and seven swept fringe locks.
  save('face', [h[16]])
  save('ears', [h[19], h[26]])
  save('blush', [h[24], h[31]])
  save('earInside', [h[20], h[27]])
  save('brows', [h[0], h[2]])
  save('eyes', by('head2', 0x2b1a1a))
  save('lights', by('head2', 0xfffdf5, 0xfff1d6), false)
  save('lashes', by('head2', 0x22161a))
  save('stud', by('head2', 0xd7984d))
  save('nose', by('head2', 0xf0a07d))
  save('smile', by('head2', 0x943e32), false)
  save('laugh', by('head1', 0x923b32, 0xf98872), false)
  save('hair', [h[17], h[18], ...h.slice(5, 7)])
  function locks(key: string, list: Instance[], highlight: number) {
    save(
      key,
      list.filter(([, rgb]) => rgb[0] !== highlight),
    )
    save(
      key + 'Light',
      list.filter(([, rgb]) => rgb[0] === highlight),
    )
  }
  locks('back', h.slice(7, 15), 112)
  locks('side', h.slice(43), 112)
  locks('bun', h.slice(34, 40), 112)
  save('band', [h[15]])
  locks('pony', [groups.head0[16], ...groups.head0.slice(35, 41)], 85)
  save('tie', [groups.head0[15]])
  save('bow', h.slice(40, 42))
  save('knot', [h[42]])
  save('round', by('head1', 0x2b3334))
  save(
    'bridge',
    groups.head1.filter((_, i) => [14, 16, 17].includes(i)),
  )
  save('headset', by('head4', 0x5a473e, 0x876251, 0xd49a64, 0xd7984d, 0xede4d0), false)
  save('shell', [
    ...by('head4', 0xf1e5cb),
    ...by('head4', 0xfff1d6).filter(([, , m]) => m[11] < 10000),
  ])
  save('cap', by('head3', 0xd97437))
  save('peak', by('head3', 0xac4e27, 0xc45c35, 0xbe5629, 0xcd5c35))
  save('badge', [groups.head3[39], groups.head3[47]], false)
  save('neck', by('body2', 0xffc198))
  save('collar', by('body2', 0xfff1d6), false)
  save('knit', by('body2', 0xf1d5ab))
  save('buttons', by('body2', 0xb97747))
  save('jacket', by('body1', 0x445d4a))
  save('shirt', by('body1', 0xfff1d6, 0xd7984d), false)
  save('hoodie', by('body4', 0x3d604f))
  save('strings', by('body4', 0xfff1d6, 0xd7984d), false)
  for (const name of [
    'face',
    'eyes',
    'ears',
    'nose',
    'blush',
    'earInside',
    'lights',
    'stud',
    'laugh',
  ])
    smoothFace(pieces.get(name)!)
  return pieces
}

function mix(color: string, other: string, k: number) {
  return '#' + new T.Color(color).lerp(new T.Color(other), k).getHexString()
}
type Point = [number, number, number]
export function tailor(
  patterns: Map<string, T.BufferGeometry>,
  material: T.Material,
  a: Appearance,
) {
  const parts: T.BufferGeometry[] = []
  const regions: FaceRange[] = []
  let feature: FaceRange['feature'] | undefined
  let vertex = 0
  // Hair parts are marked for a soft sheen in the shared surface material.
  let shine = 0
  function add(g: T.BufferGeometry, hex?: string) {
    g.deleteAttribute('uv')
    g.setAttribute('gloss', new T.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(shine), 1))
    const pos = g.getAttribute('position')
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
  function use(name: string, color?: string) {
    return add(patterns.get(name)!.clone(), color)
  }
  function ball(
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    angle = 0,
  ) {
    return add(
      new T.SphereGeometry(1, 18, 12).scale(w, h, d).rotateZ(angle).translate(x, y, z),
      color,
    )
  }
  function curve(color: string, r: number, points: Point[], loop = false) {
    const path = new T.CatmullRomCurve3(
      points.map((p) => new T.Vector3(...p)),
      loop,
    )
    add(new T.TubeGeometry(path, loop ? 32 : 12, r, 7, loop), color)
  }
  function finish(name: string) {
    const mesh = new T.Mesh(mergeGeometries(parts), material)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    parts.length = 0
    return mesh
  }
  const light = mix(a.hairColor, '#ffd2a2', 0.048)
  const shade = mix(a.hairColor, '#1c1216', 0.48)
  const trim = mix(a.accent, '#411e18', 0.36)
  function locks(key: string) {
    shine = 1
    const base = use(key, a.hairColor)
    const highlights = use(key + 'Light', light)
    shine = 0
    // Lower the knot to the opening at the back of the cap.
    if (a.headwear === 'cap' && key === 'bun') {
      base.translate(0, -0.35, -0.235)
      highlights.translate(0, -0.35, -0.235)
    }
  }
  if (a.contour) feature = 'skin'
  // Subdivide before add() records the ranges for each facial feature.
  const face = patterns.get('face')!.clone()
  if (a.contour) smoothFace(face)
  add(face, a.skin)
  if (a.face !== 'round') {
    const pos = face.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const k = T.MathUtils.smoothstep(-pos.getY(i), 0.04, 0.43)
      pos.setX(i, pos.getX(i) * (1 + k * (a.face === 'oval' ? -0.18 : 0.27)))
      if (a.face === 'square') pos.setY(i, pos.getY(i) * (1 - k * 0.065))
    }
    face.computeVertexNormals()
  }
  const blush = mix(a.skin, '#d34c40', 0.54)
  if (a.contour?.refined) complexion(face, a.skin)
  else use('blush', blush)
  feature = 'ear'
  use('ears', a.skin)
  use('earInside', blush)
  if (a.earrings === 'stud') use('stud', '#da9e51')
  if (a.earrings === 'pearl')
    for (const s of [-1, 1]) {
      ball('#d59a44', s * 0.518, -0.152, 0.084, 0.019, 0.036, 0.019)
      ball('#fff3db', s * 0.518, -0.197, 0.086, 0.043, 0.049, 0.043)
    }
  feature = 'nose'
  if (a.contour?.refined) add(detailedNose(a))
  else {
    const nose = use('nose', mix(a.skin, '#b3503b', 0.35))
    if (a.nose === 'button') nose.scale(1.55, 1.6, 1.05).translate(0, 0.06, -0.014)
    if (a.nose === 'soft') nose.scale(0.72, 0.75, 1).translate(0, -0.026, 0)
  }
  feature = 'mouth'
  if (a.mouth === 'calm') ball('#843c37', 0, -0.185, 0.43, 0.058, 0.012, 0.011)
  else if (a.contour?.refined && a.mouth === 'laugh') add(laughingMouth(a.face))
  else use(a.mouth)
  feature = 'eye'
  if (a.eyes !== 'happy' && a.contour?.refined) {
    for (const g of detailedEyes(a)) add(g)
  } else if (a.eyes !== 'happy') {
    use('eyes', a.iris)
    use('lights')
    if (a.eyes === 'oval') use('lashes', shade)
    else for (const g of parts.slice(-2)) g.scale(1.08, 0.79, 1).translate(0, -0.009, 0)
  } else
    for (const s of [-1, 1])
      curve(a.iris, 0.016, [
        [s * 0.114, -0.063, 0.454],
        [s * 0.165, -0.02, 0.44],
        [s * 0.226, -0.058, 0.416],
      ])
  feature = 'brow'
  if (a.brows === 'arc') use('brows', shade)
  else
    for (const s of [-1, 1])
      curve(shade, 0.014, [
        [s * 0.113, 0.096, 0.449],
        [s * 0.17, 0.101, 0.433],
        [s * 0.228, a.brows === 'tilt' ? 0.139 : 0.095, 0.402],
      ])
  feature = undefined
  const framesStart = parts.length
  for (const s of [-1, 1]) {
    if (a.glasses === 'square') {
      const points: Point[] = [
        [0.044, 0.017, 0.494],
        [0.067, 0.064, 0.494],
        [0.28, 0.064, 0.484],
        [0.318, 0.025, 0.479],
        [0.318, -0.095, 0.479],
        [0.28, -0.14, 0.484],
        [0.075, -0.14, 0.494],
        [0.044, -0.095, 0.494],
      ]
      curve(
        '#303337',
        0.014,
        points.map(([x, y, z]) => [s * x, y, z]),
        true,
      )
    }
  }
  if (a.glasses !== 'none') use(a.glasses === 'square' ? 'bridge' : 'round', '#303337')
  const frames = parts.slice(framesStart)
  shine = 1
  use('hair', a.hairColor)
  shine = 0
  locks('back')
  if (a.hair === 'bun' || a.hair === 'pony') {
    locks(a.hair)
    const band = use(a.hair === 'bun' ? 'band' : 'tie', a.accent)
    if (a.headwear === 'cap' && a.hair === 'bun') band.translate(0, -0.35, -0.235)
  }
  if (a.hair === 'bob' || a.hair === 'long') {
    const long = a.hair === 'long'
    for (let i = -5; i <= 5; i++) {
      const t = i * 0.336
      ball(
        i % 3 === 0 ? light : a.hairColor,
        0.411 * Math.sin(t),
        long ? -0.14 : 0.026,
        -0.405 * Math.cos(t) - 0.055,
        0.163,
        long ? 0.638 : 0.453,
        0.174,
        0.07 * Math.sin(t),
      )
    }
    for (const s of [-1, 1])
      ball(
        light,
        s * 0.471,
        long ? -0.06 : 0.057,
        0.167,
        0.078,
        long ? 0.49 : 0.367,
        0.113,
        s * 0.11,
      )
  }
  if (a.hair === 'curly') {
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 13; i++) {
        const t = i * 0.34 - 2.04 + j * 0.06
        const radius = a.headwear === 'cap' ? 0.405 : 0.456
        ball(
          i % 3 ? a.hairColor : light,
          radius * Math.sin(t),
          j * 0.283 + 0.044 * Math.cos(i * 3),
          -radius * 0.93 * Math.cos(t),
          0.155,
          0.19,
          0.155,
        )
      }
  }
  if (a.fringe === 'side') locks('side')
  if (a.fringe === 'straight')
    for (let i = -3; i <= 3; i++)
      ball(
        i % 3 ? a.hairColor : light,
        i * 0.119,
        0.348,
        0.406 - 0.016 * i * i,
        0.11,
        0.238,
        0.134,
        -0.08 * i,
      )
  if (a.fringe === 'split')
    for (const s of [-1, 1]) {
      ball(a.hairColor, s * 0.25, 0.33, 0.322, 0.169, 0.336, 0.158, s * 0.84)
      ball(light, s * 0.29, 0.35, 0.36, 0.097, 0.275, 0.091, s * 0.85)
    }
  const hatStart = parts.length
  if (a.headwear === 'bow') {
    use('bow', a.accent)
    use('knot', mix(a.accent, '#fff4bd', 0.29))
  } else if (a.headwear === 'cap') {
    use('cap', a.accent).scale(1.026, 1, 1.03)
    use('peak', trim).scale(1.026, 1, 1.03)
    use('badge').scale(1.026, 1, 1.03)
  } else if (a.headwear === 'headset') {
    use('headset')
    use('shell', a.accent)
  }
  const hat = parts.slice(hatStart)
  const head = finish('custom-head')
  function accessories(eyeLevel: number) {
    const pieces = [
      ...frames.map((piece) =>
        piece
          .clone()
          .scale(0.93, 0.86, 0.96)
          .translate(0, eyeLevel + 0.034, 0),
      ),
      ...hat,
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
  use('neck', a.skin)
  const seam = mix(a.topColor, '#372932', 0.28)
  if (a.top === 'hoodie') {
    use('hoodie', a.topColor)
    use('strings')
  } else if (a.top === 'knit') {
    use('knit', a.topColor)
    use('buttons', mix(a.topColor, '#6b3014', 0.67))
    use('collar')
  } else {
    const jacket = a.top === 'jacket'
    use('jacket', a.topColor)
    if (jacket) use('shirt')
    else {
      use('collar')
      use('buttons', '#fff3ce').translate(0, 0, 0.018)
      ball(seam, 0, 1.033, 0.305, 0.016, 0.231, 0.021)
    }
    for (const s of [-1, 1])
      ball(
        jacket ? seam : '#fff6e1',
        s * 0.108,
        jacket ? 1.107 : 1.226,
        0.267,
        0.061,
        jacket ? 0.187 : 0.082,
        0.028,
        -s * 0.56,
      )
  }
  // The authored sweater has a hidden spherical base. Tuck the underside
  // above the waistband to avoid it poking through the moving skirt.
  // In trousers it showed between the legs; the figure adds a seat instead.
  const body = finish('custom-body')
  const hem = body.geometry.getAttribute('position')
  for (let i = 0; i < hem.count; i++) if (hem.getY(i) < 0.704) hem.setY(i, 0.704)
  if (a.bottom === 'pants') return { head, accessories, body, sculpt }
  add(new T.CylinderGeometry(0.316, 0.424, 0.368, 36).translate(0, -0.184, 0), a.bottomColor)
  add(
    new T.CylinderGeometry(0.422, 0.426, 0.022, 36).translate(0, -0.351, 0),
    mix(a.bottomColor, '#ffdbbb', 0.19),
  )
  const skirt = finish('custom-skirt')
  return { head, accessories, body, skirt, sculpt }
}
