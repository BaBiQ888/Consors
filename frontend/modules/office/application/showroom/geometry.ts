import { stylizedRig } from './expressions'
import type { FaceRange } from './sculpt'
import { patterns, tailor } from './wardrobe'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import { fittings } from '../../../../../shared/domain/office/fittings'
import { bounds, localToWorld } from '../../../../../shared/domain/office/floor'
import type { Layout } from '../../../../../shared/domain/office/layout'
import * as T from 'three'
import { unzlibSync, strFromU8 } from 'fflate'
import { asset } from './asset'
import type { Period } from '../studio'

// Local, build-time asset. Geometry is shared across materials in the source;
// merge each rigid part once, without retaining the intermediate JSON graph.
type Shape = [vertices: number[], indices: number[]]
export type Instance = [shape: number, rgb: number[], transform: number[], occlusion?: string]
type SceneData = [Shape[], Record<string, Instance[]>]

// Hair colours of the six authored heads. Their vertices get a lower roughness
// so the locks catch a soft sheen; skin, cloth and the room stay matte.
const hairTones: Record<string, number[]> = {
  head0: [0x493025, 0x55342b],
  head1: [0x392424, 0x4a2a23],
  head2: [0x61392b, 0x70412b],
  head3: [0x48271e, 0x613628],
  head4: [0x302326, 0x423032],
  head5: [0x432724, 0x55312b],
}

function merge(shapes: Shape[], batch: Instance[], glossy?: readonly number[]) {
  let count = 0,
    triangles = 0
  for (const [index] of batch) {
    count += shapes[index][0].length / 6
    triangles += shapes[index][1].length
  }
  const positions = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  // Every mesh drawn with the shared surface material carries this attribute,
  // so a missing array can never read a stale generic value.
  const gloss = new Float32Array(count)
  const indices = count > 65535 ? new Uint32Array(triangles) : new Uint16Array(triangles)
  const vector = new T.Vector3(),
    matrix = new T.Matrix4(),
    normal = new T.Matrix3()
  const color = new T.Color()
  let vertex = 0,
    cursor = 0
  for (const [index, rgb, transform, ao] of batch) {
    const [v, faces] = shapes[index]
    const m = transform.map((n) => n / 100000)
    matrix.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11], 0, 0, 0, 1)
    normal.getNormalMatrix(matrix)
    color.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, T.SRGBColorSpace)
    const shine = glossy?.includes((rgb[0] << 16) + (rgb[1] << 8) + rgb[2]) ? 1 : 0
    if (shine) gloss.fill(1, vertex, vertex + v.length / 6)
    for (const i of faces) indices[cursor++] = vertex + i
    for (let j = 0; j < v.length; j += 6) {
      const offset = 3 * vertex++
      vector
        .fromArray(v, j)
        .multiplyScalar(1 / 4096)
        .applyMatrix4(matrix)
        .toArray(positions, offset)
      vector
        .fromArray(v, j + 3)
        .applyNormalMatrix(normal)
        .toArray(normals, offset)
      const shade = ao ? parseInt(ao[j / 6], 16) / 15 : 1
      colors[offset] = color.r * shade
      colors[offset + 1] = color.g * shade
      colors[offset + 2] = color.b * shade
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(positions, 3))
  g.setAttribute('normal', new T.BufferAttribute(normals, 3))
  g.setAttribute('color', new T.BufferAttribute(colors, 3))
  g.setAttribute('gloss', new T.BufferAttribute(gloss, 1))
  g.setIndex(new T.BufferAttribute(indices, 1))
  return g
}

// Unit limb shapes. A tapered capsule spans y = -1.5 to 1.5 like the unit
// capsule, wide at the parent joint (-y) and narrow at the child (+y), so a
// thigh ends as wide as the shin begins and the knee joins without a bulge.
function tapered(narrow: number) {
  const points: T.Vector2[] = []
  const steps = 10
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * (Math.PI / 2)
    points.push(new T.Vector2(Math.cos(a), -0.5 + Math.sin(a)))
  }
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2)
    points.push(new T.Vector2(narrow * Math.cos(a), 1.5 - narrow + narrow * Math.sin(a)))
  }
  points[0].x = points.at(-1)!.x = 0
  return new T.LatheGeometry(points, 24)
}
// A shoe upper with a flat tread and a toe box that runs ahead of the ankle.
function shoeUpper() {
  const g = new T.SphereGeometry(1, 28, 18)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    let y = p.getY(i)
    let z = p.getZ(i)
    if (y < -0.32) y = -0.32 + (y + 0.32) * 0.18
    z *= z > 0 ? 1.2 : 0.9
    y -= Math.max(0, z - 0.25) * 0.16
    p.setXYZ(i, p.getX(i), y, z)
  }
  g.computeVertexNormals()
  return g
}
// A thin rounded slab under the shoe, with a softened rim.
function shoeSole() {
  const g = new T.SphereGeometry(1, 28, 12)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    p.setY(i, Math.max(-0.42, Math.min(0.42, y)))
    if (p.getZ(i) > 0) p.setZ(i, p.getZ(i) * 1.12)
  }
  g.computeVertexNormals()
  return g
}
export type LimbShape = boolean | 'thigh' | 'shin' | 'upper' | 'lower' | 'shoe' | 'sole'

