import { periodAt, illumination, deskSignal, type Period } from './studio'
import { meeting, roles, reserved } from './project'
import * as T from 'three'
import { architecture, disposeArt, free, furnishing, person, pet, postMarker } from './art'
import { allowed, footprint, route, petPads, type Point, type Company, type Item } from './model'
import { software } from './software'

export type Selection = { kind: 'item' | 'staff' | 'pet' | 'floor'; id: string }
export type WorldState = { c: Company; build: boolean; selected: string; focus: string; period?: Period }
export type EventHooks = {
  pick: (s: Selection) => void
  move: (i: Item) => void
  message: (s: string) => void
  activity: (id: string, s: string) => void
  zoom: (n: number) => void
}
function setPeriod(scene: T.Scene, period: Period) {
  if (scene.userData.period === period) return
  const previous = scene.getObjectByName('interior')
  if (previous) {
    previous.traverse((o) => {
      if (o instanceof T.DirectionalLight) o.shadow.dispose()
    })
    free(previous)
  }
  const room = architecture(period)
  room.name = 'interior'
  room.add(illumination(period))
  scene.add(room)
  scene.userData.period = period
}
export function sceneBase(period: Period = 'day') {
  const scene = new T.Scene()
  setPeriod(scene, period)
  return scene
}
export function positionCamera(
  camera: T.OrthographicCamera,
  width: number,
  height: number,
  angle: number,
  zoom: number,
  x: number,
  y: number,
) {
  const center = new T.Vector3(0, 1.49, 0)
  const elevation = 0.633
  camera.position.set(30 * Math.sin(angle), 30 * Math.tan(elevation), 30 * Math.cos(angle)).add(center)
  camera.lookAt(center)
  const s = Math.abs(Math.sin(angle)),
    c = Math.abs(Math.cos(angle))
  const boundsX = c * 14.4 + s * 11.4,
    boundsY = (s * 14.4 + c * 11.4) * Math.sin(elevation) + 4.5 * Math.cos(elevation)
  const px = Math.min(width / (boundsX + 0.9), height / (boundsY + 1.1)) * zoom
  camera.left = (-width / 2 - x) / px
  camera.right = (width / 2 - x) / px
  camera.top = (height / 2 + y) / px
  camera.bottom = (-height / 2 + y) / px
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}
const seatPoint = (desk: Item): Point => ({ x: desk.x, z: desk.z - 0.61 })
const locations = [
  { x: 1, z: -3.46, text: '冲咖啡' },
  { x: -3.82, z: 0.43, text: '休息中' },
  { x: 4.35, z: -1.62, text: '查资料' },
  { x: 4.42, z: 1.33, text: '陪狗狗' },
  { x: -3.96, z: 3.88, text: '看小猫' },
]
export function office(canvas: HTMLCanvasElement, overlay: HTMLElement, hooks: EventHooks) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
  const renderer = gl
    ? new T.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
    : software(canvas)
  if (renderer instanceof T.WebGLRenderer) {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFSoftShadowMap
    renderer.setClearColor(0, 0)
  }
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-9, 9, 8, -8, 0.1, 110)
  const ray = new T.Raycaster(),
    pointer = new T.Vector2(),
    floor = new T.Plane(new T.Vector3(0, 1, 0), 0)
  let state: WorldState,
    w = 0,
    h = 0,
    panX = 0,
    panY = 0,
    angle = 0.483,
    zoom = 1
  let raf = 0,
    prev = 0,
    elapsed = 0,
    nextIdle = 9,
    turn = 0,
    lastLocation = -1
  const pieces = new Map<string, T.Group>()
  const mail = new Map<string, { root: T.Group; review: boolean }>()
  let minute: T.Object3D | undefined, hour: T.Object3D | undefined
  const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const actors = new Map<
    string,
    ReturnType<typeof person> & {
      seat: string
      look: number
      path: Point[]
      target: string
      until: number
      activity: string
    }
  >()
  const pets = [pet(false), pet(true)]
  const happy = [0, 0]
  const entities = new Map<T.Object3D, Selection>()
  const pickable = (root: T.Group, s: Selection) => {
    scene.add(root)
    entities.set(root, s)
  }
  pets.forEach(({ root }, i) => {
    root.position.set(petPads[i].x, 0.09, petPads[i].z)
    root.rotation.y = i ? -0.22 : 0.92
    pickable(root, { kind: 'pet', id: String(i) })
  })
  const grid = new T.GridHelper(14, 28, 0x316859, 0x468e7a)
  grid.scale.z = 11 / 14
  grid.position.y = 0.098
  grid.material.transparent = true
  grid.material.opacity = 0.36
  scene.add(grid)
  const marker = new T.Mesh(
    new T.BoxGeometry(1, 0.062, 1),
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.61, color: '#52c79d' }),
  )
  marker.userData.marker = true
  marker.visible = false
  scene.add(marker)
  let drag: null | {
    x: number
    y: number
    px: number
    py: number
    origin: Point
    hit: Selection
    moved: boolean
    item?: Item
    preview?: Item
  } = null
  function frameCamera() {
    panX = T.MathUtils.clamp(panX, -w * 0.47 * zoom, w * 0.47 * zoom)
    panY = T.MathUtils.clamp(panY, -h * 0.47 * zoom, h * 0.47 * zoom)
    positionCamera(camera, w, h, angle, zoom, panX, panY)
  }
  function size() {
    const bounds = canvas.getBoundingClientRect()
    w = Math.max(1, bounds.width)
    h = Math.max(1, bounds.height)
    renderer.setSize(w, h, false)
    frameCamera()
  }
  const resize = new ResizeObserver(size)
  resize.observe(canvas)
  size()
  function control(op: string) {
    if (op === 'plus' || op === 'minus')
      zoom = T.MathUtils.clamp(zoom * (op === 'plus' ? 1.16 : 1 / 1.16), 0.62, 2.6)
    if (op === 'reset') {
      panX = 0
      panY = 0
      zoom = 1
      angle = 0.483
    }
    if (op === 'rotate') angle = angle > 0.68 ? 0.125 : angle + 0.234
    hooks.zoom(zoom)
    frameCamera()
  }
  function wheel(e: WheelEvent) {
    e.preventDefault()
    const base = zoom
    zoom = T.MathUtils.clamp(zoom * Math.exp(-e.deltaY * 0.00175), 0.62, 2.6)
    const rect = canvas.getBoundingClientRect()
    panX += (e.clientX - rect.left - w / 2 - panX) * (1 - zoom / base)
    panY += (e.clientY - rect.top - h / 2 - panY) * (1 - zoom / base)
    hooks.zoom(zoom)
    frameCamera()
  }
  function hitAt(e: PointerEvent, track = true) {
    const rect = canvas.getBoundingClientRect()
    pointer.set(((e.clientX - rect.left) / w) * 2 - 1, 1 - ((e.clientY - rect.top) / h) * 2)
    ray.setFromCamera(pointer, camera)
    const point = ray.ray.intersectPlane(floor, new T.Vector3()) || new T.Vector3()
    let hit: Selection = { kind: 'floor', id: '' }
    if (track) {
      scene.updateMatrixWorld()
      const near = ray.intersectObjects([...entities.keys()], true)[0]
      if (near) {
        let node = near.object
        while (node.parent && !entities.has(node)) node = node.parent
        hit = entities.get(node) || hit
        if (state.build && hit.kind === 'staff') hit = { kind: 'item', id: actors.get(hit.id)!.seat }
      }
    }
    return { hit, point }
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || drag) return
    const { hit, point } = hitAt(e)
    canvas.setPointerCapture(e.pointerId)
    drag = {
      hit,
      x: e.clientX,
      y: e.clientY,
      px: panX,
      py: panY,
      moved: false,
      origin: point,
      item: state.build && hit.kind === 'item' ? state.c.items.find((i) => i.id === hit.id) : undefined,
    }
  }
  function move(e: PointerEvent) {
    if (!drag) {
      canvas.style.cursor = hitAt(e).hit.kind === 'floor' ? 'grab' : 'pointer'
      return
    }
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    canvas.style.cursor = 'grabbing'
    if (drag.item) {
      const { point } = hitAt(e, false),
        i = drag.item
      drag.preview = {
        ...i,
        x: Math.round((i.x + point.x - drag.origin.x) * 4) / 4,
        z: Math.round((i.z + point.z - drag.origin.z) * 4) / 4,
      }
      pieces.get(i.id)?.position.set(drag.preview.x, 0.16, drag.preview.z)
    } else {
      panX = drag.px + dx
      panY = drag.py + dy
      frameCamera()
    }
  }
  function up(e: PointerEvent) {
    if (!drag) return
    const d = drag
    drag = null
    canvas.style.cursor = 'grab'
    if (d.item) pieces.get(d.item.id)?.position.set(d.item.x, 0, d.item.z)
    if (e.type === 'pointercancel') return
    if (d.preview) hooks.move(d.preview)
    else if (!d.moved) {
      const s = d.hit
      if (s.kind === 'pet') play(s.id)
      else hooks.pick(s)
    }
  }
  function play(id: string) {
    const i = Number(id)
    happy[i] = elapsed + 2.8
    hooks.message(i ? '豆包叼来了小球，开心地摇起尾巴' : '橘子蹭了蹭你的手，发出呼噜声')
  }
  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  function update(s: WorldState) {
    const changed = state && state.c.id !== s.c.id
    const had = state
    state = s
    const period = s.period ?? periodAt('auto', new Date().getHours())
    if (scene.userData.period !== period) {
      setPeriod(scene, period)
      hour = scene.getObjectByName('hour')
      minute = scene.getObjectByName('minute')
    }
    for (const [id, a] of mail) {
      const signal = deskSignal(s.c, id)
      if (
        changed ||
        s.build ||
        !signal ||
        signal.review !== a.review ||
        !s.c.staff.some((x) => x.id === id)
      ) {
        free(a.root)
        mail.delete(id)
      }
    }
    grid.visible = s.build
    if (changed) {
      control('reset')
      nextIdle = elapsed + 9
      turn = 0
      lastLocation = -1
      drag = null
    }
    for (const [id, m] of pieces)
      if (changed || !s.c.items.some((i) => i.id === id)) {
        entities.delete(m)
        free(m)
        pieces.delete(id)
      }
    for (const i of s.c.items) {
      if (!pieces.has(i.id)) {
        const m = furnishing(i)
        pieces.set(i.id, m)
        pickable(m, { kind: 'item', id: i.id })
      }
      if (drag?.item?.id !== i.id) pieces.get(i.id)!.position.set(i.x, 0, i.z)
    }
    for (const [id, a] of actors) {
      const employee = s.c.staff.find((e) => e.id === id)
      if (changed || !employee || employee.look !== a.look || employee.seat !== a.seat) {
        entities.delete(a.root)
        free(a.root)
        actors.delete(id)
      }
    }
    for (const e of s.c.staff) {
      const seat = s.c.items.find((i) => i.id === e.seat)
      if (!seat) continue
      if (!s.build) {
        const signal = deskSignal(s.c, e.id)
        if (signal && !mail.has(e.id)) {
          const root = postMarker(signal.review)
          root.scale.setScalar(0.85)
          scene.add(root)
          mail.set(e.id, { root, review: signal.review })
        }
        mail.get(e.id)?.root.position.set(seat.x + 1.23, 1.97, seat.z + 0.23)
      }
      if (!actors.has(e.id)) {
        const a = {
          ...person(e.look),
          seat: e.seat,
          look: e.look,
          path: [],
          target: '',
          until: 0,
          activity: '',
        }
        actors.set(e.id, a)
        pickable(a.root, { kind: 'staff', id: e.id })
      }
      const a = actors.get(e.id)!
      if (s.build || !a.target || had?.build !== s.build) {
        a.path = []
        a.target = ''
        a.root.position.set(seat.x, 0, seat.z - 0.61)
        a.root.rotation.y = 0.26
      }
    }
  }
  function label(key: string, position: T.Vector3, yd: number) {
    const el = overlay.querySelector<HTMLElement>('[data-pin="' + key + '"]')
    if (!el) return
    const xy = position.clone()
    xy.y += yd
    xy.project(camera)
    el.style.left = ((xy.x + 1) * w) / 2 + 'px'
    el.style.top = ((1 - xy.y) * h) / 2 + 'px'
  }
  function tick(time: number) {
    raf = requestAnimationFrame(tick)
    if (!state || document.hidden || time - prev < (gl ? 30 : drag ? 100 : 170)) return
    const dt = Math.min(0.25, (time - prev) / 1000)
    prev = time
    elapsed += dt
    const { c, build, selected, focus } = state
    if (minute && hour) {
      const clock = new Date(Date.now())
      minute.rotation.z = (-clock.getMinutes() * Math.PI) / 30
      hour.rotation.z = (-((clock.getHours() % 12) + clock.getMinutes() / 60) * Math.PI) / 6
    }
    for (const [id, { root }] of mail) {
      root.position.y = 1.978 + (still ? 0 : Math.sin(elapsed * 2.76 + root.position.x) * 0.065)
      root.rotation.order = 'YXZ'
      root.rotation.y = angle
      root.rotation.x = -0.52
      label('mail' + id, root.position, 0)
    }
    const room = !build && c.projects?.find(meeting)
    const attending = room ? roles.map((k) => room.members[k].id) : []
    if (!build && (c.projects?.length || c.tasks.some((t) => t.work?.body)))
      label('archive', new T.Vector3(6.2, 0, -2.12), 2.64)
    if (room) label('meeting', new T.Vector3(-4.13, 0, -3.8), 3.76)
    const idle = c.staff.filter(
      (e) =>
        !reserved(c, e.id) &&
        !c.tasks.some((t) => t.owner === e.id && t.state === 'doing') &&
        focus !== e.id,
    )
    if (!build && elapsed >= nextIdle && idle.length) {
      const a = actors.get(idle[turn % idle.length].id)
      const pick =
        lastLocation < 0
          ? 0
          : (lastLocation + 1 + Math.floor(Math.random() * (locations.length - 1))) % locations.length
      lastLocation = pick
      const where = locations[pick]
      if (a && !a.target) {
        a.path = route(c.items, a.root.position, where)
        if (a.path.length) {
          a.target = where.text
          a.until = 0
        }
      }
      turn++
      nextIdle = elapsed + 14 + Math.random() * 8
    }
    for (const [id, a] of actors) {
      const desk = c.items.find((i) => i.id === a.seat)!
      const ongoing = c.tasks.find(
        (t) => t.owner === id && (t.state === 'doing' || t.state === 'paused'),
      )
      const seat = attending.indexOf(id)
      const inRoom = seat >= 0
      const busy = ongoing?.state === 'doing' || (!inRoom && !!reserved(c, id))
      // The table is blocked in the public aisle grid. Enter along its east
      // edge, then follow the assigned row of chairs, never across the table.
      const door = { x: -1.2, z: -3.2 }
      if (inRoom && a.target !== 'meeting') {
        const z = seat < 2 ? -4.81 : -2.77
        a.path = [
          ...route(c.items, a.root.position, door),
          { x: -1.8, z },
          { x: seat % 2 === 0 ? -5.13 : -3.13, z },
        ]
        a.target = 'meeting'
        a.until = 0
      } else if (
        !inRoom &&
        a.target &&
        a.target !== 'back' &&
        (busy || a.target === 'meeting' || (a.until && elapsed >= a.until))
      ) {
        const end = seatPoint(desk)
        const leaving = a.target === 'meeting' && a.root.position.x < -1.55 && a.root.position.z < -2.28
        a.path = leaving
          ? [{ x: -1.8, z: a.root.position.z }, ...route(c.items, door, end), end]
          : [...route(c.items, a.root.position, end), end]
        a.target = 'back'
      }
      if (a.path.length) {
        const goal = a.path[0],
          p = a.root.position,
          dx = goal.x - p.x,
          dz = goal.z - p.z,
          d = Math.hypot(dx, dz)
        const step = dt * (busy || inRoom ? 3.45 : 1.65)
        if (d < step) {
          p.x = goal.x
          p.z = goal.z
          a.path.shift()
        } else {
          p.x += (step * dx) / d
          p.z += (step * dz) / d
          a.root.rotation.y = Math.atan2(dx, dz)
        }
        if (!a.path.length) {
          a.root.rotation.y = seat >= 2 ? Math.PI : 0.26
          if (inRoom) a.until = 0
          else if (a.target === 'back') a.target = ''
          else a.until = elapsed + 7.5
        }
      }
      const text = inRoom
        ? '开会中'
        : busy
          ? '工作中'
          : ongoing
            ? '已暂停'
            : a.path.length
              ? '走动中'
              : a.target || '在工位'
      if (text !== a.activity) {
        a.activity = text
        hooks.activity(id, text)
      }
      a.pose(elapsed + a.look * 1.47, !!a.path.length, !a.target || (inRoom && !a.path.length), busy)
      if (!inRoom || a.path.length) label('e' + id, a.root.position, 2.39)
      const pin = overlay.querySelector<HTMLElement>('[data-pin="e' + id + '"]')
      if (pin) pin.hidden = inRoom && !a.path.length
    }
    pets.forEach((p, i) => {
      p.pose(elapsed, happy[i] > elapsed)
      const icon = overlay.querySelector<HTMLElement>('[data-pin="pet' + i + '"]')
      if (icon) icon.hidden = happy[i] <= elapsed
      label('pet' + i, p.root.position, 1.34)
    })
    for (const [id, p] of pieces) label('i' + id, p.position, 2.07)
    const marked = drag?.preview || c.items.find((i) => i.id === selected)
    marker.visible = !!marked && build
    if (marked) {
      const rect = footprint(marked)
      marker.scale.set(rect.w + 0.12, 1, rect.d + 0.12)
      marker.position.set(marked.x, 0.118, marked.z)
      marker.material.color.set(allowed(c.items, marked) ? '#28a37b' : '#ec5a4c')
    }
    renderer.render(scene, camera)
  }
  raf = requestAnimationFrame(tick)
  return {
    update,
    control,
    play,
    dispose() {
      cancelAnimationFrame(raf)
      resize.disconnect()
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      grid.geometry.dispose()
      grid.material.dispose()
      marker.geometry.dispose()
      marker.material.dispose()
      scene.traverse((o) => {
        if (o instanceof T.DirectionalLight) o.shadow.dispose()
      })
      free(scene)
      disposeArt()
      renderer.dispose()
    },
  }
}
