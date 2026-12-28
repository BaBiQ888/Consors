import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// The sunlit terrazzo studio. The shell and the work furniture are built in
// code under the kit's part names, origins and extents, so placement,
// tiling, picking and the shaders' room coordinates keep working.
//   floor   x 0..11.6, z -11..1.19, top at y 0 (tiled and scaled per bay)
//   base    the plinth under each floor bay
//   wall    north wall, room face at z -10.86, tiled along x
//   windows one west window bay on the plane x = 0; the sky is clipped 0.53..4.8
//   worktop the desk at its final size; drawer, chair0..5 as before

export const palette = {
  plaster: '#efe7db',
  ash: '#dcc29c',
  ashDeep: '#b9976d',
  putty: '#ece3d3',
  sage: '#a9bba8',
  teal: '#2f5d5a',
  terracotta: '#c8643b',
  ochre: '#d9a441',
  ink: '#33415a',
  rose: '#c98a86',
  graphite: '#3f3d3a',
  bronze: '#3b3833',
  brass: '#c9a15a',
  stone: '#e3d9ca',
  plinth: '#8c7f72',
  foot: '#5b524a',
} as const

// Kit colours on the remaining Blender props, mapped onto the same palette.
// Plants and pets keep their natural colours.
export const recolor: Record<number, string> = {
  0xe6b67c: '#dcc29c',
  0xd49a64: '#cdb08a',
  0xb97747: '#b2926e',
  0x975935: '#8d7155',
  0x7d4737: '#7a5c45',
  0x79422b: '#6e4f3a',
  0xd7984d: '#c9a15a',
  0xffce75: '#e9c27a',
  0xfff1d6: '#f4ede2',
  0xfce6c7: '#f1e6d6',
  0xf8dead: '#efe2cc',
  0xd3b389: '#d2bb98',
  0x456a54: '#2f5d5a',
  0x394544: '#3f3d3a',
  0x2b3334: '#2e2c2a',
  0x59625f: '#6b645c',
  0xa59f97: '#a8a199',
  0x687472: '#6f6a63',
  0xf6dbb0: '#efe2cc',
  0xeac799: '#e4d4bb',
  0xd5632a: '#b8573a',
  0xe97a39: '#c8643b',
  0xe1a444: '#d9a441',
  0xf6d19b: '#eedcbf',
  0x708049: '#7e9b84',
  0xe1c7a5: '#e4d7c3',
  0xaa7854: '#9c8466',
  0xcd5c35: '#c8643b',
  0x738e66: '#7e9b84',
  0x69918e: '#7f9fb5',
  0xa94934: '#a8553a',
  0xe6982e: '#d9a441',
  0xec9b6f: '#e08f6a',
  0xdd804a: '#d27a4f',
  0x997d59: '#a3896a',
  0xa6ada3: '#cbc6bd',
  0x476d5d: '#2f5d5a',
  0xcb784a: '#c8643b',
  0x60836b: '#7e9b84',
  0x547760: '#5f7f6f',
  0xc7b9a3: '#cdbfa9',
  0xece4cc: '#efe7da',
  0xe7ddc3: '#ece3d3',
  0xd89757: '#c9a15a',
  0xdead77: '#d9b77e',
}

class Kit {
  private readonly parts: T.BufferGeometry[] = []
  // Plaster faces carry a flag: only they take the limewash and the wall tint.
  plaster = false
  add(g: T.BufferGeometry, hex: string) {
    if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i))
    g.deleteAttribute('uv')
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    const count = g.getAttribute('position').count
    const c = new T.Color(hex)
    const color = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) color.set([c.r, c.g, c.b], i * 3)
    g.setAttribute('color', new T.BufferAttribute(color, 3))
    g.setAttribute('gloss', new T.BufferAttribute(new Float32Array(count), 1))
    g.setAttribute('plaster', new T.BufferAttribute(new Float32Array(count).fill(this.plaster ? 1 : 0), 1))
    this.parts.push(g)
    return g
  }
  box(hex: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, radius = 0) {
    const w = x1 - x0,
      h = y1 - y0,
      d = z1 - z0
    const g = radius
      ? new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2, h / 2, d / 2))
      : new T.BoxGeometry(w, h, d)
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    return this.add(g, hex)
  }
  done() {
    const merged = mergeGeometries(this.parts)
    this.parts.length = 0
    return merged
  }
}

