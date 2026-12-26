import { rehearsal, type Direction } from './performance'
import type { Surface } from '../photo/surface'
import { faceHandle } from './facePicking'
import * as T from 'three'
import type { Appearance } from '../../../../../shared/domain/office/appearance'
import { EmployeeFigure } from './actor'
import { loadStudio } from './geometry'

export const actions = ['站立', '走路', '坐下', '打字', '开会'] as const
export type Action = (typeof actions)[number]
export type PreviewState = {
  look: number
  value: Appearance
  surface?: Surface
  direction?: () => Direction | undefined
  action: Action
  paused: boolean
  detail: boolean
  zoom: number
  angle: number
}

// A separate scene keeps a fitting session out of the live simulation.
// All motion, including the transition into a chair, comes from the office rig.
export function preview(canvas: HTMLCanvasElement, initial: PreviewState) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!context) return
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  renderer.toneMapping = T.AgXToneMapping
  renderer.toneMappingExposure = 1.47
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.setClearColor(0, 0)
  renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2))
  const studio = loadStudio(new Set(['chair1', 'worktop', 'keyboard', 'clayCup', 'paper']))
  const scene = new T.Scene(),
    stage = new T.Group()
  const camera = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 24)
  const sun = new T.DirectionalLight(0xffebce, 2.64)
  sun.position.set(-3.5, 5.8, 4.1)
  sun.target.position.set(0, 1, 0)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, {
    left: -2.3,
    right: 2.3,
    top: 2.3,
    bottom: -2.3,
    near: 0.25,
    far: 14,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.006
  sun.shadow.radius = 2.4
  sun.shadow.bias = -0.00034
  const rim = new T.DirectionalLight(0xffdfae, 4.1)
  rim.position.set(1, 3, -3)
  const fill = new T.DirectionalLight(0xe1f5ff, 0.76)
  fill.position.set(4, 2, 1)
  scene.add(stage, new T.HemisphereLight(0xfff9ef, 0xffd4b0, 1.66), sun, sun.target, rim, fill)
  const plinth = new T.Group()
  const tiers = [
    [1.09, 0.13, -0.075, 0xffefd0],
    [1.073, 0.034, -0.143, 0xdba966],
    [1.028, 0.102, -0.199, 0x85a791],
  ].map(([radius, h, y, color]) => {
    const mesh = new T.Mesh(
      new T.CylinderGeometry(radius, radius, h, 96),
      new T.MeshStandardMaterial({ color, roughness: 0.74 }),
    )
    mesh.position.y = y
    mesh.receiveShadow = true
    plinth.add(mesh)
    return mesh
  })
  scene.add(plinth)
  const chair = studio.part('chair1')
  const desk = new T.Group(),
    keyboard = studio.part('keyboard')
  const worktop = studio.part('worktop')
  worktop.scale.set(0.413, 1, 0.537)
  worktop.position.z = 0.95
  keyboard.position.set(0, 0.976, 0.774)
  keyboard.rotation.y = Math.PI
  const cup = studio.part('clayCup')
  cup.position.set(-0.625, 0.97, 0.91)
  const paper = studio.part('paper')
  paper.position.set(0.32, 0.972, 0.935)
  paper.scale.setScalar(0.74)
  desk.add(worktop, keyboard, cup, paper)
  stage.add(chair, desk)
  let dirty = true
  const refresh = () => {
    dirty = true
  }
  let state = initial,
    figure = new EmployeeFigure(studio, state.look, state.value, undefined, state.surface, refresh)
  stage.add(figure.root)
  const seated = () => state.action !== '走路' && state.action !== '站立'
  figure.pose(0, 0, 0, seated(), false, true)
  let time = 0,
    last = 0,
    frame = 0,
    width = 0,
    height = 0
  const focus = new T.Vector3()
  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    const dt = Math.min((now - last) / 1000, 0.067)
    if (!dirty && (state.paused || dt < 1 / 45)) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    if (width !== w || height !== h) {
      width = w
      height = h
      renderer.setSize(w, h, false)
    }
    last = now
    const step = state.paused ? 0 : dt
    time += step
    const meeting = state.action === '开会',
      working = state.action === '打字'
    const walk = state.action === '走路' && figure.standing
    const direction = state.direction?.()
    figure.pose(
      step,
      time,
      walk ? Math.max(Number.EPSILON, step * 1.38) : 0,
      seated(),
      working,
      false,
      undefined,
      meeting ? 0 : undefined,
      2,
      direction && !direction.mouth && meeting
        ? { ...direction, mouth: rehearsal(time, 0, 2) }
        : direction,
    )
    chair.visible = seated() || !figure.standing
    desk.visible = meeting || working
    keyboard.visible = working
    paper.visible = meeting
    const f = figure.posture
    plinth.scale.set(desk.visible ? 1.53 : 1, 1, desk.visible ? 1.53 : 1)
    stage.rotation.y = state.angle
    const close = state.zoom > 1.45 && (state.detail || figure.faceScale < 1)
    const span = close
      ? ((Math.max(4.06, (((4.13 * h) / w) * state.value.width) / 100) * state.value.head) /
          100 /
          state.zoom) *
        figure.faceScale
      : Math.max(figure.faceScale < 1 ? 3.47 : 4.06, ((desk.visible ? 3.8 : 2.46) * h) / w) /
        state.zoom
    const center =
      1.384 - f * 0.113 + Math.min(1, Math.max(0, (state.zoom - 1) / 1.1)) * (0.837 - 0.142 * f)
    if (close) {
      figure.faceAnchor.getWorldPosition(focus)
      focus.y += 0.065 * figure.faceScale
    } else focus.set(0, center, 0)
    camera.position.copy(focus)
    camera.position.y += close ? 0.16 : 1.48
    camera.position.z += 8
    camera.lookAt(focus)
    camera.top = span / 2
    camera.bottom = -span / 2
    camera.right = (span * w) / h / 2
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    dirty = false
  }
  const resize = new ResizeObserver(() => {
    dirty = true
  })
  resize.observe(canvas)
  frame = requestAnimationFrame(draw)
  return {
    pick(x: number, y: number) {
      return faceHandle(
        figure.faceAnchor,
        camera,
        state.value.sculpt,
        width,
        height,
        x,
        y,
        state.value.contour,
      )
    },
    update(next: PreviewState) {
      if (state.value !== next.value) {
        const { sculpt: _previous, contour: before, ...from } = state.value
        const { sculpt, contour, ...to } = next.value
        if (before?.refined === contour?.refined && JSON.stringify(from) === JSON.stringify(to)) {
          figure.sculpt(sculpt, contour)
        } else {
          const replacement = new EmployeeFigure(
            studio,
            next.look,
            next.value,
            figure,
            next.surface,
            refresh,
          )
          figure.dispose()
          figure = replacement
          stage.add(figure.root)
        }
      }
      const changed = state.action !== next.action
      state = next
      if (changed && state.paused) figure.pose(0, time, 0, seated(), false, true)
      dirty = true
    },
    dispose() {
      cancelAnimationFrame(frame)
      resize.disconnect()
      figure.dispose()
      sun.shadow.dispose()
      for (const mesh of tiers) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      scene.clear()
      studio.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
