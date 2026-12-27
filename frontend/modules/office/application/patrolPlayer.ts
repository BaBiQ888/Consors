import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { appearanceFor, type Appearance } from '../../../../shared/domain/office/appearance'
import { EmployeeFigure } from './showroom/actor'
import type { Studio } from './showroom/geometry'
import type { Period } from './studio'
import { eyeHeight } from './patrol'
import { visibleSurfaces } from './patrolAim'
import { PatrolHands } from './patrolHands'
import { shade } from './shade'

const outfit: Appearance = {
  ...appearanceFor(5), top: 'hoodie', topColor: '#196158', accent: '#e7a542',
  bottomColor: '#293e49', hairColor: '#3c2624', shoeColor: '#fff1d2', head: 91,
}
const up = new T.Vector3(0, 1, 0)

// The eye camera is the collision and interaction origin. The boom is
// visual only. It retracts immediately, and extends smoothly on clearance.
export class ShoulderCamera {
  readonly view = new T.PerspectiveCamera(72, 1, 0.045, 110)
  private readonly probe = new T.Raycaster()
  private length = Infinity
  private readonly arm = new T.Vector3()
  private readonly side = new T.Vector3()
  private readonly previous = new T.Vector3()
  private readonly previousArm = new T.Vector3()
  private untilProbe = 0
  private limit = 0
  private readonly target = new T.Vector3()
  reset() { this.length = Infinity; this.untilProbe = 0 }
  follow(eyes: T.PerspectiveCamera, scene: T.Scene, dt: number, still: boolean) {
    const { position, aspect } = eyes
    const direction = eyes.getWorldDirection(this.target)
    const right = this.side.crossVectors(direction, up).normalize()
    const distance = Math.min(3.6, 3.12 + 0.5 * Math.max(0, 1 - aspect))
    this.arm.copy(right).multiplyScalar(Math.min(1.35, aspect * 2.14)).addScaledVector(direction, -distance)
    this.arm.y = T.MathUtils.clamp(this.arm.y + 1.05, -0.26, 4.52 - position.y)
    const size = this.arm.length()
    this.untilProbe -= dt
    if (this.untilProbe <= 0 || !position.equals(this.previous) || !this.arm.equals(this.previousArm)) {
      this.untilProbe = 0.1
      this.previous.copy(position)
      this.previousArm.copy(this.arm)
      scene.updateMatrixWorld()
      const surfaces = visibleSurfaces(scene)
      this.limit = size
      // Also trace along both shoulders. A single centre ray fits through a
      // window frame or above a cabinet even when the character is obscured.
      for (const offset of [0, -0.18, 0.18]) {
        const {origin, direction} = this.probe.ray
        origin.copy(position).addScaledVector(right, offset)
        if (offset) origin.y -= 0.67
        direction.copy(position).add(this.arm).addScaledVector(right, offset * 0.6).sub(origin)
        if (offset) direction.y -= 0.16
        const span = direction.length()
        direction.normalize()
        this.probe.far = span + 0.2
        const block = this.probe.intersectObjects(surfaces, false)[0]
        if (block) this.limit = Math.min(this.limit, Math.max(0, block.distance - 0.2) * size / span)
      }
    }
    this.arm.normalize()
    this.length = still || this.limit <= this.length ? this.limit :
      T.MathUtils.lerp(this.length, this.limit, 1 - Math.exp(-dt * 9))
    if (this.length < 1.04) return eyes
    const camera = this.view
    camera.position.copy(position).addScaledVector(this.arm, this.length)
    camera.lookAt(direction.multiplyScalar(3.25).add(position))
    const fov = (aspect < 1 ? 81 : 76) + Math.max(0, 2.7 - this.length) * 9
    if (camera.aspect !== aspect || camera.fov !== fov) {
      camera.aspect = aspect
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    return camera
  }
}

// Integrate only resolved motion. Pressing against a wall neither walks
// the avatar in place nor pumps the hands. The phase survives a view switch.
export class PatrolGait {
  private previous?: T.Vector3
  private phase = 0
  pace = 0
  swing = 0
  turn = 0
  reset() {
    this.previous = undefined
    this.turn = this.pace = this.swing = 0
  }
  step(p: T.Vector3, yaw: number, dt: number, still: boolean) {
    const last = this.previous ??= p.clone()
    const dx = p.x - last.x, dz = p.z - last.z
    last.copy(p)
    const distance = Math.hypot(dx, dz)
    const moving = !still && distance > 0.0001 && dt > 0
    const amount = still ? 1 : 1 - Math.exp(-dt * 14)
    const weight = moving ? Math.min(1, distance / (dt * 4.5)) : 0
    this.pace += (weight - this.pace) * amount
    if (moving) this.phase += distance * Math.PI / 0.639
    this.swing = Math.sin(this.phase) * this.pace
    const target = moving ? Math.atan2(-dx, -dz) - yaw : 0
    const angle = this.turn + Math.atan2(Math.sin(target - this.turn), Math.cos(target - this.turn)) * amount
    this.turn = still ? 0 : Math.atan2(Math.sin(angle), Math.cos(angle))
    return moving ? distance : 0
  }
}

function satchel() {
  const bag = new T.Group()
  const pieces = new Set<T.Mesh<RoundedBoxGeometry, T.MeshStandardMaterial>>()
  const part = (color: string, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const item = new T.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(0.064, d / 2)),
      new T.MeshStandardMaterial({color}))
    item.position.set(x, y, z)
    item.castShadow = item.receiveShadow = true
    bag.add(item)
    pieces.add(item)
    return item
  }
  for (const side of [-1, 1]) {
    part('#573f33', side * 0.192, 0.18, 0.152, 0.056, 0.27, 0.12).rotation.x = 0.46
  }
  part('#864227', 0, 0, 0, 0.55, 0.535, 0.21)
  part('#bf7139', 0, 0.094, -0.09, 0.53, 0.32, 0.102)
  part('#e5a85a', 0, -0.131, -0.109, 0.422, 0.18, 0.087)
  part('#603e32', 0, 0.02, -0.156, 0.09, 0.177, 0.033)
  part('#ffda83', 0, 0.008, -0.18, 0.065, 0.052, 0.018)
  return {
    bag,
    dispose() { pieces.forEach(p => { p.material.dispose(); p.geometry.dispose() }) },
  }
}

