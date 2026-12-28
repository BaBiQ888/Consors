import { appearanceFor, type Appearance } from '../../../../../shared/domain/office/appearance'
import * as T from 'three'
import { naturalBody, naturalHeadScale } from './anatomy'
import { Performance, rehearsal, type Direction } from './performance'
import { portrait } from './portrait'
import type { Surface } from '../photo/surface'
import { readSurface } from '../photo/surfaceStore'
import type { LimbShape, Studio } from './geometry'
import type { Figurine } from './figurine'
import type { Visit } from '../../../../../shared/domain/office/rooms'

const gaze = [0.19, 0.232, 0.08, 0.195, 0.193, 0.14]
const headStyle = 0.86
const up = new T.Vector3(0, 1, 0)
const smooth = (v: number) => v * v * (3 - 2 * v)
const mix = T.MathUtils.lerp
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)

// Each capsule spans two joint centres. Both ends stay under the neighbouring
// joints, even when the elbow folds or the knees swing forward into the seat.
function connect(mesh: T.Mesh, a: T.Vector3, b: T.Vector3, r: number) {
  const delta = b.clone().sub(a)
  mesh.position.lerpVectors(a, b, 0.5)
  mesh.scale.set(r, (delta.length() + 1.92 * r) / 3, r)
  mesh.quaternion.setFromUnitVectors(up, delta.normalize())
}

