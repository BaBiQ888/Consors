import * as T from 'three'

// Soft contact shading for the office and the patrol views.
// The frame is drawn exactly as before. A full-resolution pass then renders
// view-space normals and depth, a half-resolution pass estimates how much of
// the surrounding hemisphere is blocked, and the composite multiplies that
// softly over the finished frame, following full-resolution silhouettes.
// Glass, the sky, lines and other non-opaque surfaces are left out, each
// surface keeps its own face side, the background keeps its transparency,
// and the authored light and colour are unchanged.
const samples = 14

function kernel() {
  const points: T.Vector3[] = []
  for (let i = 0; i < samples; i++) {
    // A fixed spiral over the hemisphere, denser near the surface point.
    const t = (i + 0.5) / samples
    const angle = i * 2.399963
    // Keep probes clear of the tangent plane so flat surfaces never shade themselves.
    const z = Math.max(0.3, Math.sqrt(1 - t))
    const r = Math.sqrt(1 - z * z)
    const scale = 0.18 + 0.82 * t * t
    points.push(new T.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, z).multiplyScalar(scale))
  }
  return points
}

const quadVertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const occlusionFragment = `
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform mat4 projection;
uniform mat4 inverseProjection;
uniform vec3 points[${samples}];
uniform float radius;
uniform float bias;
uniform float perspective;
varying vec2 vUv;
vec3 viewPosition(vec2 uv, float depth) {
  vec4 view = inverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return view.xyz / view.w;
}
void main() {
  float depth = texture2D(tDepth, vUv).x;
  if (depth >= 0.9999) { gl_FragColor = vec4(1.0); return; }
  vec3 origin = viewPosition(vUv, depth);
  vec3 normal = normalize(texture2D(tNormal, vUv).xyz * 2.0 - 1.0);
  // A 4 x 4 interleaved rotation. The composite's 4 x 4 blur removes it exactly.
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float angle = (cell.x * 4.0 + cell.y + 0.5) * 0.39269908;
  vec3 random = vec3(cos(angle), sin(angle), 0.0);
  vec3 tangent = normalize(random - normal * dot(random, normal));
  mat3 basis = mat3(tangent, cross(normal, tangent), normal);
  float blocked = 0.0;
  for (int i = 0; i < ${samples}; i++) {
    vec3 probe = origin + basis * points[i] * radius;
    vec4 clip = projection * vec4(probe, 1.0);
    vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    float sceneDepth = texture2D(tDepth, uv).x;
    if (sceneDepth >= 0.9999) continue;
    float surface = viewPosition(uv, sceneDepth).z;
    float near = smoothstep(0.0, 1.0, radius / abs(origin.z - surface));
    // Perspective depth loses precision with distance. Orthographic depth is linear.
    blocked += step(probe.z + bias * (1.0 + perspective * 0.08 * abs(origin.z)), surface) * near;
  }
  // In perspective, fade out far away, where a fixed world radius covers too
  // few pixels. The orthographic top view keeps one scale across the frame.
  float fade = 1.0 - perspective * smoothstep(14.0, 30.0, abs(origin.z));
  float open = 1.0 - fade * blocked / float(${samples});
  gl_FragColor = vec4(vec3(open), 1.0);
}`

// Blur the half-resolution estimate with depth-aware weights and multiply it
// over the frame. Distant surfaces keep their own value at silhouettes.
const compositeFragment = `
uniform sampler2D tOcclusion;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float strength;
uniform float perspective;
uniform mat4 inverseProjection;
varying vec2 vUv;
float viewDepth(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 view = inverseProjection * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return view.z / view.w;
}
void main() {
  float centre = viewDepth(vUv);
  // Perspective weights use relative depth. The orthographic view keeps one
  // depth scale everywhere, matching a perspective view about 3 m away.
  float scale = mix(3.0, max(abs(centre), 0.5), perspective);
  float total = 0.0;
  float weight = 0.0;
  for (int x = 0; x < 4; x++)
    for (int y = 0; y < 4; y++) {
      vec2 uv = vUv + (vec2(float(x), float(y)) - 1.5) * texel;
      float w = 1.0 / (1.0 + 60.0 * abs(viewDepth(uv) - centre) / scale);
      total += texture2D(tOcclusion, uv).x * w;
      weight += w;
    }
  float open = total / max(weight, 1e-4);
  float shade = mix(1.0, open * open, strength);
  gl_FragColor = vec4(vec3(shade), 1.0);
}`

type Drawn = T.Object3D & { material: T.Material | T.Material[] }

export class ContactShade {
  // One normal material per face side, so each surface writes depth exactly
  // where the frame draws it. Skipped objects get a material three.js never draws.
  private readonly normals = {
    [T.FrontSide]: new T.MeshNormalMaterial({ side: T.FrontSide }),
    [T.BackSide]: new T.MeshNormalMaterial({ side: T.BackSide }),
    [T.DoubleSide]: new T.MeshNormalMaterial({ side: T.DoubleSide }),
  }
  private readonly skip = new T.MeshBasicMaterial({ visible: false })
  private readonly depth = new T.DepthTexture(1, 1, T.UnsignedIntType)
  private readonly scene = new T.Scene()
  private readonly screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly geometry = new T.PlaneGeometry(2, 2)
  private readonly target = new T.WebGLRenderTarget(1, 1, { depthTexture: this.depth })
  private readonly estimate = new T.WebGLRenderTarget(1, 1)
  private readonly occlusion: T.ShaderMaterial
  private readonly composite: T.ShaderMaterial
  private readonly quad: T.Mesh
  private readonly swapped: [Drawn, T.Material | T.Material[]][] = []
  private readonly clear = new T.Color()
  enabled = true