// The source .blend has one Pantry collection. Separate the authored
// instances before batching, preserving vertex colours, normals and baked AO.
// Use transformed bounds because curves (e.g. the tap) have a zero origin.
function pantry(shapes: Shape[], batch: Instance[]) {
  const parts: Record<string, Instance[]> = {
    prep: [],
    coffee: [],
    sink: [],
    rack: [],
    pendant: [],
  }
  const modules = [
    ['prep', -1.325, 1.19],
    ['coffee', -0.18, 1.1],
    ['sink', 1.145, 1.55],
  ] as const
  for (const instance of batch) {
    const [index, rgb, m, ao] = instance
    const v = shapes[index][0]
    function span(row: number) {
      let low = Infinity,
        high = -Infinity
      for (let i = 0; i < v.length; i += 6) {
        const a =
          (m[row + 3] + (m[row] * v[i] + m[row + 1] * v[i + 1] + m[row + 2] * v[i + 2]) / 4096) /
          100000
        low = Math.min(low, a)
        high = Math.max(high, a)
      }
      return { mid: (low + high) / 2, width: high - low }
    }
    const { mid: x, width } = span(0),
      y = span(4).mid,
      z = span(8).mid
    function put(key: string, dx: number, dz = 0, scale = 1) {
      const t = m.slice()
      for (let i = 0; i < 3; i++) t[i] *= scale
      t[3] = (m[3] - x * 100000) * scale + dx * 100000
      t[11] += dz * 100000
      parts[key].push([index, rgb, t, ao])
    }
    if (y > 2.5 && z > 0) {
      // The two pendants are identical. Instance one shared mesh twice.
      if (x < 0) put('pendant', x + 1.21, -0.06)
    } else if (y > 2 || (y > 1.8 && x < -0.9)) {
      put('rack', x + 0.26, 0.389)
    } else if (width > 3.5) {
      // Continuous worktop, carcass and backsplash, each with closed ends.
      for (const [key, , w] of modules) put(key, 0, 0, w / 3.84)
    } else if (y < 0.93) {
      // Redistribute the five door fronts as 2 / 1 / 2, with their handles.
      const index = x < -0.36 ? 0 : x > 0.36 ? 2 : 1
      const [key, , w] = modules[index]
      put(
        key,
        index === 1 ? 0 : (Math.sign(x) * (Math.abs(x) > 1.1 ? 1 : -1) * w) / 4,
        0,
        w / (index === 1 ? 0.78 : 1.55),
      )
    } else {
      const [key, centre] = modules[x < -0.73 ? 0 : x > 0.37 ? 2 : 1]
      put(key, x - centre)
    }
  }
  return parts
}

// Default trouser colour of the preset figures; thigh, shin and seat match.
export const trousers = '#62504a'
export const hem = 0.704
export function tuck(geo: T.BufferGeometry) {
  const position = geo.getAttribute('position')
  for (let i = 0; i < position.count; i++) if (position.getY(i) < hem) position.setY(i, hem)
  position.needsUpdate = true
}