function floor() {
  const kit = new Kit()
  // A plain slab; the floor material paints terrazzo in world coordinates.
  kit.box('#ffffff', 0, -0.04, -11, 11.6, 0, 1.19)
  return kit.done()
}

function plinth() {
  const kit = new Kit()
  kit.box(palette.stone, -0.065, -0.1, -11.065, 11.665, -0.02, 1.265)
  kit.box(palette.plinth, -0.03, -0.375, -11.03, 11.63, -0.1, 1.23)
  kit.box(palette.foot, -0.05, -0.414, -11.05, 11.65, -0.375, 1.25)
  return kit.done()
}

function wall() {
  const kit = new Kit()
  // Plaster. Its room face sits just behind the wainscot, at z -10.935.
  kit.plaster = true
  kit.box(palette.plaster, -0.06, 0, -11.13, 11.06, 4.295, -10.935)
  kit.plaster = false
  // Fluted ash wainscot over a recessed backing board.
  kit.box(palette.ashDeep, -0.06, 0.1, -10.935, 11.06, 1.32, -10.905)
  const spacing = 0.066
  for (let x = -0.03; x < 11.04; x += spacing) {
    const flute = new T.CylinderGeometry(0.029, 0.029, 1.2, 10, 1, false, -Math.PI / 2, Math.PI)
    flute.scale(1, 1, 0.8).translate(x, 0.71, -10.905)
    kit.add(flute, palette.ash)
  }
  kit.box(palette.ashDeep, -0.06, 0, -10.935, 11.06, 0.1, -10.865, 0.012)
  const rail = new T.CylinderGeometry(0.034, 0.034, 11.12, 16)
  rail.rotateZ(Math.PI / 2).translate(5.5, 1.335, -10.89)
  kit.add(rail, palette.ash)
  // A slim cornice where the wall meets the open ceiling.
  kit.plaster = true
  kit.box('#e6dccd', -0.06, 4.215, -10.95, 11.06, 4.295, -10.9)
  kit.plaster = false
  return kit.done()
}

// One arched steel window bay on the plane x = 0, spanning z -windowBay..0.
// Callers tile bays along the wall (see glaze() in world.ts), so arches keep
// their proportion on any depth. Each bay owns half of each end post, so
// neighbouring bays meet without overlapping faces.
export const windowBay = 11 / 6
function windows() {
  const kit = new Kit()
  const bronze = palette.bronze
  const width = windowBay,
    spring = 4.8 - width / 2,
    z0 = -width,
    mid = -width / 2,
    r = width / 2 - 0.035
  kit.plaster = true
  kit.box(palette.plaster, -0.13, -0.01, z0, 0.04, 0.53, 0)
  kit.box(palette.plaster, -0.13, 4.8, z0, 0.04, 4.96, 0)
  // Spandrels: plaster filling the corners between the arch and the head.
  const shape = new T.Shape()
  shape.moveTo(-width / 2, 0)
  shape.lineTo(-width / 2, width / 2)
  shape.lineTo(width / 2, width / 2)
  shape.lineTo(width / 2, 0)
  shape.absarc(0, 0, r + 0.02, 0, Math.PI, false)
  const spandrel = new T.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false, curveSegments: 24 })
  spandrel.rotateY(Math.PI / 2).translate(-0.06, spring, mid)
  kit.add(spandrel, palette.plaster)
  kit.plaster = false
  kit.box(palette.ash, -0.17, 0.5, z0, 0.17, 0.56, 0)
  kit.box(bronze, -0.06, 0.53, z0, 0.06, 4.8, z0 + 0.035)
  kit.box(bronze, -0.06, 0.53, -0.035, 0.06, 4.8, 0)
  // Arch frame.
  const arc = new T.TorusGeometry(r, 0.03, 8, 32, Math.PI)
  arc.scale(1, 1, 1.6).rotateY(Math.PI / 2).translate(0, spring, mid)
  kit.add(arc, bronze)
  // Muntin, two transoms and the springing bar.
  kit.box(bronze, -0.025, 0.53, mid - 0.016, 0.025, spring + r, mid + 0.016)
  for (const y of [1.72, 2.92]) kit.box(bronze, -0.025, y - 0.016, z0 + 0.03, 0.025, y + 0.016, -0.03)
  kit.box(bronze, -0.03, spring - 0.02, z0 + 0.03, 0.03, spring + 0.02, -0.03)
  return kit.done()
}

