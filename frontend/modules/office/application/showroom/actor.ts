import * as T from 'three'
import type { Studio } from './geometry'
import type { Visit } from '../../../../../shared/domain/office/rooms'

const gaze = [0.19, 0.232, 0.08, 0.195, 0.193, 0.14]
const fabrics = ['#D68A2D', '#445D4A', '#F1D5AB', '#F1CD8C', '#3D604F', '#F0CC95']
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
  private readonly gaze: number
  private phase = 0
  private typing = 0
  private bend = 1
  constructor(
    studio: Studio,
    readonly look: number,
  ) {
    const model = [2, 1, 4, 5, 0, 3][look % 6] ?? 4
    const fabric = fabrics[model]
    this.gaze = gaze[look % 6] ?? 0
    this.head = studio.part('head' + model)
    this.head.position.set(0, 1.813, 0.065)
    this.torso.add(studio.part('body' + model), this.head)
    this.root.add(this.torso)
    this.limbs = [-1, 1].map((side) => {
      const upper = studio.limb(fabric),
        lower = studio.limb(fabric),
        hand = studio.limb('#FFC198', true)
      const thumb = studio.limb('#FFC198', true)
      const thigh = studio.limb('#665049'),
        shin = studio.limb('#544643')
      const shoe = studio.limb('#FFF1D6', true),
        sole = studio.limb('#D3A076', true)
      hand.scale.set(0.103, 0.093, 0.112)
      thumb.scale.set(0.049, 0.054, 0.058)
      shoe.scale.set(0.138, 0.118, 0.201)
      sole.scale.set(0.139, 0.055, 0.205)
      this.root.add(upper, lower, hand, thumb, thigh, shin, shoe, sole)
      return { side, upper, lower, hand, thumb, thigh, shin, shoe, sole }
    })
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
    const rise = 0.351 * (1 - f) + 0.041 * Math.abs(stride) + breathing
    this.torso.position.set(0.028 * stride, rise, 0.157 * midway)
    this.torso.rotation.x = -0.03 * midway + 0.018 * this.typing
    this.head.rotation.set(
      0.04 + f * 0.077 + this.typing * (0.047 + 0.022 * Math.sin(8 * t)),
      0.084 * Math.sin(t * 1.04) + this.gaze * f,
      0.034 * Math.sin(t * 1.89),
    )
    const discussing = !still && meetingSeat !== undefined && !gait
    const speaking = discussing && Math.floor(time / 2) % participants === meetingSeat
    if (discussing) {
      this.head.rotation.x += 0.08 * Math.sin(t * (speaking ? 5 : 2.2)) - 0.08
      this.head.rotation.y += 0.18 * Math.sin(t * 1.7)
    }
    for (const l of this.limbs) {
      const s = l.side
      const swing = stride * s,
        lift = gait * Math.max(0, s * Math.cos(this.phase))
      const hip = v(0.154 * s, 0.66 + rise, 0)
      const ankle = v(0.174 * s, 0.125 + 0.126 * lift, mix(0.316 * swing, 0.516, f))
      // Solve the two-segment knee in the sagittal plane, keeping the shoes
      // on the floor through the weight transfer into the chair.
      const dz = ankle.z,
        dy = hip.y - ankle.y
      const len = Math.hypot(dy, dz),
        arc = Math.sqrt(Math.max(0, 0.47 ** 2 - len ** 2 / 4))
      const knee = v(0.172 * s, hip.y - dy / 2 + (arc * dz) / len, dz / 2 + (arc * dy) / len)
      connect(l.thigh, hip, knee, 0.139)
      connect(l.shin, knee, ankle, 0.111)
      l.shoe.position.copy(ankle)
      l.shoe.position.z += 0.071
      l.sole.position.copy(l.shoe.position)
      l.sole.position.y -= 0.07
      const shoulder = v(0.263 * s + 0.028 * stride, 1.165 + rise, 0.046 + 0.138 * midway)
      const press = Math.sin(16 * t + s * 1.55)
      const elbow = v(
        0.387 * s,
        1.013 + rise - 0.198 * (1 - f),
        mix(0.074 - 0.158 * swing, 0.339, f),
      )
      const hand = v(
        s * mix(0.385, 0.205, f) + 0.041 * this.typing * Math.sin(4 * t + s),
        mix(0.876 + Math.abs(swing) * 0.112, 1.073, f) +
          0.081 * midway +
          0.065 * this.typing * press,
        mix(0.147 - 0.314 * swing, 0.69, f) + this.typing * (0.093 + 0.038 * Math.cos(8 * t + s)),
      )
      if (speaking && s === 1)
        hand.set(0.39 + 0.065 * Math.sin(t * 4), 1.36 + 0.1 * Math.sin(t * 5), 0.53)
      if (visit === 'brief' || visit === 'chat' || visit === 'coffee') {
        if (s === 1) hand.set(0.33, 1.343 + 0.136 * Math.sin(3 * t), 0.513)
      }
      connect(l.upper, shoulder, elbow, 0.139)
      connect(l.lower, elbow, elbow.clone().lerp(hand, 0.654), 0.111)
      l.hand.position.copy(hand)
      l.thumb.position.copy(hand).add(v(-s * 0.069, 0.043, 0.019))
    }
  }
}
