import * as T from 'three'
import type { Surface } from '../photo/surface'
import { bandsOf, bandSize, samples } from '../photo/profiles'
import type { Acting } from './performance'
import type { FaceRange } from './sculpt'
import { smooth } from '../photo/surface'

// Keep UV changes inside the moving 3D eyelid and lip contours. The upper
// lid descends over the iris, carrying a crease and a thin lash line. Lip
// closure samples the two outer lip surfaces, never a compressed row of teeth.
const deformation = `
uniform vec2 lidLines[51];
uniform vec2 limits[3];
uniform vec4 expressionMotion;
uniform float speakingWeight;
vec2 profileAt(float u,int band){
  float x=clamp(u,0.,1.)*16.;
  int i=min(int(x),15);
  return mix(lidLines[17*band+i],lidLines[17*band+i+1],x-float(i));
}
vec3 portraitColor(vec2 uv){
  vec3 original=texture2D(map,uv).rgb;
  int band=uv.y>.56?2:(uv.x<.5?0:1);
  vec2 bounds=limits[band];
  float f=(uv.x-bounds.x)/max(.01,bounds.y-bounds.x);
  if(f<=0.||f>=1.)return original;
  float x=2.*f-1.;
  float arc=max(0.,1.-x*x);
  vec2 edge=profileAt(f,band);
  float blink=expressionMotion.x;
  if(band!=2){
    if(blink<.001||uv.y<edge.x-.018||uv.y>edge.y+.014)return original;
    float lid=mix(edge.x-.008,edge.y+.006,blink);
    float lower=edge.y+.006;
    vec2 skinUv=vec2(uv.x,edge.x-.021-.16*(uv.y-edge.x));
    vec3 skin=texture2D(map,skinUv).rgb*.32;
    skin+=.17*(texture2D(map,skinUv+vec2(.009,.005)).rgb+texture2D(map,skinUv-vec2(.009,.005)).rgb+texture2D(map,skinUv+vec2(.019,-.003)).rgb+texture2D(map,skinUv-vec2(.019,-.003)).rgb);
    vec3 under=texture2D(map,vec2(uv.x,edge.y+.023)).rgb;
    float cover=smoothstep(edge.x-.018,edge.x-.006,uv.y)*(1.-smoothstep(lid-.002,lid+.002,uv.y));
    float line=1.-smoothstep(.001,.0055,abs(uv.y-lid+.002));
    vec3 tint=mix(skin,under,.32)*(.91-.13*smoothstep(edge.x-.012,lower,uv.y));
    tint=mix(tint,vec3(.036,.016,.012),.91*line);
    return mix(original,tint,max(cover,line)*smoothstep(0.,.14,arc)*smoothstep(.0,.15,blink));
  }
  float talk=speakingWeight;
  if(talk<.001||uv.y<edge.x-.115||uv.y>edge.y+.14)return original;
  float rounded=expressionMotion.z;
  float opening=expressionMotion.y;
  // A broad photographed smile already raises the corners. Ease the
  // inner line toward the upper lip when bringing the jaw to rest.
  float smileGap=smoothstep(.022,.083,edge.y-edge.x);
  float mid=mix(edge.x,edge.y,.36-.17*smileGap*(1.-opening));
  float halfGap=.053*opening*pow(arc,.8+.86*rounded);
  float top=mid-halfGap*.44;
  float bottom=mid+halfGap*1.56;
  float edgeFade=smoothstep(.0,.18,arc);
  bool upper=uv.y<mid;
  float shift=upper?edge.x-top-.003*arc:edge.y-bottom+.003*arc;
  // Translate the vermilion edge at its original scale. Blend back into
  // skin only beyond it, so a large source smile cannot stretch the lip.
  float distanceToLip=max(0.,upper?top-uv.y:uv.y-bottom);
  float fade=1.-smoothstep(.024,upper?.097:.134,distanceToLip);
  vec3 lip=texture2D(map,vec2(uv.x,uv.y+shift*fade)).rgb;
  float seam=1.-smoothstep(.0006,.0045,abs(uv.y-mid));
  lip*=1.-.52*seam*arc*(1.-smoothstep(.0,.009,halfGap));
  if(uv.y>top&&uv.y<bottom){
    float v=(uv.y-top)/max(.0001,bottom-top);
    vec3 inner=mix(vec3(.055,.008,.009),vec3(.27,.044,.048),smoothstep(.52,.96,v)*arc);
    float teeth=clamp(.016+.008*expressionMotion.w-.011*rounded,0.,.024);
    float ridge=teeth*(.87+.13*cos(35.*x))*arc;
    vec3 enamel=vec3(.88,.799,.69)*(.59+.36*arc)*(.85+.13*cos(35.*x));
    vec3 source=texture2D(map,vec2(uv.x,edge.x+min(uv.y-top,(edge.y-edge.x)*.48))).rgb;
    if(edge.y-edge.x>.016&&source.g>.29)enamel=mix(enamel,source,.74);
    float visible=(1.-smoothstep(ridge-.002,ridge+.002,uv.y-top))*smoothstep(.004,.022,halfGap);
    lip=mix(inner,enamel,visible)*(.54+.46*smoothstep(.0,.15,min(v,1.-v)));
  }
  return mix(original,lip,talk*edgeFade);
}
`