export class EmployeeFigure {
  readonly root = new T.Group()
  private readonly torso = new T.Group()
  private readonly head: T.Mesh
  private readonly limbs
  // Trouser seat under the hem; the skirt and the natural body bring their own.
  private readonly seat?: T.Mesh
  private readonly gaze: number
  private readonly paints = new Map<string, T.MeshStandardMaterial>()
  private readonly costume: Figurine
  private readonly build: number
  private readonly height: number
  private natural?: ReturnType<typeof naturalBody>
  private performance: Performance
  private realistic?: ReturnType<typeof portrait>
  private extra?: T.Mesh
  private disposed = false
  private latest?: Pick<Appearance, 'sculpt' | 'contour'>
  private phase = 0
  private accent = 0
  private attention = 0
  private typing = 0
  private bend = 1
  private neck = 0
  private patrolScale?: T.Vector3
  // Preserve custom body dimensions, including photographic heads.
  patrolLook(inRoom: boolean, angle: number, weight: number) {
    if (inRoom && !this.patrolScale) {
      // Figurine heads are already sized for eye level; keep the lineup proportions.
      this.patrolScale = this.head.scale.clone()
    } else if (!inRoom && this.patrolScale) {
      this.head.scale.copy(this.patrolScale)
      this.patrolScale = undefined
    }
    this.neck = inRoom ? mix(this.neck, angle, weight) : 0
    this.head.rotation.y += this.neck
    this.head.rotation.x -= Math.min(1, Math.abs(this.neck) * 2) * 0.22
  }
  constructor(
    studio: Studio,
    readonly look: number,
    a?: Appearance,
    previous?: EmployeeFigure,
    draft?: Surface,
    ready?: () => void,
    seed = look,
  ) {
    this.performance = previous?.performance ?? new Performance(seed)
    // Staff without a saved look wear one of the six shared default figures.
    const custom = a
    a ??= appearanceFor(look)
    if (previous) {
      this.phase = previous.phase
      this.bend = previous.bend
      this.typing = previous.typing
    }
    const fabric = a.topColor
    this.build = a.build / 100
    this.height = a.height / 100
    const head = a.head / 100
    const size = a.width / 100
    const skin = a.skin
    const cloth = a.bottomColor
    const limb = (hex: string, shape: LimbShape = false) => studio.limb(hex, shape, this.paints)
    this.costume = custom ? studio.costume(custom) : studio.preset(look)
    this.gaze = gaze[look % 6] ?? 0
    this.head = this.costume.head
    // Figurine heads are a little smaller than the old busts and sit on the neck.
    const style = headStyle * head
    this.head.position.set(0, 1.757 + (head - 1) * 0.4, 0.05)
    this.head.scale.set(style * size, style / this.height, style)
    if (a.portrait) {
      const mount = (surface?: Surface) => {
        if (this.disposed || !surface || surface.id !== a.portrait) return
        this.realistic = portrait(this.head, { ...a, ...this.latest }, surface)
        this.extra = this.costume.accessories(surface.targets[0].y)
        if (this.extra) this.head.add(this.extra)
        ready?.()
      }
      if (draft) mount(draft)
      else void readSurface(a.portrait).then(mount)
    }
    const body = this.costume.body
    body.scale.set(this.build, 1, Math.sqrt(this.build))
    this.torso.scale.y = this.height
    this.torso.add(body, this.head)
    if (this.costume.skirt) this.root.add(this.costume.skirt)
    this.root.add(this.torso)
    this.limbs = [-1, 1].map((side) => {
      const upper = limb(fabric, 'upper'),
        lower = limb(fabric, 'lower'),
        hand = limb(skin, true)
      const thumb = limb(skin, true)
      const legs = a.bottom === 'skirt' ? '#fff1dc' : cloth
      const thigh = limb(legs, 'thigh'),
        shin = limb(legs, 'shin')
      const shoe = limb(a.shoeColor, 'shoe'),
        sole = limb(a.shoes === 'loafers' ? '#493530' : '#C99468', 'sole')
      hand.scale.set(0.1, 0.09, 0.108)
      thumb.scale.set(0.046, 0.052, 0.055)
      shoe.scale.set(0.13, 0.112, 0.19)
      sole.scale.set(0.136, 0.05, 0.205)
      if (a.shoes === 'loafers') {
        shoe.scale.set(0.128, 0.094, 0.2)
        sole.scale.set(0.132, 0.04, 0.21)
      }
      this.root.add(upper, lower, hand, thumb, thigh, shin, shoe, sole)
      return { side, upper, lower, hand, thumb, thigh, shin, shoe, sole }
    })
    if ((a.bodyStyle ?? (a.portrait ? 'natural' : 'classic')) === 'natural') {
      this.natural = naturalBody(a, this.root, this.torso, this.head, this.costume, this.limbs)
    } else if (a.bottom !== 'skirt') {
      this.seat = limb(cloth, true)
      this.root.add(this.seat)
    }
  }
  get faceScale() {
    return this.natural ? naturalHeadScale : headStyle
  }
  get naturalBody() {
    return !!this.natural
  }