  constructor(private readonly renderer: T.WebGLRenderer, readonly radius = 0.3, readonly strength = 0.62) {
    this.depth.format = T.DepthFormat
    this.occlusion = new T.ShaderMaterial({
      vertexShader: quadVertex,
      fragmentShader: occlusionFragment,
      uniforms: {
        tNormal: { value: this.target.texture },
        tDepth: { value: this.depth },
        projection: { value: new T.Matrix4() },
        inverseProjection: { value: new T.Matrix4() },
        points: { value: kernel() },
        radius: { value: radius },
        bias: { value: 0.02 },
        perspective: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    })
    this.composite = new T.ShaderMaterial({
      vertexShader: quadVertex,
      fragmentShader: compositeFragment,
      uniforms: {
        tOcclusion: { value: this.estimate.texture },
        tDepth: { value: this.depth },
        texel: { value: new T.Vector2() },
        strength: { value: strength },
        perspective: { value: 1 },
        inverseProjection: { value: new T.Matrix4() },
      },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      // Multiply the colour of the finished frame and keep its alpha.
      blending: T.CustomBlending,
      blendEquation: T.AddEquation,
      blendSrc: T.DstColorFactor,
      blendDst: T.ZeroFactor,
      blendSrcAlpha: T.ZeroFactor,
      blendDstAlpha: T.OneFactor,
    })
    this.quad = new T.Mesh(this.geometry, this.occlusion)
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
  }

  setSize(width: number, height: number) {
    const ratio = this.renderer.getPixelRatio()
    const fw = Math.max(2, Math.round(width * ratio))
    const fh = Math.max(2, Math.round(height * ratio))
    const w = Math.max(1, Math.round(fw / 2))
    const h = Math.max(1, Math.round(fh / 2))
    this.target.setSize(fw, fh)
    this.estimate.setSize(w, h)
    this.composite.uniforms.texel.value.set(1 / w, 1 / h)
  }

  // Opaque meshes draw their normals. Lines, points, sprites, the sky and
  // see-through or depth-less surfaces are skipped without hiding their children.
  private swap(scene: T.Object3D) {
    scene.traverseVisible((object) => {
      const drawn = object as Drawn
      if (!drawn.material) return
      const list = Array.isArray(drawn.material) ? drawn.material : [drawn.material]
      const opaque = (object as T.Mesh).isMesh && object.name !== 'sky' && list.length > 0 &&
        list.every((m) => !m.transparent && m.depthWrite && m.colorWrite && m.visible)
      const side = list.every((m) => m.side === list[0].side) ? list[0].side : T.DoubleSide
      this.swapped.push([drawn, drawn.material])
      drawn.material = opaque ? this.normals[side] : this.skip
    })
  }

  private restore() {
    for (const [drawn, material] of this.swapped) drawn.material = material
    this.swapped.length = 0
  }

  render(scene: T.Scene, camera: T.Camera) {
    if (!this.enabled || this.target.width < 2) return
    const renderer = this.renderer
    const previousTarget = renderer.getRenderTarget()
    const previousAlpha = renderer.getClearAlpha()
    const previousAuto = renderer.autoClear
    const previousShadow = renderer.shadowMap.autoUpdate
    const previousBackground = scene.background
    renderer.getClearColor(this.clear)
    this.swap(scene)
    try {
      renderer.shadowMap.autoUpdate = false
      scene.background = null
      renderer.setRenderTarget(this.target)
      renderer.setClearColor(0x000000, 0)
      renderer.autoClear = true
      renderer.render(scene, camera)
    } finally {
      this.restore()
      scene.background = previousBackground
      renderer.shadowMap.autoUpdate = previousShadow
    }
    const perspective = (camera as T.PerspectiveCamera).isPerspectiveCamera ? 1 : 0
    const projection = camera.projectionMatrix
    const inverse = camera.projectionMatrixInverse
    this.occlusion.uniforms.projection.value.copy(projection)
    this.occlusion.uniforms.inverseProjection.value.copy(inverse)
    this.occlusion.uniforms.perspective.value = perspective
    this.composite.uniforms.inverseProjection.value.copy(inverse)
    this.composite.uniforms.perspective.value = perspective
    this.quad.material = this.occlusion
    renderer.setRenderTarget(this.estimate)
    renderer.render(this.scene, this.screen)
    this.quad.material = this.composite
    renderer.setRenderTarget(previousTarget)
    renderer.autoClear = false
    renderer.render(this.scene, this.screen)
    renderer.autoClear = previousAuto
    renderer.setClearColor(this.clear, previousAlpha)
  }

  dispose() {
    for (const material of Object.values(this.normals)) material.dispose()
    this.skip.dispose()
    this.depth.dispose()
    this.target.dispose()
    this.estimate.dispose()
    this.occlusion.dispose()
    this.composite.dispose()
    this.geometry.dispose()
  }
}