function channels(g: T.BufferGeometry, count: number) {
  const n = g.attributes.position.count
  const shapes = Array.from(
    { length: count },
    () => new T.BufferAttribute(new Float32Array(n * 3), 3),
  )
  g.morphTargetsRelative = true
  g.morphAttributes.position = shapes
  return shapes
}

export function expressionRig(
  mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>,
  surface: Surface,
  hair: T.Mesh,
) {
  const lines = bandsOf(surface)
  const limits: T.Vector2[] = [],
    lids: T.Vector2[] = []
  for (let i = 0; i < 3; i++) {
    limits.push(new T.Vector2().fromArray(lines, i * bandSize))
    for (let j = 0; j < samples; j++)
      lids.push(new T.Vector2().fromArray(lines, i * bandSize + 2 + j * 2))
  }
  const centre = lids[2 * samples + 8]
  const existingSmile = smooth((centre.y - centre.x - 0.018) / 0.055)
  const motion = new T.Vector4()
  const speaking = { value: 0 }
  mesh.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      lidLines: { value: lids },
      limits: { value: limits },
      expressionMotion: { value: motion },
      speakingWeight: speaking,
    })
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + deformation)
      .replace(
        '#include <map_fragment>',
        'vec3 movingAlbedo=portraitColor(vMapUv);diffuseColor.rgb*=movingAlbedo;',
      )
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance*=movingAlbedo;')
  }
  const g = mesh.geometry
  const [blink, brow, smile, jaw, round] = channels(g, 5)
  const p = g.getAttribute('position')
  const mouth = surface.targets[4]
  const hill = (x: number, y: number) => Math.exp(-(x * x + y * y))
  for (let i = 0; i < surface.points.length / 3; i++) {
    const x = p.getX(i),
      y = p.getY(i)
    const eye = surface.targets[x < 0 ? 0 : 1],
      arch = surface.targets[x < 0 ? 2 : 3]
    const dx = x - mouth.x,
      dy = y - mouth.y
    const lid = hill((x - eye.x) / 0.106, (y - eye.y) / 0.048)
    const arc = hill((x - arch.x) / 0.126, (y - arch.y) / 0.063)
    const cheek =
      hill((Math.abs(dx) - 0.18) / 0.106, (dy - 0.04) / 0.12) * smooth((p.getZ(i) - 0.123) / 0.146)
    const corner =
      hill((Math.abs(dx) - 0.172) / 0.088, dy / 0.09) * smooth((p.getZ(i) - 0.123) / 0.146)
    const lips = hill(dx / 0.195, dy / 0.102) * smooth((p.getZ(i) - 0.123) / 0.146)
    const lower =
      smooth((0.043 - dy) / 0.106) *
      smooth((0.347 - Math.abs(dx)) / 0.185) *
      smooth((p.getZ(i) - 0.19) / 0.13)
    blink.setXYZ(i, 0, -0.017 * lid, 0.006 * lid)
    brow.setXYZ(i, 0, 0.046 * arc + 0.011 * lid, 0.005 * arc)
    smile.setXYZ(i, 0.018 * Math.sign(dx) * corner, 0.038 * corner + 0.014 * cheek, 0.011 * cheek)
    jaw.setXYZ(i, 0, -0.042 * lower, -0.018 * lower)
    round.setXYZ(i, -dx * 0.39 * lips, 0, 0.034 * lips)
  }
  mesh.updateMorphTargets()
  const [sway, nod] = channels(hair.geometry, 2)
  const h = hair.geometry.getAttribute('position')
  for (let i = 0; i < h.count; i++) {
    const t = smooth((0.13 - h.getY(i)) / 0.94)
    sway.setXYZ(i, t * 0.102, 0, 0.021 * t)
    nod.setXYZ(i, 0, 0.019 * t, 0.113 * t)
  }
  hair.updateMorphTargets()
  return (act: Acting, time: number, stride: number) => {
    motion.set(act.blink, act.open, act.round, act.wide)
    speaking.value = Math.max(act.talk, act.round)
    const m = mesh.morphTargetInfluences!
    m[0] = act.blink
    m[1] = act.brow
    m[2] = act.smile > 0 ? act.smile * (1 - 0.76 * existingSmile * act.talk) : act.smile
    m[3] = act.open
    m[4] = act.round - 0.4 * act.wide
    const strands = hair.morphTargetInfluences!
    strands[0] = 0.57 * stride + 0.18 * Math.sin(time * 1.85)
    strands[1] = 0.43 * Math.abs(stride) + 0.12 * Math.sin(time * 2.33) + 0.14 * act.talk
  }
}