// A desk at its final size: an ash top with a soft edge on four tapered legs.
function worktop() {
  const kit = new Kit()
  const w = 1.3,
    d = 0.64,
    top = 0.968
  kit.box(palette.ash, -w, top - 0.07, -d, w, top, d, 0.03)
  kit.box(palette.ashDeep, -w + 0.04, top - 0.1, -d + 0.04, w - 0.04, top - 0.07, d - 0.04, 0.01)
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const leg = new T.CylinderGeometry(0.034, 0.022, top - 0.08, 14)
      leg.translate(0, (top - 0.08) / 2, 0)
      leg.rotateZ(sx * 0.05).rotateX(-sz * 0.05)
      leg.translate(sx * (w - 0.16), 0, sz * (d - 0.13))
      kit.add(leg, palette.ashDeep)
    }
  // A rear stretcher keeps cables out of sight.
  kit.box(palette.ashDeep, -w + 0.18, 0.62, d - 0.15, w - 0.18, 0.66, d - 0.11, 0.01)
  return kit.done()
}

// A putty pedestal with three sage drawer fronts and brass pulls; the fronts
// face the camera side (+z), as in the original kit.
function drawer() {
  const kit = new Kit()
  kit.box(palette.putty, -0.29, 0.03, -0.37, 0.29, 0.85, 0.35, 0.03)
  const fronts = [
    [0.06, 0.34],
    [0.36, 0.6],
    [0.62, 0.83],
  ]
  for (const [y0, y1] of fronts) {
    kit.box(palette.sage, -0.27, y0, 0.33, 0.27, y1, 0.37, 0.02)
    const pull = new T.CylinderGeometry(0.012, 0.012, 0.16, 10)
    pull.rotateZ(Math.PI / 2).translate(0, y1 - 0.05, 0.395)
    kit.add(pull, palette.brass)
  }
  kit.box(palette.graphite, -0.27, 0, -0.35, 0.27, 0.03, 0.33)
  return kit.done()
}

// A mid-century swivel chair: five graphite spokes, a cushioned seat and a
// curved back on an ash shell. Seat top at 0.6; the sitter faces +z.
const upholstery = [palette.terracotta, palette.teal, palette.ochre, palette.sage, palette.ink, palette.rose]
function chair(style: number) {
  const kit = new Kit()
  const fabric = upholstery[style % upholstery.length]
  for (let k = 0; k < 5; k++) {
    const angle = (k / 5) * Math.PI * 2 + 0.3
    const spoke = new T.CapsuleGeometry(0.03, 0.34, 4, 10)
    spoke.rotateZ(Math.PI / 2).scale(1, 0.75, 1).translate(0.19, 0.1, 0).rotateY(angle)
    kit.add(spoke, palette.graphite)
    const caster = new T.SphereGeometry(0.045, 12, 8)
    caster.translate(Math.cos(angle) * 0.38, 0.045, -Math.sin(angle) * 0.38)
    kit.add(caster, '#2a2826')
  }
  kit.add(new T.CylinderGeometry(0.035, 0.04, 0.42, 14).translate(0, 0.32, 0), '#b8b3ab')
  // Seat: an ash pan under a soft cushion.
  kit.box(palette.ashDeep, -0.36, 0.5, -0.36, 0.36, 0.54, 0.34, 0.02)
  kit.box(fabric, -0.38, 0.53, -0.38, 0.38, 0.62, 0.36, 0.045)
  // Back: a curved ash shell with a cushion on the sitter's side.
  const shell = new T.CylinderGeometry(0.62, 0.62, 0.5, 24, 1, true, Math.PI - 0.62, 1.24)
  shell.translate(0, 0.98, 0.2)
  kit.add(shell, palette.ash)
  const cushion = new T.CylinderGeometry(0.59, 0.59, 0.44, 24, 1, true, Math.PI - 0.58, 1.16)
  cushion.translate(0, 0.98, 0.2)
  kit.add(cushion, fabric)
  // Close the cushion's top and bottom edges with soft rolls.
  for (const y of [0.76, 1.2]) {
    const points = Array.from({ length: 9 }, (_, k) => {
      const a = -0.58 + (k / 8) * 1.16
      return new T.Vector3(Math.sin(a) * 0.605, y, 0.2 - Math.cos(a) * 0.605)
    })
    kit.add(new T.TubeGeometry(new T.CatmullRomCurve3(points), 24, 0.026, 8), fabric)
  }
  kit.box(palette.graphite, -0.03, 0.55, -0.44, 0.03, 0.8, -0.39, 0.012)
  return kit.done()
}

