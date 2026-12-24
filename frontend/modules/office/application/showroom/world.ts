import * as T from 'three'
import { meeting } from '../../../../../shared/domain/collaboration/project'
import { visits, type Room, type Visit } from '../../../../../shared/domain/office/rooms'
import type { EventHooks, office, WorldState } from '../office'
import { speech } from '../life'
import { shade, freeShadows } from '../shade'
import { deskSignal } from '../studio'
import { loadStudio } from './geometry'
import { StudioMotion } from './motion'
import { seats, shots, platform } from './routes'

const clamp = T.MathUtils.clamp
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const rad = T.MathUtils.degToRad
const visitsOnBreak: Visit[] = ['dog', 'coffee', 'chat', 'read', 'cat', 'files']

export function showroom(
  canvas: HTMLCanvasElement,
  overlay: HTMLElement,
  hooks: EventHooks,
  preview: (phase: string) => void,
): ReturnType<typeof office> | undefined {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!gl) return
  const studio = loadStudio()
  const { scene } = studio
  const renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(Math.max(1.25, window.devicePixelRatio || 1), 1.65))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.AgXToneMapping
  renderer.toneMappingExposure = 1.35
  renderer.setClearColor(0, 0)
  const camera = new T.OrthographicCamera(-9, 9, 8, -8, 0.1, 90)
  const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  let state: WorldState
  let time = 0,
    prev = 0,
    raf = 0,
    idle = 15,
    turn = 0,
    phase = ''
  const motion = new StudioMotion(studio, hooks.activity, (text) => {
    if (phase !== text) preview(text)
    phase = text
  })
  const chairs = seats.map((at) => {
    const chair = studio.part('chair' + at.chair)
    chair.rotation.y = at.face
    scene.add(chair)
    shade(scene, at.x, at.z, 1.32, 1.45, platform(at) + 0.012)
    return chair
  })
  const furniture = new T.Group()
  scene.add(furniture)
  shade(furniture, 2.66, -0.37, 2.23, 2.08)
  shade(furniture, 10.29, -4.65, 1.65, 1.52, 0.078)
  shade(furniture, 5.75, -3.46, 6.23, 3.42)
  shade(furniture, 9.51, -6.56, 4.52, 1.89)
  shade(furniture, 9, -3.91, 1.43, 1.41, 0.063)
  shade(furniture, 3.33, -8.16, 3.79, 2.17, 0.187)
  shade(furniture, 3.33, -8.16, 4.72, 2.87, 0.183)
  shade(furniture, 2.55, -0.33, 2.54, 1.74)
  shade(furniture, 7.71, -1.17, 3.91, 1.21)
  shade(furniture, 0.69, -2.56, 1.92, 6.83)

  const pets = [studio.cat, studio.dog]
  const petLocations = [v(3.87, 2.18, -5.21), v(8.97, 1.45, -3.91)]
  const happy = [0, 0]
  let showPath = false
  let width = 1,
    height = 1,
    panX = 0,
    panY = 0,
    zoom = 1,
    azimuth = 0,
    room: Room = 'all'
  function frame() {
    const [x, y, z, w, h, angle, tilt] = showPath
      ? [4.22, 3.034, 1.395, 9.25, 6.24, 42, 24]
      : shots[room]
    const a = rad(angle + azimuth),
      e = rad(tilt)
    const focus = v(x, z, -y)
    camera.position
      .set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
      .multiplyScalar(26)
      .add(focus)
    camera.lookAt(focus)
    const unit = Math.min(width / w, height / h) * zoom
    panX = clamp(panX, -width * 0.62 * zoom, width * 0.62 * zoom)
    panY = clamp(panY, -height * 0.62 * zoom, height * 0.62 * zoom)
    camera.left = (-width / 2 - panX) / unit
    camera.right = (width / 2 - panX) / unit
    camera.top = (height / 2 + panY) / unit
    camera.bottom = (-height / 2 + panY) / unit
    camera.near = room === 'meeting' && !azimuth ? 24.645 : 0.1
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  function size() {
    const rect = canvas.getBoundingClientRect()
    width = Math.max(1, rect.width)
    height = Math.max(1, rect.height)
    renderer.setSize(width, height, false)
    frame()
  }
  const resize = new ResizeObserver(size)
  resize.observe(canvas)
  size()
  function view(key: Room) {
    showPath = false
    room = key
    zoom = 1
    panX = panY = azimuth = 0
    frame()
    hooks.room?.(key, '')
    hooks.zoom(zoom)
  }
  function control(op: string) {
    if (op === 'reset') return view('all')
    if (op === 'preview') {
      const starting = !phase
      const error = motion.rehearse(state.c)
      if (error) hooks.message(error)
      else if (starting) {
        view('all')
        showPath = true
        frame()
      }
      idle = time + 25
      return
    }
    if (op === 'rotate') azimuth = azimuth === 0 ? 21 : azimuth > 0 ? -27 : 0
    if (op === 'plus' || op === 'minus')
      zoom = clamp(zoom * (op === 'plus' ? 1.16 : 1 / 1.16), 0.63, 3.24)
    frame()
    hooks.zoom(zoom)
  }
  function wheel(e: WheelEvent) {
    e.preventDefault()
    const rect = canvas.getBoundingClientRect()
    const old = zoom
    zoom = clamp(old * Math.exp(-e.deltaY * 0.00175), 0.63, 3.24)
    panX += (e.clientX - rect.left - width / 2 - panX) * (1 - zoom / old)
    panY += (e.clientY - rect.top - height / 2 - panY) * (1 - zoom / old)
    frame()
    hooks.zoom(zoom)
  }
  function visit(kind: Visit, report?: string) {
    if (phase) control('preview')
    const result = motion.visit(state.c, kind, '', report)
    if (result.error) return hooks.message(result.error)
    idle = time + 19
    view(visits[kind].room)
    if (!report) hooks.message(result.names + ' · ' + visits[kind].action)
  }
  function play(id: string) {
    const i = Number(id)
    happy[i] = time + 1.8
    hooks.message(i ? '豆包在等你扔球' : '橘子在午睡')
  }
  const ray = new T.Raycaster()
  const point = new T.Vector2()
  function hit(e: Pick<PointerEvent, 'clientX' | 'clientY'>) {
    const rect = canvas.getBoundingClientRect()
    point.set(((e.clientX - rect.left) / width) * 2 - 1, 1 - ((e.clientY - rect.top) / height) * 2)
    ray.setFromCamera(point, camera)
    const people = [...motion.actors]
    const top = ray.intersectObjects([...people.map(([, a]) => a.root), ...pets], true)[0]
    if (!top) return
    let node = top.object
    while (node.parent && node.parent !== scene) node = node.parent
    const staff = people.find(([, a]) => a.root === node)
    if (staff) return { kind: 'staff', id: staff[0] }
    return { kind: 'pet', id: node === pets[0] ? '0' : '1' }
  }
  let drag: { id: number; x: number; y: number; px: number; py: number; pet?: string } | undefined
  function down(e: PointerEvent) {
    if (e.button !== 0 || drag) return
    const picked = hit(e)
    if (picked?.kind === 'staff') {
      if (hooks.beginStaff) hooks.beginStaff(e, picked.id)
      else hooks.pick({ kind: 'staff', id: picked.id })
      return
    }
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: panX, py: panY, pet: picked?.id }
  }
  function move(e: PointerEvent) {
    if (!drag) {
      canvas.style.cursor = hit(e) ? 'pointer' : 'grab'
      return
    }
    if (e.pointerId !== drag.id) return
    panX = drag.px + e.clientX - drag.x
    panY = drag.py + e.clientY - drag.y
    canvas.style.cursor = 'grabbing'
    frame()
  }
  function up(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return
    if (
      drag.pet &&
      e.type === 'pointerup' &&
      Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4
    )
      play(drag.pet)
    drag = undefined
    canvas.style.cursor = 'grab'
  }
  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  function update(next: WorldState) {
    state = next
    studio.illuminate(next.period ?? 'day')
    motion.sync(next.c)
    for (const a of motion.actors.values()) {
      if (!a.root.userData.shadow) {
        shade(a.root, 0, 0, 1.34, 1.25)
        a.root.userData.shadow = true
      }
    }
  }
  function label(key: string, p: T.Vector3, offset = 0, hide = false) {
    const el = overlay.querySelector<HTMLElement>('[data-pin="' + key + '"]')
    if (!el) return
    const xy = p.clone()
    xy.y += offset
    xy.project(camera)
    el.hidden = hide || xy.z < -1 || xy.z > 1
    if (!el.hidden) {
      el.style.left = ((1 + xy.x) * width) / 2 + 'px'
      el.style.top = ((1 - xy.y) * height) / 2 + 'px'
    }
    return el
  }
  function tick(now: number) {
    raf = requestAnimationFrame(tick)
    if (!state || document.hidden || now - prev < 30) return
    const dt = Math.min(0.1, (now - prev) / 1000)
    time += dt
    prev = now
    const c = state.c
    if (time >= idle && !phase && !still) {
      motion.visit(c, visitsOnBreak[turn++ % visitsOnBreak.length], state.focus)
      idle = time + 21
    }
    motion.step(c, time, dt, still)
    const people = [...motion.actors]
    const live = c.projects?.find(meeting)
    for (const [i, chair] of chairs.entries()) {
      const occupant = people.find(([, a]) => a.seat === i)?.[1]
      const at = seats[i]
      chair.visible = i !== 6 || !!live
      const slide = (1 - (occupant?.posture ?? 1)) * 0.41
      chair.position.set(
        at.x - Math.sin(at.face) * slide,
        platform(at),
        at.z - Math.cos(at.face) * slide,
      )
    }
    for (const [id, a] of people) {
      const p = a.root.position
      label('e' + id, p, 2.62 + 0.34 * (1 - a.posture), a.activity === '开会中' && a.seated)
      if (deskSignal(c, id)) label('mail' + id, v(p.x + 0.86, p.y + 2.27, p.z))
    }
    const report = people.find(([, a]) => a.trip?.kind === 'brief')?.[1].trip
    const text = report && speech(report, c, time)
    const speaker = text && motion.actors.get(text.speaker)
    const bubble = label('smalltalk', speaker?.root.position ?? v(0, 0, 0), 2.77, !speaker)
    if (text && bubble && bubble.textContent !== text.line) bubble.textContent = text.line
    label('archive', v(7.75, 1.64, -1.17))
    label('meeting', v(3.33, 3.6, -8.31))
    for (const i of [0, 1]) label('pet' + i, petLocations[i], 0, happy[i] <= time)
    renderer.render(scene, camera)
  }
  raf = requestAnimationFrame(tick)
  return {
    update,
    view,
    control,
    visit,
    play,
    staffAt(event) {
      const selected = hit(event)
      return selected?.kind === 'staff' ? selected.id : ''
    },
    dispose() {
      cancelAnimationFrame(raf)
      resize.disconnect()
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      studio.dispose()
      freeShadows()
      renderer.dispose()
    },
  }
}
