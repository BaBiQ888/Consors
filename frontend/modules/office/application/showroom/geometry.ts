import * as T from 'three'
import { unzlibSync, strFromU8 } from 'fflate'
import { asset } from './asset'
import type { Period } from '../studio'

// Local, build-time asset. Geometry is shared across materials in the source;
// merge each rigid part once, without retaining the intermediate JSON graph.
type Shape = [vertices: number[], indices: number[]]
type Instance = [shape: number, rgb: number[], transform: number[], occlusion?: string]
type SceneData = [Shape[], Record<string, Instance[]>]

function merge(shapes: Shape[], batch: Instance[]) {
  let count = 0,
    triangles = 0
  for (const [index] of batch) {
    count += shapes[index][0].length / 6
    triangles += shapes[index][1].length
  }
  const positions = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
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
  g.setIndex(new T.BufferAttribute(indices, 1))
  return g
}

export function loadStudio() {
  const bytes = Uint8Array.from(atob(asset), (c) => c.charCodeAt(0))
  const [shapes, groups]: SceneData = JSON.parse(strFromU8(unzlibSync(bytes)))
  const models = new Map<string, T.BufferGeometry>()
  for (const [key, batch] of Object.entries(groups)) models.set(key, merge(shapes, batch))
  const surfaces = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.73,
    side: T.DoubleSide,
  })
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
  const bulbs = new T.MeshBasicMaterial({ color: 0xffebaa })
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
  const sphere = new T.SphereGeometry(1, 14, 10)
  const rod = new T.CapsuleGeometry(1, 1, 4, 12)
  function limb(hex: string, round = false) {
    let paint = palette.get(hex)
    if (!paint) {
      paint = solid.clone()
      paint.color.set(hex)
      palette.set(hex, paint)
    }
    const mesh = new T.Mesh(round ? sphere : rod, paint)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  function part(key: string) {
    const geo = models.get(key)
    if (!geo) throw Error('样板间缺少模型 ' + key)
    const material =
      key === 'glass'
        ? glass
        : key === 'sky'
          ? sky
          : key === 'light'
            ? bulbs
            : key === 'floor'
              ? floor
              : key === 'room'
                ? backdrop
                : surfaces
    const mesh = new T.Mesh(geo, material)
    mesh.name = key
    mesh.castShadow = material === surfaces || material === backdrop
    mesh.receiveShadow = mesh.castShadow || material === floor
    return mesh
  }
  const scene = new T.Scene()
  // The front desk was drawn with a pen tablet. Give the typing pose a
  // physical row of keys, aligned with the tilted surface of that tablet.
  const keycap = new T.BoxGeometry(0.053, 0.021, 0.052)
  const enamel = new T.MeshStandardMaterial({ color: 0xc9cfc3 })
  const keys = new T.InstancedMesh(keycap, enamel, 41)
  for (let i = 0; i < 40; i++)
    keys.setMatrixAt(
      i,
      new T.Matrix4().makeTranslation(
        ((i % 10) - 4.5) * 0.069,
        0,
        (Math.floor(i / 10) - 1.5) * 0.071,
      ),
    )
  keys.setMatrixAt(40, new T.Matrix4().makeScale(4.8, 1, 1).setPosition(0, 0, 0.178))
  keys.position.set(4.759, 1.038, -2.966)
  keys.rotation.y = 0.126
  keys.receiveShadow = true
  scene.add(keys)
  const cat = part('cat'),
    dog = part('dog')
  scene.add(part('room'), part('sky'), part('glass'), part('light'), part('floor'), cat, dog)
  const hemi = new T.HemisphereLight(0xfff8f0, 0xffd4ae, 1.82)
  const key = new T.DirectionalLight(0xffe4b4, 2.62)
  key.target.position.set(5, 0, -5)
  key.position.set(-5, 6, -9)
  key.castShadow = true
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.4, far: 28 })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.normalBias = 0.019
  key.shadow.bias = -0.00048
  key.shadow.radius = 2.8
  const fill = new T.DirectionalLight(0xfff3e5, 0.71)
  fill.position.set(5, 7, 6)
  scene.add(hemi, key, key.target, fill)
  function illuminate(period: Period) {
    const night = period === 'night',
      sunset = period === 'sunset'
    key.color.set(night ? 0xabc0ff : sunset ? 0xffbc7a : 0xffe6bd)
    key.intensity = night ? 0.75 : sunset ? 2.6 : 3.15
    hemi.color.set(night ? 0x9daffd : 0xfffaf1)
    hemi.intensity = night ? 0.97 : sunset ? 1.21 : 1.63
    sky.color.set(night ? 0x394373 : sunset ? 0xffc18d : 0xffffff)
    fill.color.set(night ? 0xffc688 : 0xfff6e5)
  }
  function dispose() {
    key.shadow.dispose()
    keys.dispose()
    keycap.dispose()
    enamel.dispose()
    for (const g of models.values()) g.dispose()
    for (const m of [surfaces, glass, sky, bulbs, floor, backdrop, solid, ...palette.values()])
      m.dispose()
    sphere.dispose()
    rod.dispose()
    scene.clear()
  }
  return { scene, cat, dog, illuminate, part, limb, dispose }
}
export type Studio = ReturnType<typeof loadStudio>