export function loadStudio(only?: ReadonlySet<string>) {
  const bytes = Uint8Array.from(atob(asset), (c) => c.charCodeAt(0))
  const [shapes, groups]: SceneData = JSON.parse(strFromU8(unzlibSync(bytes)))
  // Preserve the stand, bezel, panel and rear badge of the authored monitor.
  // Its baked mock windows would otherwise protrude through live desk text.
  if (groups.display) groups.display = groups.display.slice(5, 10)
  const templates = patterns(groups, (batch) => merge(shapes, batch))
  const models = new Map<string, T.BufferGeometry>()
  // Keep the camera-side rail separate for a cutaway close-up. The glass,
  // sill, platform, door and side posts remain in the room.
  const front = ([, , m]: Instance) => m[7] > 28000 && m[11] > -780000
  groups.meetingFront = groups.meeting.filter(front)
  groups.meeting = groups.meeting.filter((v) => !front(v))
  if (!only) Object.assign(groups, pantry(shapes, groups.pantry))
  for (const [key, batch] of Object.entries(groups)) {
    if (only && !only.has(key)) continue
    const geo = merge(shapes, batch, hairTones[key])
    // The authored sweater hides a spherical base under its hem, which showed
    // between the legs in the top's colour. Tuck it up; the figure adds a seat.
    if (/^body[0-5]$/.test(key)) tuck(geo)
    if (/^head[0-5]$/.test(key)) {
      const regions: FaceRange[] = []
      let start = 0
      for (const [shape, [r, g, b]] of batch) {
        const color = (r << 16) + (g << 8) + b
        const end = start + shapes[shape][0].length / 6
        const feature = [0x2b1a1a, 0xfffdf5, 0xfff1d6, 0x22161a].includes(color)
          ? 'eye'
          : [0x943e32, 0x923b32, 0xf98872].includes(color)
            ? 'mouth'
            : shape === groups.head2[0][0] || shape === groups.head2[2][0]
              ? 'brow'
              : undefined
        if (feature) regions.push({ feature, start, end })
        start = end
      }
      stylizedRig(geo, regions)
    }
    models.set(key, geo)
  }
  const surfaces = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.73,
    side: T.DoubleSide,
  })
  // Hair vertices are tagged in the geometry; everything else stays matte.
  surfaces.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float gloss;\nvarying float vGloss;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloss = gloss;')
    shader.fragmentShader =
      'varying float vGloss;\n' +
      shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.46, vGloss);',
      )
  }
  surfaces.customProgramCacheKey = () => 'surfaces-gloss'
  const sky = new T.MeshBasicMaterial({ vertexColors: true, color: 0xfffbee })
  // Clip distant geometry to the physical window aperture in every camera view.
  sky.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 cityPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ncityPoint=position;',
      )
    shader.fragmentShader =
      'varying vec3 cityPoint;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec3 ray = vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
      vec3 windowPoint=cityPoint-ray*(cityPoint.x/ray.x);
      if(ray.x<=0.0 || windowPoint.y<.53 || windowPoint.y>4.8 || windowPoint.z>0.0 || windowPoint.z< -11.) discard;
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(1.,.91,.74),.24)*1.25;
    `,
      )
  }
  const glass = new T.MeshStandardMaterial({
    transparent: true,
    opacity: 0.064,
    depthWrite: false,
    color: 0xa4dad7,
    roughness: 0.22,
  })
  const floor = surfaces.clone()
  const backdrop = surfaces.clone()
  backdrop.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 roomPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nroomPoint=position;',
      )
    shader.fragmentShader =
      'varying vec3 roomPoint;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      if(roomPoint.z < -10.93) diffuseColor.rgb *= 1.25+.5*smoothstep(.3,3.9,roomPoint.y);
    `,
      )
  }
  // Oak grain is evaluated in the original plank coordinates, independent of the camera.
  floor.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 plank;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nplank = position.xz;',
      )
    shader.fragmentShader =
      'varying vec2 plank;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      float t = plank.y*178.0 + sin(plank.x*3.4+plank.y*12.0)*1.6;
      diffuseColor.rgb *= 1.0 + .026*sin(t) + .027*cos(.41*t) + .033*sin(.083*t);
    `,
      )
  }
  const solid = new T.MeshStandardMaterial({ roughness: 0.74 })
  const palette = new Map<string, T.MeshStandardMaterial>()
  const sphere = new T.SphereGeometry(1, 24, 16)
  const rod = new T.CapsuleGeometry(1, 1, 6, 20)
  const forms = {
    thigh: tapered(0.8),
    shin: tapered(0.86),
    upper: tapered(0.8),
    lower: tapered(0.88),
    shoe: shoeUpper(),
    sole: shoeSole(),
  }
  function limb(hex: string, shape: LimbShape = false, paints = palette) {
    let paint = paints.get(hex)
    if (!paint) {
      paint = solid.clone()
      paint.color.set(hex)
      paints.set(hex, paint)
    }
    const mesh = new T.Mesh(shape === true ? sphere : shape ? forms[shape] : rod, paint)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  function part(key: string) {
    const geo = models.get(key)
    if (!geo) throw Error('办公室缺少模型 ' + key)
    const material =
      key === 'glass'
        ? glass
        : key === 'sky'
          ? sky
          : key === 'floor'
            ? floor
            : key === 'wall'
              ? backdrop
              : surfaces
    const mesh = new T.Mesh(geo, material)
    mesh.name = key
    mesh.castShadow = material === surfaces || material === backdrop
    mesh.receiveShadow = mesh.castShadow || material === floor
    return mesh
  }
  const scene = new T.Scene()
  const hemi = new T.HemisphereLight(0xfff8f0, 0xffd4ae, 1.82)
  const key = new T.DirectionalLight(0xffe4b4, 2.62)
  key.target.position.set(1, 0, 1)
  key.position.set(-14, 11, -5)
  key.castShadow = true
  Object.assign(key.shadow.camera, {
    left: -15,
    right: 15,
    top: 14,
    bottom: -14,
    near: 0.4,
    far: 44,
  })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.normalBias = 0.019
  key.shadow.bias = -0.00048
  key.shadow.radius = 2.8
  const fill = new T.DirectionalLight(0xfff3e5, 0.71)
  fill.position.set(5, 7, 6)
  // A bounded number of pooled point lights keeps the shader cost independent
  // of the number of desks. Use the actual position of each edited task lamp.
  const warm = Array.from({ length: 6 }, () => new T.PointLight(0xffbc63, 0, 4.25, 1.6))
  scene.add(hemi, key, key.target, fill, ...warm)
  function taskLights(desks: Map<string, T.Group>, period: Period, layout?: Layout) {
    const b = bounds(layout)
    const extent = Math.max(15, Math.ceil(Math.hypot(b.width + 6, b.depth) / 2 + 2))
    if (
      key.target.position.x !== b.x + 1 ||
      key.target.position.z !== b.z + 1 ||
      key.shadow.camera.right !== extent
    ) {
      key.target.position.set(b.x + 1, 0, b.z + 1)
      key.position.set(b.x - 14, 11, b.z - 5)
      Object.assign(key.shadow.camera, {
        left: -extent,
        right: extent,
        top: extent,
        bottom: -extent,
        far: extent + 34,
      })
      key.shadow.camera.updateProjectionMatrix()
    }
    const tea = fittings('tea', layout).find((q) => q.kind === 'pendant')
    const lamp = fittings('lounge', layout).find((q) => q.kind === 'lamp')
    const strength = period === 'night' ? 4.85 : period === 'sunset' ? 1.5 : 0
    warm.forEach((light) => (light.intensity = 0))
    if (!strength) return
    for (const [i, f, q, h] of [
      [0, 'tea', tea, 2.21],
      [1, 'lounge', lamp, 1.64],
    ] as const) {
      if (!q) continue
      const p = localToWorld(f, q, layout)
      warm[i].position.set(p.x, h, p.z)
      warm[i].intensity = strength
    }
    let index = 2
    for (const piece of desks.values()) {
      const lamp = piece.getObjectByName('reading') ?? piece.getObjectByName('lamp')
      if (!lamp) continue
      const light = warm[index++]
      lamp.getWorldPosition(light.position)
      light.position.y += lamp.name === 'reading' ? 0.44 : 1.69
      light.intensity = lamp.name === 'reading' ? strength * 0.48 : strength
      if (index === warm.length) break
    }
  }
  function illuminate(period: Period) {
    const night = period === 'night',
      sunset = period === 'sunset'
    key.color.set(night ? 0xabc0ff : sunset ? 0xffbc7a : 0xffe6bd)
    key.intensity = night ? 0.75 : sunset ? 2.6 : 3.15
    hemi.color.set(night ? 0x9daffd : 0xfffaf1)
    hemi.intensity = night ? 0.97 : sunset ? 1.21 : 1.63
    sky.color.set(night ? 0x212c56 : sunset ? 0xffc18d : 0xffffff)
    fill.color.set(night ? 0xffc688 : 0xfff6e5)
  }
  function dispose() {
    key.shadow.dispose()
    for (const g of models.values()) g.dispose()
    for (const g of templates.values()) g.dispose()
    for (const m of [surfaces, glass, sky, floor, backdrop, solid, ...palette.values()]) m.dispose()
    sphere.dispose()
    rod.dispose()
    for (const g of Object.values(forms)) g.dispose()
    scene.clear()
  }
  function decorate(theme?: { floor: string; wall: string }) {
    // Match the tint to the oak and plaster albedo already baked into the model.
    floor.color.set(theme?.floor ?? 0xffffff)
    backdrop.color.set(theme?.wall ?? 0xffffff)
    if (theme) {
      floor.color.multiply(new T.Color(1.28, 1.99, 3.24))
      backdrop.color.multiplyScalar(1.17)
    }
  }
  function costume(a: Appearance) {
    return tailor(templates, surfaces, a)
  }
  return { scene, costume, taskLights, decorate, illuminate, part, limb, dispose }
}
export type Studio = ReturnType<typeof loadStudio>