export class PatrolPlayer {
  readonly body: EmployeeFigure
  private readonly kit = satchel()
  private readonly hands = new PatrolHands(outfit.skin, outfit.topColor, outfit.accent)
  private readonly gait = new PatrolGait()
  private readonly shoulder = new ShoulderCamera()
  private showHands = false
  constructor(studio: Studio) {
    this.body = new EmployeeFigure(studio, 5, outfit)
    this.body.pose(0, 0, 0, false, false, true)
    this.body.root.name = 'patrol-player'
    this.body.root.visible = false
    this.body.root.add(this.kit.bag)
    shade(this.body.root, 0, 0, 1.22, 1.02)
    // Never let the player's silhouette or accessories block picking or the boom.
    this.body.root.traverse(node => { node.raycast = () => {} })
    studio.scene.add(this.body.root)
  }
  reset() {
    this.gait.reset()
    this.shoulder.reset()
  }
  update(eyes: T.PerspectiveCamera, scene: T.Scene, third: boolean, reading: boolean, talking: boolean,
    time: number, dt: number, still: boolean, period: Period) {
    const root = this.body.root
    const p = eyes.position
    const distance = this.gait.step(p, eyes.rotation.y, dt, still)
    if (!third || talking) this.shoulder.reset()
    const view = third && !talking ? this.shoulder.follow(eyes, scene, dt, still) : eyes
    root.visible = view !== eyes
    this.showHands = !root.visible && !reading
    if (root.visible) {
      root.position.set(p.x, p.y - eyeHeight, p.z)
      root.rotation.y = Math.PI + eyes.rotation.y + this.gait.turn
      this.body.pose(dt, time, distance, false, false, still)
      this.body.patrolLook(true, 0, 1)
      this.kit.bag.position.set(0, 1.247 + this.gait.pace * 0.044, -0.249)
      this.kit.bag.rotation.z = this.gait.swing * 0.07
    }
    if (this.showHands)
      this.hands.pose(eyes.aspect, still ? 0 : time, this.gait.swing, this.gait.pace, period)
    return view
  }
  overlay(renderer: T.WebGLRenderer) {
    if (this.showHands) this.hands.draw(renderer)
  }
  dispose() {
    this.hands.dispose()
    this.kit.dispose()
    this.body.dispose()
  }
}
