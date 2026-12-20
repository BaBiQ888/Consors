import { groundTheme } from '../../../../shared/domain/office/expansion'
import { construction } from './layoutArt'
import { seatPoint, yaw, offset, doorway, accessError, type Layout } from '../../../../shared/domain/office/layout'
import { rooms, activities, visits, type Visit, type Room } from '../../../../shared/domain/office/rooms'
import { companion, finished, speech, startVisit, walk, type Trip } from './life'
import { occupiedBy } from '../../../../shared/domain/office/people'
import { periodAt, illumination, deskSignal, type Period } from './studio'
import { meeting, roles, reserved } from '../../../../shared/domain/collaboration/project'
import * as T from 'three'
import { architecture, disposeArt, free, furnishing, person, pet, postMarker } from './art'
import { allowed, footprint, route, type Point, type Company, type Item } from '../../../../shared/domain/office/model'
import { software } from '../../tools/application/software'

export type Selection = { kind: 'item' | 'staff' | 'pet' | 'floor'; id: string }
export type WorldState = {
  planning?: boolean
  c: Company
  build: boolean
  selected: string
  focus: string
  period?: Period
}
export type EventHooks = {
  beginStaff?: (event: PointerEvent, id: string) => void
  pick: (s: Selection) => void
  move: (i: Item) => void
  message: (s: string) => void
  activity: (id: string, s: string) => void
  zoom: (n: number) => void
  room?: (room: Room, area: string) => void
}
function setPeriod(scene: T.Scene, period: Period, theme?: ReturnType<typeof groundTheme>) {
  scene.userData.floor = theme?.floor
  const previous = scene.getObjectByName('interior')
  if (previous) {
    previous.traverse((o) => {
      if (o instanceof T.DirectionalLight) o.shadow.dispose()
    })
    free(previous)
  }
  const room = architecture(period, theme)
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
  room: Room = 'all',
  layout?: Layout,
  areaId = '',
) {
  const a = layout?.areas.find((area) => area.id === areaId)
  const view = a
    ? { x: a.x + a.w / 2, z: a.z + a.d / 2, width: a.w + 1, depth: a.d + 1 }
    : room === 'all' && layout?.expanded
      ? { ...rooms.all, depth: 17.4, z: 3 }
      : rooms[room]
  const center = new T.Vector3(view.x, 1.49, view.z)
  const elevation = 0.633
  camera.position
    .set(30 * Math.sin(angle), 30 * Math.tan(elevation), 30 * Math.cos(angle))
    .add(center)
  camera.lookAt(center)
  const s = Math.abs(Math.sin(angle)),
    c = Math.abs(Math.cos(angle))
  const boundsX = c * view.width + s * view.depth,
    boundsY = (s * view.width + c * view.depth) * Math.sin(elevation) + 4.5 * Math.cos(elevation)
  const px = Math.min(width / (boundsX + 0.9), height / (boundsY + 1.1)) * zoom
  camera.left = (-width / 2 - x) / px
  camera.right = (width / 2 - x) / px
  camera.top = (height / 2 + y) / px
  camera.bottom = (-height / 2 + y) / px
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}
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
    cameraRoom: Room = 'all',
    areaId = '',
    angle = 0.38,
    zoom = 1
  let raf = 0,
    prev = 0,
    elapsed = 0,
    nextIdle = 9,
    turn = 0,
    lastLocation = -1
  let built: T.Group | undefined,
    layoutKey = ''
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
      trip?: Trip
      activity: string
    }
  >()
  const pets = [pet(false), pet(true)]
  const habits = pets.map((pet, i) => companion(i, pet.root))
  const entities = new Map<T.Object3D, Selection>()
  const pickable = (root: T.Group, s: Selection) => {
    scene.add(root)
    entities.set(root, s)
  }
  pets.forEach(({ root }, i) => {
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
    positionCamera(camera, w, h, angle, zoom, panX, panY, cameraRoom, state?.c.layout, areaId)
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
  function view(key: Room, area = '') {
    areaId = area
    cameraRoom = key
    panX = panY = 0
    zoom = 1
    angle = key === 'all' && !area ? 0.38 : 0.25
    hooks.room?.(key, areaId)
    hooks.zoom(zoom)
    frameCamera()
  }
  function control(op: string) {
    if (op === 'plus' || op === 'minus')
      zoom = T.MathUtils.clamp(zoom * (op === 'plus' ? 1.16 : 1 / 1.16), 0.62, 2.6)
    if (op === 'reset') return view('all')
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
  function hitAt(e: Pick<PointerEvent, 'clientX' | 'clientY'>, track = true) {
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
        if (state.build && hit.kind === 'staff')
          hit = { kind: 'item', id: actors.get(hit.id)!.seat }
      }
    }
    return { hit, point }
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || drag) return
    const { hit, point } = hitAt(e)
    if (hit.kind === 'staff' && !state.build && !state.planning && hooks.beginStaff) {
      hooks.beginStaff(e, hit.id)
      return
    }
    canvas.setPointerCapture(e.pointerId)
    drag = {
      hit,
      x: e.clientX,
      y: e.clientY,
      px: panX,
      py: panY,
      moved: false,
      origin: point,
      item:
        state.build && hit.kind === 'item' ? state.c.items.find((i) => i.id === hit.id) : undefined,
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
  function visit(kind: Visit, report?: string) {
    if (state.build) return
    const result = startVisit(state.c, actors, kind, turn, '', report)
    if (result.error) {
      hooks.message(result.error)
      return
    }
    turn++
    nextIdle = elapsed + 16
    const key = visits[kind].room
    view(key)
    if (!report) hooks.message(result.names + ' 正在前往 ' + rooms[key].name)
  }
  function play(id: string) {
    const i = Number(id)
    habits[i].play(elapsed)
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
    const theme = groundTheme(s.c)
    if (scene.userData.period !== period || scene.userData.floor !== theme?.floor) {
      setPeriod(scene, period, theme)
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
    const layout = s.c.layout
    const key = (JSON.stringify(layout) ?? '') + (theme?.floor ?? '')
    if (key !== layoutKey) {
      layoutKey = key
      if (built) free(built)
      built = layout ? construction(layout, theme?.floor) : undefined
      if (built) scene.add(built)
      grid.scale.z = layout?.expanded ? 17 / 14 : 11 / 14
      grid.position.z = layout?.expanded ? 3 : 0
      if (
        layout?.expanded !== had?.c.layout?.expanded ||
        (areaId && !layout?.areas.some((a) => a.id === areaId))
      )
        view('all')
      else frameCamera()
    }
    grid.visible = s.build
    if (s.build && !had?.build && (areaId || cameraRoom !== 'all')) view('all')
    if (changed || s.build !== had?.build) {
      habits.forEach((h) => h.reset(elapsed))
      nextIdle = elapsed + 9
    }
    if (changed) {
      control('reset')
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
      pieces.get(i.id)!.rotation.y = yaw(i)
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
        const flag = offset(seat, 1.23, 0.23)
        mail.get(e.id)?.root.position.set(flag.x, 1.97, flag.z)
      }
      if (!actors.has(e.id)) {
        const a = {
          ...person(e.look),
          seat: e.seat,
          look: e.look,
          path: [],
          target: '',
          activity: '',
        }
        actors.set(e.id, a)
        pickable(a.root, { kind: 'staff', id: e.id })
      }
      const a = actors.get(e.id)!
      if (s.build || !a.target || had?.build !== s.build) {
        a.path = []
        a.target = ''
        a.trip = undefined
        const p = seatPoint(seat)
        a.root.position.set(p.x, 0, p.z)
        a.root.rotation.y = yaw(seat) + 0.26
      }
    }
    // A fresh receipt can send the actual supervisor to the CEO. Never replay
    // old trips on load or move the camera unless the player asks to listen.
    if (had && !changed && !s.build && !still && had.c !== s.c) {
      // Fast local work can settle in the same React batch as dispatch.
      const prior = new Set(
        had.c.tasks
          .filter((t) => t.work?.delegation && t.state !== 'doing')
          .map((t) => t.work!.attempt),
      )
      for (const t of s.c.tasks) {
        if (
          !t.work?.delegation ||
          !['review', 'blocked', 'failed'].includes(t.state) ||
          prior.has(t.work.attempt)
        )
          continue
        if (!startVisit(s.c, actors, 'brief', 0, '', t.work.attempt).error) nextIdle = elapsed + 16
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
    if (!state || state.planning || document.hidden || time - prev < (gl ? 30 : drag ? 100 : 170))
      return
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
    if (!build && !still && elapsed >= nextIdle) {
      const pick =
        lastLocation < 0
          ? 0
          : (lastLocation + 1 + Math.floor(Math.random() * (activities.length - 1))) %
            activities.length
      lastLocation = pick
      const result = startVisit(c, actors, activities[pick], turn, focus)
      if (!result.error) turn++
      nextIdle = elapsed + (result.error ? 4 : 14 + Math.random() * 8)
    }
    for (const [id, a] of actors) {
      const desk = c.items.find((i) => i.id === a.seat)!
      const ongoing = c.tasks.find((t) => occupiedBy(t, id))
      const seat = attending.indexOf(id)
      const inRoom = seat >= 0
      const busy = ongoing?.state === 'doing' || (!inRoom && !!reserved(c, id))
      // The table is blocked in the public aisle grid. Enter along its east
      // edge, then follow the assigned row of chairs, never across the table.
      const door = doorway
      if (inRoom && a.target !== 'meeting') {
        const z = seat < 2 ? -4.81 : -2.77
        a.path = [
          ...route(c.items, a.root.position, door, false, c.layout),
          { x: -1.8, z: door.z },
          { x: -1.8, z },
          { x: seat % 2 === 0 ? -5.13 : -3.13, z },
        ]
        a.target = 'meeting'
        a.trip = undefined
      } else if (
        !inRoom &&
        a.target &&
        a.target !== 'back' &&
        (busy || a.target === 'meeting' || (a.trip && finished(a.trip, actors, c, elapsed)))
      ) {
        const end = seatPoint(desk)
        const leaving =
          a.target === 'meeting' && a.root.position.x < -1.55 && a.root.position.z < -2.28
        a.path = leaving
          ? [
              { x: -1.8, z: a.root.position.z },
              { x: -1.8, z: door.z },
              ...route(c.items, door, end, false, c.layout),
              end,
            ]
          : [...route(c.items, a.root.position, end, false, c.layout), end]
        a.trip = undefined
        a.target = 'back'
      }
      if (a.path.length) {
        walk(a.root, a.path, dt * (busy || inRoom ? 3.45 : 1.85))
        if (!a.path.length) {
          a.root.rotation.y = seat >= 2 ? Math.PI : inRoom ? 0.26 : yaw(desk) + 0.26
          if (a.trip) {
            const { kind, ids } = a.trip
            a.root.rotation.y = visits[kind].spots[ids.indexOf(id)].face
          }
          if (a.target === 'back') a.target = ''
        }
      }
      const waiting = a.trip?.kind === 'chat' && !a.trip.until
      const text = inRoom
        ? '开会中'
        : busy
          ? '工作中'
          : ongoing
            ? '已暂停'
            : a.path.length
              ? a.trip?.report
                ? '前往汇报'
                : '走动中'
              : waiting
                ? '等同事'
                : a.trip
                  ? visits[a.trip.kind].text
                  : '在工位'
      if (text !== a.activity) {
        a.activity = text
        hooks.activity(id, text)
      }
      a.pose(
        elapsed + a.look * 1.47,
        !!a.path.length,
        !a.target || (inRoom && !a.path.length),
        busy,
        !waiting && !a.path.length ? a.trip?.kind : undefined,
      )
      if (!inRoom || a.path.length) label('e' + id, a.root.position, 2.39)
      const pin = overlay.querySelector<HTMLElement>('[data-pin="e' + id + '"]')
      if (pin) pin.hidden = inRoom && !a.path.length
    }
    const bubble = overlay.querySelector<HTMLElement>('[data-pin="smalltalk"]')
    if (bubble) {
      const kind = cameraRoom === 'tea' ? 'chat' : 'brief'
      const trip = [...actors.values()].find((a) => a.trip?.kind === kind)?.trip
      const message = trip && speech(trip, c, elapsed)
      const speaker = message && actors.get(message.speaker)
      bubble.hidden = !speaker
      if (message && speaker) {
        if (bubble.textContent !== message.line) bubble.textContent = message.line
        label('smalltalk', speaker.root.position, 2.39)
      }
    }
    pets.forEach((p, i) => {
      const habit = habits[i]
      const visitor = [...actors.values()].find((a) => a.trip?.kind === habit.type)
      const pose = habit.step(c.items, elapsed, dt, !build && !still, visitor, c.layout)
      p.pose(elapsed, pose.happy, pose.moving, pose.resting)
      const icon = overlay.querySelector<HTMLElement>('[data-pin="pet' + i + '"]')
      if (icon) icon.hidden = !pose.happy
      label('pet' + i, p.root.position, 1.34)
    })
    if (!build)
      for (const a of c.layout?.areas ?? [])
        label('area' + a.id, new T.Vector3(a.x + a.w / 2, 0, a.z + a.d - 0.3), 0.16)
    for (const [id, p] of pieces) label('i' + id, p.position, 2.07)
    const marked = drag?.preview || c.items.find((i) => i.id === selected)
    marker.visible = !!marked && build
    if (marked) {
      const rect = footprint(marked)
      marker.scale.set(rect.w + 0.12, 1, rect.d + 0.12)
      marker.position.set(marked.x, 0.118, marked.z)
      const ok =
        allowed(c.items, marked, c.layout) &&
        (!drag?.preview ||
          !accessError(
            c.items.map((i) => (i.id === marked.id ? marked : i)),
            c.layout,
          ))
      marker.material.color.set(ok ? '#28a37b' : '#ec5a4c')
    }
    renderer.render(scene, camera)
  }
  raf = requestAnimationFrame(tick)
  return {
    update,
    staffAt(event: Pick<PointerEvent, 'clientX' | 'clientY'>) {
      if (state.build || state.planning) return ''
      const { hit } = hitAt(event)
      if (hit.kind === 'staff') return hit.id
      return hit.kind === 'item' ? state.c.staff.find((p) => p.seat === hit.id)?.id : ''
    },
    view,
    visit,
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