// The original Blender and hand-edited faces have separate coloured pieces.
// Relative offsets preserve the sculpted rest pose and keep presets shareable.
export function stylizedRig(g: T.BufferGeometry, regions: FaceRange[]) {
  const [blink, brow, smile, open, round] = channels(g, 5)
  const p = g.getAttribute('position')
  const range = new Map<string, { low: number; high: number }>()
  for (const { feature, start, end } of regions) {
    if (!['eye', 'brow', 'mouth'].includes(feature)) continue
    const span = range.get(feature) ?? { low: Infinity, high: -Infinity }
    for (let i = start; i < end; i++) {
      span.low = Math.min(span.low, p.getY(i))
      span.high = Math.max(span.high, p.getY(i))
    }
    range.set(feature, span)
  }
  for (const { feature, start, end } of regions) {
    const span = range.get(feature)
    if (!span) continue
    const { low, high } = span
    const mid = (high + low) * 0.5
    for (let i = start; i < end; i++) {
      const x = p.getX(i),
        y = p.getY(i)
      if (feature === 'eye') {
        const arc = Math.min(1, ((Math.abs(x) - 0.168) / 0.078) ** 2)
        blink.setXYZ(i, 0, (mid - y) * 0.937 - 0.019 + 0.017 * arc, 0)
        smile.setXYZ(i, 0, 0.009 - (y - mid) * 0.19, 0)
      } else if (feature === 'brow') brow.setXYZ(i, 0, 0.045, 0)
      else {
        const corner = Math.min(1, (x / 0.084) ** 2)
        smile.setXYZ(i, x * 0.146, 0.032 * corner, 0)
        open.setXYZ(i, 0, ((y - mid) * 0.055) / Math.max(0.031, high - low) - 0.019, 0.005)
        round.setXYZ(i, -x * 0.32, 0, 0.014)
      }
    }
  }
}