  get faceAnchor() {
    return this.head
  }
  sculpt(edits: Appearance['sculpt'], contour?: Appearance['contour']) {
    this.latest = { sculpt: edits, contour }
    if (this.realistic) this.realistic.sculpt(edits, contour)
    else this.costume.sculpt(edits, contour)
  }
  dispose() {
    this.disposed = true
    this.natural?.dispose()
    this.realistic?.dispose()
    this.extra?.geometry.dispose()
    this.root.removeFromParent()
    if (!this.costume.shared) {
      this.costume.head.geometry.dispose()
      this.costume.body.geometry.dispose()
      this.costume.skirt?.geometry.dispose()
    }
    this.paints.forEach((p) => p.dispose())
    this.paints.clear()
  }
  get seated() {
    return this.bend === 1
  }
  get standing() {
    return this.bend === 0
  }
  get posture() {
    return smooth(this.bend)
  }
  get keying() {
    return this.typing
  }
  pose(
    dt: number,
    time: number,
    distance: number,
    sit: boolean,
    working: boolean,
    still: boolean,
    visit?: Visit,
    meetingSeat?: number,
    participants = 4,
    direction?: Direction,
  ) {
    this.bend = still
      ? Number(sit)
      : T.MathUtils.clamp(this.bend + ((sit ? 1 : -1) * dt) / 0.62, 0, 1)
    const t = still ? 0 : time + this.look * 1.35
    const f = this.posture,
      midway = 4 * f * (1 - f)
    const gait = distance > 0 && !still ? 1 : 0
    this.phase += (distance * Math.PI) / 0.639
    const stride = gait * Math.sin(this.phase)
    const target = Number(working && this.seated && !still)
    this.typing = working ? mix(this.typing, target, Math.min(1, dt * 9)) : 0
    const breathing = still ? 0 : 0.009 * Math.sin(t * 2.28)
    // Scale around the pelvis. The chair, soles and typing targets stay in world units.
    const h = this.height - 1,
      width = this.build,
      radius = Math.sqrt(width)
    const rise = (0.351 + h * 0.72) * (1 - f) + 0.041 * Math.abs(stride) + breathing
    this.torso.position.set(0.028 * stride, rise - 0.69 * h, 0.157 * midway)
    const skirt = this.costume.skirt
    if (skirt) {
      skirt.position.set(0.028 * stride, 0.746 + rise, 0.032 + 0.045 * midway)
      skirt.rotation.x = -f * 1.32
      skirt.scale.set(width, 1 + 0.17 * f, 0.79 - 0.26 * f)
    }
    this.torso.rotation.x = -0.03 * midway + 0.018 * this.typing
    this.head.rotation.set(
      0.04 + f * 0.077 + this.typing * (0.047 + 0.022 * Math.sin(8 * t)),
      0.084 * Math.sin(t * 1.04) + this.gaze * f,
      0.034 * Math.sin(t * 1.89),
    )
    const discussing = !still && meetingSeat !== undefined && !gait
    const cues = direction ?? {
      mouth: discussing ? rehearsal(time, meetingSeat, participants) : undefined,
    }
    const act = this.performance.step(time, dt, still, working, discussing, cues)
    const speaking = discussing && act.talk > 0.25
    const weight = still ? 1 : 1 - Math.exp(-dt * 9)
    this.attention = mix(this.attention, discussing ? (cues.listen ?? 0) : 0, weight)
    this.accent = mix(this.accent, discussing ? act.open * act.talk : 0, weight)
    const gesture =
      cues.mouth?.cue || !discussing
        ? act.reach * (1 - this.typing) * (1 - gait)
        : act.talk * (0.21 + 0.31 * (0.5 + 0.5 * Math.sin(t * 2.7)) + 0.46 * this.accent)
    this.head.rotation.z += act.tilt
    this.head.rotation.x += act.nod
    if (this.realistic) this.realistic.animate(act, t, stride)
    else if (this.head.morphTargetInfluences) {
      const m = this.head.morphTargetInfluences
      m[0] = act.blink
      m[1] = act.brow
      m[2] = act.smile
      m[3] = act.open
      m[4] = act.round - 0.35 * act.wide
    }
    if (discussing) {
      const nod = Math.pow(Math.max(0, Math.sin(t * 1.74)), 8)
      this.head.rotation.x +=
        -0.085 + (speaking ? 0.14 * this.accent + 0.032 * Math.sin(t * 4) : 0.092 * nod)
      this.head.rotation.y += this.attention * 0.53 + 0.12 * Math.sin(t * 1.43)
      this.head.rotation.z += 0.035 * this.attention
      this.torso.rotation.x += 0.063 * this.accent
      this.torso.rotation.y = 0.112 * this.attention
    } else {
      this.torso.rotation.y = 0
      this.torso.rotation.x += gesture * 0.045
    }
    if (this.natural) {
      this.natural.pose({
        t,
        stride,
        phase: this.phase,
        gait,
        breath: breathing,
        posture: f,
        typing: this.typing,
        speaking: gesture,
        spread: act.spread,
        attention: this.attention,
        gesture: visit === 'brief' || visit === 'chat' || visit === 'coffee',
        meeting: discussing,
      })
      return
    }
    if (this.seat) {
      this.seat.position.set(0.028 * stride, 0.668 + rise, 0.012 + 0.05 * f)
      this.seat.scale.set(0.205 * width, 0.118, 0.158 * radius)
      this.seat.rotation.x = -0.9 * f
    }
    for (const l of this.limbs) {
      const s = l.side
      const swing = stride * s,
        lift = gait * Math.max(0, s * Math.cos(this.phase))
      const hip = v(0.154 * s * width, 0.66 + rise, 0)
      const ankle = v(0.174 * s, 0.125 + 0.126 * lift, mix(0.316 * swing, 0.516, f))
      // Solve the two-segment knee in the sagittal plane, keeping the shoes
      // on the floor through the weight transfer into the chair.
      const dz = ankle.z,
        dy = hip.y - ankle.y
      const len = Math.hypot(dy, dz),
        arc = Math.sqrt(
          Math.max(0, (0.446 + 0.024 * f + h * 0.36) ** 2 - len ** 2 / 4),
        )
      const knee = v(0.172 * s, hip.y - dy / 2 + (arc * dz) / len, dz / 2 + (arc * dy) / len)
      connect(l.thigh, hip, knee, 0.139 * radius)
      connect(l.shin, knee, ankle, 0.111 * radius)
      // The sole rests on the floor; the flat-bottomed upper sits on the sole.
      const tread = ankle.y - 0.125
      l.sole.position.set(ankle.x, tread + 0.42 * l.sole.scale.y, ankle.z + 0.075)
      l.shoe.position.set(ankle.x, tread + 0.84 * l.sole.scale.y + 0.32 * l.shoe.scale.y - 0.006, ankle.z + 0.06)
      const shoulder = v(
        0.263 * s * width + 0.028 * stride,
        1.165 + rise + 0.475 * h,
        0.046 + 0.138 * midway,
      )
      const press = Math.sin(16 * t + s * 1.55)
      const elbow = v(
        0.387 * s * width,
        1.013 + rise + 0.27 * h - 0.198 * (1 - f),
        mix(0.074 - 0.158 * swing, 0.339, f),
      )
      const hand = v(
        s * mix(0.385 * width, 0.205, f) + 0.041 * this.typing * Math.sin(4 * t + s),
        mix(0.876 + 1.19 * h + Math.abs(swing) * 0.112, 1.073, f) +
          0.081 * midway +
          0.065 * this.typing * press,
        mix(0.147 - 0.314 * swing, 0.69, f) + this.typing * (0.093 + 0.038 * Math.cos(8 * t + s)),
      )
      if (sit && !working && !discussing && !visit) {
        hand.y -= 0.163 * f
        hand.z -= 0.343 * f
        hand.x += s * 0.062 * f
      }
      if (gesture > 0) {
        const emphasis =
          s === 1
            ? gesture
            : Math.max(
                act.spread * (1 - gait) * (1 - this.typing),
                gesture * 0.42 * Math.max(0, Math.cos(2.7 * t)),
              )
        hand.lerp(
          v(s * (0.39 + 0.067 * Math.sin(t * 4)), 1.54 + 0.08 * Math.sin(t * 5), 0.46),
          emphasis,
        )
        elbow.y += 0.103 * emphasis
      }
      if (visit === 'brief' || visit === 'chat' || visit === 'coffee') {
        if (s === 1 && !cues.mouth?.cue) hand.set(0.33, 1.343 + 0.136 * Math.sin(3 * t), 0.513)
      }
      connect(l.upper, shoulder, elbow, 0.139 * radius)
      connect(l.lower, elbow, elbow.clone().lerp(hand, 0.654), 0.111 * radius)
      l.hand.position.copy(hand)
      l.thumb.position.copy(hand).add(v(-s * 0.069, 0.043, 0.019))
    }
  }
}