export function atelier(only?: ReadonlySet<string>) {
  const builders: Record<string, () => T.BufferGeometry> = {
    floor,
    base: plinth,
    wall,
    windows,
    worktop,
    drawer,
  }
  for (let i = 0; i < 6; i++) builders['chair' + i] = () => chair(i)
  const models = new Map<string, T.BufferGeometry>()
  for (const [key, build] of Object.entries(builders)) if (!only || only.has(key)) models.set(key, build())
  return models
}

// Polished terrazzo: two scales of chips and thin brass divider strips,
// evaluated in world coordinates so tiled bays continue seamlessly.
export const terrazzo = `
  vec2 tzHash2(vec2 p) {
    return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
  }
  float tzHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 17453.271); }
  vec3 tzChip(float id) {
    if (id < 0.4) return vec3(0.97, 0.95, 0.91);
    if (id < 0.64) return vec3(0.68, 0.64, 0.58);
    if (id < 0.76) return vec3(0.78, 0.42, 0.27);
    if (id < 0.86) return vec3(0.53, 0.63, 0.55);
    if (id < 0.94) return vec3(0.3, 0.3, 0.31);
    return vec3(0.84, 0.66, 0.32);
  }
  vec3 terrazzo(vec2 uv, vec3 base) {
    vec3 color = base;
    // One derivative, taken before any branch: world units per pixel.
    float px = length(fwidth(uv));
    for (int layer = 0; layer < 2; layer++) {
      float scale = layer == 0 ? 6.0 : 15.0;
      float density = layer == 0 ? 0.32 : 0.46;
      vec2 q = uv * scale + float(layer) * 7.31;
      vec2 cell = floor(q), f = fract(q);
      for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++) {
          vec2 o = vec2(float(x), float(y));
          vec2 point = tzHash2(cell + o);
          vec2 delta = o + point - f;
          float id = tzHash(cell + o + float(layer) * 3.7);
          if (id > density) continue;
          float stretch = mix(0.7, 1.3, tzHash(cell + o + 5.2));
          float size = mix(0.1, 0.24, tzHash(cell + o + 9.1));
          float edge = length(delta * vec2(stretch, 1.0 / stretch)) - size;
          float width = px * scale;
          float chip = 1.0 - smoothstep(-width, width, edge);
          // Chips are set into the same binder, so their contrast stays soft.
          vec3 tone = mix(pow(tzChip(fract(id * 7.13)), vec3(2.2)), base, 0.28);
          color = mix(color, tone, chip);
        }
    }
    // Brass strips every two metres.
    vec2 grid = abs(fract(uv / 2.0 + 0.5) - 0.5) * 2.0;
    float line = min(grid.x, grid.y) * 2.0;
    float aa = px * 2.0;
    float strip = 1.0 - smoothstep(0.012 - aa, 0.012 + aa, line);
    color = mix(color, pow(vec3(0.77, 0.62, 0.36), vec3(2.2)), strip * 0.85);
    // A slow, cloudy variation in the polish.
    float cloud = sin(uv.x * 0.9 + sin(uv.y * 0.7)) * sin(uv.y * 1.1 + 1.7);
    return color * (1.0 + 0.025 * cloud);
  }
`
// Limewash: a soft mottle on the plaster, brighter towards the ceiling.
export const limewash = `
  float lwNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = fract(sin(dot(i, vec2(12.9898, 78.233))) * 43758.5453);
    float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453);
    float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(12.9898, 78.233))) * 43758.5453);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float limewash(vec2 p) {
    return 0.97 + 0.03 * lwNoise(p * 1.6) + 0.02 * lwNoise(p * 5.3);
  }
`
