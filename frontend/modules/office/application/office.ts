import { PatrolPlayer } from './patrolPlayer'
import { patrolHit, reach, type PatrolTarget } from './patrolAim'
import { DeskDisplays } from './deskDisplay'
import type { DeskWork } from './deskWork'
import { Patrol, patrolSpace } from './patrol'
import { patrolInterior } from './patrolInterior'
import { position } from './amenities'
import {
  bounds,
  amenity,
  angle as fixtureYaw,
  amenities,
  footprintOf,
  destinations,
  spots,
  directions,
  count,
  stripView,
  roomView,
  project as fixturePoint,
  selectedAmenity,
  type Fixture,
} from '../../../../shared/domain/office/floor'
import { loadStudio } from './showroom/geometry'
import { interior, furniture, companionModel } from './showroom/world'
import {roomSound} from './showroom/roomSound'
import { StudioMotion } from './showroom/motion'
import { EmployeeFigure } from './showroom/actor'
import { managerAppearance, managerStation, onManagerDesk } from './manager'
import { shade } from './shade'
import { annexFrame, annexInterior, floorScene, roomsAt } from './floorScene'
import { floorIndex, floorWheel, neighbor, verticalSwipe, type Storey } from './floorStack'
import { drawMeetingNeighbor, drawNeighbor } from './floorPreviews'
import { SeatChoices, type Seat, type Seating } from './seats'
import { meetingScene } from './projectRoomScene'
import type { FloorView, MeetingPlan } from './meetingPlan'
import type { ProjectRoom } from '../../../../shared/domain/office/projectRooms'
import { SeatPicker } from './seatPicker'
import { groundTheme, themes, type Floor } from '../../../../shared/domain/office/expansion'
import { construction } from './layoutArt'
import {
  seatPoint,
  yaw,
  offset,
  translated,
  updatePart,
  designError,
  type Movable,
  type Layout,
} from '../../../../shared/domain/office/layout'
import {
  rooms,
  activities,
  visits,
  type Visit,
  type Room,
} from '../../../../shared/domain/office/rooms'
import { companion, speech, startVisit } from './life'
import { periodAt, illumination, deskSignal, type Period } from './studio'
import { meeting } from '../../../../shared/domain/collaboration/project'
import * as T from 'three'
import { architecture, disposeArt, free, furnishing, person, pet, postMarker } from './art'
import { footprint, type Point, type Company } from '../../../../shared/domain/office/model'
import { software } from '../../tools/application/software'
import { ContactShade } from './contactShade'

export type Selection = { kind: 'item' | 'staff' | 'pet' | 'floor' | 'manager' | 'managerDesk'; id: string }
export type WorldState = {
  walking?: boolean
  thirdPerson?: boolean
  reading?: boolean
  talking?: string
  screens?: ReadonlyMap<string, DeskWork>
  planning?: boolean
  meetings?: boolean
  level?: number
  locked?: boolean
  c: Company
  build: boolean
  selected: string
  focus: string
  period?: Period
}
export type HeadPoint = { x: number; y: number }
export type EventHooks = {
  inspectDesk?: (owner: string) => void
  nearby?: (target?: PatrolTarget) => void
  speak?: (owner: string) => void
  lockedMouse?: (locked: boolean) => void
  leavePatrol?: () => void
  shiftFloor?: (step: number) => void
  preview?: (phase: string) => void
  beginStaff?: (event: PointerEvent, id: string) => void
  pick: (s: Selection) => void
  move: (i: Movable) => void
  message: (s: string) => void
  activity: (id: string, s: string) => void
  zoom: (n: number) => void
  room?: (room: Room, area: string) => void
}

type Nameplate = { el: HTMLElement; x: number; y: number }

// Keep the lower row close to its owners. Try a small sideways shift before
// stacking labels, with space for the pointer below each pill.
function placeNameplates(pins: Nameplate[], w: number, h: number) {
  const sized = pins.map((p) => ({ ...p, width: p.el.offsetWidth, height: p.el.offsetHeight }))
  const placed: { left: number; right: number; top: number; bottom: number }[] = []
  for (const { el, x, y, width, height } of sized.sort((a, b) => b.y - a.y)) {
    let cx = x, bottom = y + 13 // .pin translates its bottom 13px below the anchor
    if (width && height && x >= 0 && x <= w && y >= 0 && y <= h) {
      const half = width / 2
      cx = T.MathUtils.clamp(x, half, w - half)
      bottom = Math.max(height, bottom)
      const overlaps = (center: number, edge: number) => placed.find((p) =>
        center + half + 4 > p.left && center - half - 4 < p.right &&
        edge + 6 > p.top && edge - height - 6 < p.bottom,
      )
      let hit = overlaps(cx, bottom)
      while (hit) {
        const sides = [Math.floor(hit.left - half - 4), Math.ceil(hit.right + half + 4)]
        const side = sides.find((v) =>
          Math.abs(v - x) <= half - 6 && v >= half && v <= w - half && !overlaps(v, bottom),
        )
        if (side !== undefined) {
          cx = side
          break
        }
        if (hit.top < height + 6) {
          // Near the top edge, try the next free row below the cluster.
          let below = y + 13
          while ((hit = overlaps(cx, below))) below = Math.ceil(hit.bottom + height + 6)
          if (below <= h + 13) bottom = below
          break
        }
        bottom = Math.floor(hit.top - 6)
        hit = overlaps(cx, bottom)
      }
      placed.push({ left: cx - half, right: cx + half, top: bottom - height, bottom })
    }
    el.style.left = cx + 'px'
    el.style.top = bottom - 13 + 'px'
    el.style.setProperty('--tip-offset', x - cx + 'px')
  }
}

function setPeriod(
  scene: T.Scene,
  period: Period,
  theme?: ReturnType<typeof groundTheme>,
  layout?: Layout,
) {
  scene.userData.floor = theme?.floor
  const previous = scene.getObjectByName('interior')
  if (previous) {
    previous.traverse((o) => {
      if (o instanceof T.DirectionalLight) o.shadow.dispose()
    })
    free(previous)
  }
  const room = architecture(period, theme, layout)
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
type Frame = { x: number; z: number; width: number; depth: number }
function pathFrame(path: Point[]): Frame {
  const xs = path.map((p) => p.x),
    zs = path.map((p) => p.z)
  const left = Math.min(...xs),
    right = Math.max(...xs)
  const top = Math.min(...zs),
    bottom = Math.max(...zs)
  return {
    x: (left + right) / 2,
    z: (top + bottom) / 2,
    width: Math.max(4, right - left + 3.4),
    depth: bottom - top + 2.8,
  }
}
function areaFrame(id: string, layout?: Layout): Frame | undefined {
  if (id === '@main') {
    // Include the manager's room without reserving an empty wing after a move.
    const b = bounds(layout)
    const office = footprintOf(amenity('ceo', layout))
    const right = Math.max(b.right, office.x + office.w / 2)
    return { x: (b.left + right) / 2, z: b.z, width: right - b.left, depth: b.depth }
  }
  const side = directions.find((k) => id === '@' + k)
  if (side && count(side, layout)) return stripView(side, layout)
  const a = layout?.areas.find((area) => area.id === id)
  if (a) return { x: a.x + a.w / 2, z: a.z + a.d / 2, width: a.w + 1, depth: a.d + 1 }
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
  focus?: Frame,
  elevation = 0.633,
) {
  const view = focus ?? areaFrame(areaId, layout) ?? roomView(room, layout)
  const center = new T.Vector3(view.x, 1.49, view.z)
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
    renderer.setPixelRatio(T.MathUtils.clamp(window.devicePixelRatio || 1, 1.25, 1.65))
    renderer.toneMapping = T.AgXToneMapping
    renderer.toneMappingExposure = 1.35
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    renderer.setClearColor(0, 0)
  }
  const studio = gl ? loadStudio() : undefined
  // Soft contact shadows over the finished frame, only with WebGL 2.
  const contact = studio && renderer instanceof T.WebGLRenderer ? new ContactShade(renderer) : undefined
  const space = studio && interior(studio)
  let focusView: Frame | undefined
  const scene = studio?.scene ?? new T.Scene(),
    camera = new T.OrthographicCamera(-9, 9, 8, -8, 0.1, 110)
  const ray = new T.Raycaster(),
    pointer = new T.Vector2(),
    floor = new T.Plane(new T.Vector3(0, 1, 0), 0),
    desktop = new T.Plane(floor.normal, -1.05)
  let level = 1, top = 1, previewKey = '', annexKey = '', previewContent = ''
  let annex: Floor | undefined, upper: T.Group | undefined, source: Company
  const wheelStep = floorWheel()
  let state: WorldState,
    w = 0,
    h = 0,
    panX = 0,
    panY = 0,
    cameraRoom: Room = 'all',
    areaId = '',
    angle = studio ? 0.59 : 0.38,
    zoom = 1
  let raf = 0,
    prev = 0,
    elapsed = 0,
    nextIdle = 9,
    lastLocation = -1
  let built: T.Group | undefined,
    layoutKey = ''
  const pieces = new Map<string, T.Group>()
  const displays = new DeskDisplays()
  let patrol: Patrol | undefined, patrolKey = '', nearby: PatrolTarget | undefined
  let player: PatrolPlayer | undefined, patrolView: T.PerspectiveCamera | undefined
  const aim = new T.Raycaster(undefined, undefined, 0.05, reach)
  let nextAim = 0, glance = '', glanceUntil = 0, glanceAfter = 0
  let enclosure: T.Group | undefined
  let lastTour: { key: string; at: ReturnType<Patrol['pose']> } | undefined
  const mail = new Map<string, { root: T.Group; review: boolean }>()
  let minute: T.Object3D | undefined, hour: T.Object3D | undefined
  const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const entities = new Map<T.Object3D, Selection>()
  const motion = new StudioMotion(
    studio,
    hooks.activity,
    (text) => hooks.preview?.(text),
    (root) => {
      entities.delete(root)
      free(root)
    },
  )
  const actors = motion.actors
  let choices: SeatChoices
  let seating: Seating
  let meetingReserved = false
  const seatScale = () => w / (camera.right - camera.left)
  const picker = new SeatPicker(canvas,
    seat => screenPoint(new T.Vector3(seat.x, seat.lift + 0.81, seat.z)),
    (owner, seat) => {
      // A visit, meeting or floor edit can change availability while dragging.
      const target = availableSeats(owner).find(q => q.key === seat.key)
      if (!target || target.x !== seat.x || target.z !== seat.z)
        return hooks.message('座位已变化，请重新选择')
      choices.choose(state.c, level, owner, target)
      syncSeats()
      previewKey = ''
      nextIdle = elapsed + 15
    })
  function syncSeats() {
    meetingReserved = motion.meetingInUse(state.c)
    seating = choices.plan(state.c, level, meetingReserved)
    motion.sync(state.c, false, seating.occupants)
    const byDesk = new Map<string, string>()
    for (const [owner, seat] of seating.occupants) if (seat.desk) byDesk.set(seat.desk, owner)
    for (const item of state.c.items) {
      if (item.kind !== 'desk') continue
      const id = byDesk.get(item.id)
      const person = state.c.staff.find(p => p.id === id)
      const model = pieces.get(item.id)
      if (!model) continue
      if (!person) { displays.remove(model); continue }
      if (studio) displays.update(model, person.name, person.role, state.screens?.get(person.id) ?? {}, !!state.walking)
    }
    for (const [id, { root }] of mail) {
      const seat = seating.occupants.get(id)
      if (!seat) continue
      const desk = seat.desk && state.c.items.find(i => i.id === seat.desk)
      const flag = desk ? offset(desk, 1.23, 0.23)
        : { x: seat.x + 0.83 * Math.cos(seat.face), z: seat.z - 0.83 * Math.sin(seat.face) }
      root.position.set(flag.x, 1.97, flag.z)
    }
  }
  function availableSeats(owner: string) {
    const actor = actors.get(owner)
    if (!actor || state.build || state.planning || actor.meetingSeat >= 0 || actor.target === 'preview') return []
    const used = new Set([...seating.occupants.values()].map(s => s.key))
    const reserved = motion.meetingInUse(state.c)
    const resting = [...actors.values()].map(a => a.trip?.sofa?.steps.at(-1))
    return seating.seats.filter(s => !used.has(s.key) && !(reserved && s.meeting) &&
      !resting.some(p => p && Math.hypot(s.x - p.x, s.z - p.z) < 0.75))
  }
  function beginSeating(owner: string, keyboard?: HTMLElement) {
    const seats = availableSeats(owner)
    if (!seats.length) {
      hooks.message((actors.get(owner)?.meetingSeat ?? -1) >= 0 ? '参会结束后可以换座' : '当前没有可用空座')
      return false
    }
    return picker.begin(owner, seats, seatScale(), keyboard)
  }
  const managerFigure = studio && new EmployeeFigure(studio, 1, managerAppearance)
  const managerSimple = !studio ? person(1, managerAppearance) : undefined
  const manager = managerFigure?.root ?? managerSimple!.root
  let station: ReturnType<typeof managerStation> | undefined
  scene.add(manager)
  function visibility(){
    if(document.hidden){motion.suspend();roomSound.disable();stopWalking()}
  }
  document.addEventListener('visibilitychange',visibility)
  const units = new Map<string, T.Group>()
  const pets = [false, true].map((dog) => (studio ? companionModel(studio, dog) : pet(dog)))
  const habits = pets.map((pet, i) => companion(i, pet.root))
  const pickable = (root: T.Group, s: Selection) => {
    scene.add(root)
    entities.set(root, s)
  }
  pets.forEach(({ root }, i) => {
    pickable(root, { kind: 'pet', id: String(i) })
  })
  const grid = new T.LineSegments(
    new T.BufferGeometry(),
    new T.LineBasicMaterial({ color: 0x386657 }),
  )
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
    target?: PatrolTarget
    monitor: boolean
    pointerId: number
    moved: boolean
    item?: Movable
    preview?: Movable
    invalid?: boolean
  } = null
  let panels: {
    owner?: string
    notify: (manager: HeadPoint, employee?: HeadPoint) => void
  } | undefined
  function releaseMouse() {
    if (document.pointerLockElement === canvas) document.exitPointerLock?.()
  }
  function mouseChange() {
    if (!patrol || state?.reading) releaseMouse()
    hooks.lockedMouse?.(document.pointerLockElement === canvas)
    drag = null
    patrol?.stop()
  }
  function freeLook(event: MouseEvent) {
    if (document.pointerLockElement === canvas && patrol && !state.reading) {
      patrol.look(event.movementX * 0.0026, event.movementY * 0.0026)
    }
  }
  function lockError() { hooks.message('无法锁定鼠标，按住拖动也可环顾') }
  document.addEventListener('pointerlockchange', mouseChange)
  document.addEventListener('pointerlockerror', lockError)
  document.addEventListener('mousemove', freeLook)
  function stopWalking() {
    releaseMouse()
    patrol?.stop()
    if (patrol) drag = null
  }
  window.addEventListener('blur', stopWalking)
  function startDesk() {
    const occupied = new Set([...seating.occupants.values()].map(s => s.desk))
    const desks = state.c.items.filter(i => i.kind === 'desk')
    return desks.find(i => occupied.has(i.id)) ?? desks[0]
  }
  function syncPatrol() {
    const key = state.walking && studio ? JSON.stringify([state.c.id, level, state.c.items, layoutKey, annexKey]) : ''
    if (key === patrolKey) {
      if (state.reading) stopWalking()
      if (!state.talking) patrol?.frameSpeaker(undefined, 0, still)
      return
    }
    drag = null
    if (patrol) {
      stopWalking()
      lastTour = { key: patrolKey, at: patrol.pose() }
    }
    patrolKey = key
    previewKey = ''
    player?.dispose()
    player = patrolView = undefined
    patrol = undefined
    if (enclosure) free(enclosure)
    enclosure = undefined
    if (nearby) hooks.nearby?.()
    nearby = undefined
    nextAim = glanceAfter = glanceUntil = 0
    glance = ''
    if (space) space.front.visible = !!key || cameraRoom !== 'meeting'
    if (!key || !studio) return
    const area = patrolSpace(state.c, annex)
    const next = new Patrol(area, state.c.layout, !!annex)
    const resumed = lastTour?.key === key && next.resume(lastTour.at)
    if (!resumed && !next.reset(startDesk())) {
      hooks.message('当前楼层没有可通行的过道')
      hooks.leavePatrol?.()
      return
    }
    next.resize(w, h)
    patrol = next
    player = new PatrolPlayer(studio)
    patrolView = next.camera
    enclosure = patrolInterior(area, !!annex)
    scene.add(enclosure)
  }
  function managerHeight() {
    return (studio ? 2.62 : 2.39) + (station?.seated ? 0 : 0.34)
  }
  function employeeHeight(figure?: EmployeeFigure) {
    return figure ? 2.62 + 0.34 * (1 - figure.posture) : 2.39
  }
  const lastHead = new T.Vector3()
  function screenPoint(position: T.Vector3) {
    const p = position.project(camera)
    return { x: (p.x + 1) * w / 2, y: (1 - p.y) * h / 2 }
  }
  function projectHeads(cameraChanged = false) {
    if (!panels) return
    const actor = panels.owner && actors.get(panels.owner)
    if (actor) {
      const { x, y, z } = actor.root.position
      const top = y + employeeHeight(actor.figure)
      // Ordinary idle animation does not move the head anchor. Skip layout until it moves.
      if (!cameraChanged && lastHead.x === x && lastHead.y === top && lastHead.z === z) return
      lastHead.set(x, top, z)
    } else if (!cameraChanged) return
    const managerHead = manager.position.clone()
    managerHead.y += managerHeight()
    panels.notify(station ? screenPoint(managerHead) : { x: -1, y: 0 }, actor ? screenPoint(lastHead.clone()) : undefined)
  }
  function stacked() {
    return !state?.build
  }
  function previewFloors(current: Storey = level) {
    if (!state || patrol || !stacked()) return
    const key = [w, h, current, angle, state.period].join('/')
    if (key === previewKey) return
    previewKey = key
    const period = state.period ?? 'day'
    const adjacent = new T.OrthographicCamera(-9, 9, 8, -8, 0.1, 110)
    for (const step of [1, -1]) {
      const next = neighbor(current, step, top)
      if (!next) continue
      const target = canvas.parentElement?.querySelector<HTMLCanvasElement>(step > 0 ? '.floor-preview.above' : '.floor-preview.below')
      if (!target) continue
      const distance = Math.min(h * 0.55, w * 0.415)
      target.style.transform = 'translateY(' + (-step * distance) + 'px)'
      if (next === 'meeting') {
        drawMeetingNeighbor(canvas, target, (scene, camera) => renderer.render(scene, camera), source, w, h, studio)
        continue
      }
      const f = source.m21?.floors[next - 2]
      positionCamera(adjacent, w, h, angle, w < h ? 0.88 : 0.74, 0, 0, 'all', source.layout, '',
        f ? annexFrame(f) : undefined, studio ? 0.505 : undefined)
      drawNeighbor(canvas, target, other => renderer.render(other, adjacent), source, next, period, choices, studio, space?.root)
    }
    studio?.decorate(annex ? themes[annex.theme] : groundTheme(source))
  }
  function frameCamera() {
    panX = T.MathUtils.clamp(panX, -w * 0.47 * zoom, w * 0.47 * zoom)
    panY = T.MathUtils.clamp(panY, -h * 0.47 * zoom, h * 0.47 * zoom)
    positionCamera(
      camera,
      w,
      h,
      angle,
      zoom * (stacked() && cameraRoom === 'all' && !areaId ? (w < h ? 0.96 : 0.77) : 1),
      panX,
      panY,
      cameraRoom,
      state?.c.layout,
      areaId,
      annex ? annexFrame(annex) : focusView,
      annex ? 0.691 : studio
        ? state?.build
          ? 0.72
          : focusView
            ? 0.435
            : cameraRoom === 'meeting'
              ? 0.865
              : 0.505
        : undefined,
    )
    projectHeads(true)
    picker.layout(seatScale())
  }
  let meetings: ReturnType<typeof meetingScene> | undefined
  let redrawMeetings: (() => void) | undefined
  function releaseMeetings() {
    redrawMeetings = undefined
    meetings?.dispose()
    meetings = undefined
  }
  function size() {
    const bounds = canvas.getBoundingClientRect()
    w = Math.max(1, bounds.width)
    h = Math.max(1, bounds.height)
    renderer.setSize(w, h, false)
    contact?.setSize(w, h)
    patrol?.resize(w, h)
    frameCamera()
    // Resizing clears the drawing buffer, even if the next frame is throttled.
    if (studio && state && !state.planning && !document.hidden) renderer.render(scene, patrol?.camera ?? camera)
    redrawMeetings?.()
  }
  const resize = new ResizeObserver(size)
  resize.observe(canvas)
  size()
  function home() {
    view('all')
  }
  function view(key: Room, area = '') {
    focusView = undefined
    areaId = area
    cameraRoom = key
    if (space) space.front.visible = key !== 'meeting'
    panX = panY = 0
    zoom = 1
    angle = key === 'all' && !area ? (studio ? 0.59 : 0.38) : area === '@main' ? 0.38 : 0.25
    if (key === 'meeting' || key === 'tea')
      angle = fixtureYaw(amenity(key, state?.c.layout)) + (key === 'meeting' ? 0.46 : 0.25)
    hooks.room?.(key, areaId)
    hooks.zoom(zoom)
    frameCamera()
  }
  function control(op: string) {
    if (patrol) {
      if (op === 'reset') { patrol.reset(startDesk()); player?.reset() }
      return
    }
    if (annex && (op === 'meeting-preview' || op === 'preview')) return hooks.message('请先回到一层办公室')
    if (op === 'meeting-preview' && studio && !state.build) {
      const result = motion.previewMeeting(state.c)
      if (result?.error) return hooks.message(result.error)
      view('meeting')
      nextIdle = elapsed + 26
      return
    }
    if (op === 'preview' && studio && !state.build) {
      const result = motion.rehearse(state.c)
      if (result?.error) return hooks.message(result.error)
      if (result?.path) {
        home()
        focusView = pathFrame(result.path)
        angle = 0.62
        frameCamera()
      }
      nextIdle = elapsed + 24
      return
    }
    if (op === 'plus' || op === 'minus')
      zoom = T.MathUtils.clamp(zoom * (op === 'plus' ? 1.16 : 1 / 1.16), 0.62, 2.6)
    if (op === 'reset') return home()
    if (op === 'rotate') angle = angle > 0.68 ? 0.125 : angle + 0.234
    hooks.zoom(zoom)
    frameCamera()
  }
  function scrollFloor(e: WheelEvent) {
    const step = wheelStep(e, h)
    if (step) hooks.shiftFloor?.(step)
  }
  function wheel(e: WheelEvent) {
    e.preventDefault()
    if (patrol || picker.owner || state.planning) return
    if (stacked() && !state.locked && !e.ctrlKey && !e.metaKey) return scrollFloor(e)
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
    const width = patrol ? rect.width || w : w, height = patrol ? rect.height || h : h
    if (patrol && (w !== width || h !== height)) patrol.resize(width, height)
    pointer.set(((e.clientX - rect.left) / width) * 2 - 1, 1 - ((e.clientY - rect.top) / height) * 2)
    ray.setFromCamera(pointer, patrol?.camera ?? camera)
    const point = ray.ray.intersectPlane(floor, new T.Vector3()) || new T.Vector3()
    let hit: Selection = { kind: 'floor', id: '' }
    let monitor = false
    if (track) {
      scene.updateMatrixWorld()
      const near = ray.intersectObjects([...entities.keys()], true)[0]
      const display = near?.object.name === 'display' || near?.object.name === 'desk-screen'
      if (near) {
        let node = near.object
        while (node.parent && !entities.has(node)) node = node.parent
        hit = entities.get(node) || hit
        monitor = display && hit.kind === 'item' && !state.build
        if (state.build && hit.kind === 'pet')
          hit = { kind: 'item', id: hit.id === '0' ? '@cat' : '@dog' }
        if (state.build && hit.kind === 'staff')
          hit = { kind: 'item', id: actors.get(hit.id)!.seat }
      }
      // The desk is not pickable furniture outside build mode. It can still
      // occlude the seated figure below the work surface.
      if (!state.build && manager.visible && (!near || (hit.kind === 'manager' && near.point.y < -desktop.constant))) {
        const top = ray.ray.intersectPlane(desktop, new T.Vector3())
        if (top && onManagerDesk(top, state.c.layout)) hit = { kind: 'managerDesk', id: state.c.id }
      }
    }
    return { hit, point, monitor }
  }
  function deskOccupant(key: string) {
    return state.c.staff.find(p => seating.occupants.get(p.id)?.desk === key)
  }
  function sight(x = 0, y = 0) {
    if (!patrol || state.reading) return
    const lens = patrolView ?? patrol.camera
    const eyes = lens === patrol.camera ? undefined : patrol.camera.position
    aim.far = reach + (eyes ? eyes.distanceTo(lens.position) : 0)
    aim.setFromCamera(pointer.set(x, y), lens)
    scene.updateMatrixWorld()
    return patrolHit(aim, scene, entities, id => deskOccupant(id)?.id, eyes)
  }
  function atWorkstation(owner: string) {
    const actor = actors.get(owner)
    if (actor && !actor.path.length && !actor.trip && actor.meetingSeat < 0 && actor.target !== 'preview') return actor
  }
  function interact(target?: PatrolTarget) {
    if (!target || !patrol || state.reading) return
    if (target.kind === 'screen') hooks.inspectDesk?.(target.owner)
    else {
      if (!atWorkstation(target.owner))
        return hooks.message('同事正在走动或参会，等回到座位再交流')
      hooks.speak?.(target.owner)
    }
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 || drag || (!patrol && e.isPrimary === false)) return
    picker.cancel()
    if (state.reading) return
    if (patrol && document.pointerLockElement === canvas) return interact(sight())
    const { hit, point, monitor } = hitAt(e, !patrol)
    const target = patrol ? sight(pointer.x, pointer.y) : undefined
    if (!patrol && hit.kind === 'staff' && !state.build && !state.planning && hooks.beginStaff) {
      hooks.beginStaff(e, hit.id)
      return
    }
    canvas.setPointerCapture(e.pointerId)
    drag = {
      hit,
      monitor,
      target,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      px: panX,
      py: panY,
      moved: false,
      origin: point,
      item:
        state.build && hit.kind === 'item'
          ? (selectedAmenity(hit.id, state.c.layout) ?? state.c.items.find((i) => i.id === hit.id))
          : undefined,
    }
  }
  function move(e: PointerEvent) {
    if (picker.owner) return
    if (!drag) {
      if (patrol) return
      canvas.style.cursor = hitAt(e).hit.kind === 'floor' ? 'grab' : 'pointer'
      return
    }
    if (drag.pointerId !== e.pointerId) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    if (patrol) {
      const scale = 2.8 / Math.max(300, Math.min(w, h))
      patrol.look(dx * scale, dy * scale)
      drag.x = e.clientX
      drag.y = e.clientY
      return
    }
    canvas.style.cursor = 'grabbing'
    if (e.pointerType === 'touch' && stacked() && !state.locked && verticalSwipe(dx, dy)) return
    if (drag.item) {
      const { point } = hitAt(e, false),
        i = drag.item
      const preview = translated(i, point.x - drag.origin.x, point.z - drag.origin.z)
      if (drag.preview?.x === preview.x && drag.preview.z === preview.z) return
      drag.preview = preview
      drag.invalid = !!designError(updatePart(state.c, preview), state.c)
      if ('facility' in preview) position(units.get(i.id)!, preview, 0.16)
      else pieces.get(i.id)?.position.set(preview.x, 0.16, preview.z)
    } else {
      panX = drag.px + dx
      panY = drag.py + dy
      frameCamera()
    }
  }
  function up(e: PointerEvent) {
    if (!drag || drag.pointerId !== e.pointerId) return
    const d = drag
    drag = null
    canvas.style.cursor = 'grab'
    if (d.item && 'facility' in d.item) position(units.get(d.item.id)!, d.item)
    else if (d.item) {
      pieces.get(d.item.id)?.position.set(d.item.x, 0, d.item.z)
      const occupant = [...actors.values()].find((a) => a.seat === d.item?.id)
      if (occupant && studio) {
        const seat = seatPoint(d.item)
        occupant.root.position.set(seat.x, 0, seat.z)
      }
    }
    if (e.type === 'pointercancel') return
    if (patrol) {
      if (d.moved) return
      interact(d.target)
      return
    }
    const dy = e.clientY - d.y
    if (e.pointerType === 'touch' && stacked() && !state.locked && verticalSwipe(e.clientX - d.x, dy)) {
      panX = d.px
      panY = d.py
      frameCamera()
      if (Math.abs(dy) >= 50) hooks.shiftFloor?.(Math.sign(dy))
      if (Math.abs(dy) >= 4) return
    }
    if (d.preview) hooks.move(d.preview)
    else if (!d.moved) {
      const s = d.hit
      if (s.kind === 'item' && !state.build) {
        const occupant = deskOccupant(s.id)
        if (occupant && d.monitor && hooks.inspectDesk) return hooks.inspectDesk(occupant.id)
        if (occupant) return hooks.pick({ kind: 'staff', id: occupant.id })
        if (annex) return
      }
      if (s.kind === 'pet') play(s.id)
      else hooks.pick(s)
    }
  }
  function visit(kind: Visit, report?: string) {
    if (state.build) return
    if (annex) return hooks.message('请先回到一层办公室')
    const result = motion.visit(state.c, kind, '', report)
    if (result.error) {
      hooks.message(result.error)
      return
    }
    nextIdle = elapsed + 16
    const key = visits[kind].room
    view(key)
    if ((kind === 'cat' || kind === 'files') && state.c.layout?.placements?.[destinations[kind]]) {
      const spot = spots(kind, state.c.layout)[0]
      focusView = { x: spot.x, z: spot.z, width: 5.8, depth: 5.1 }
      frameCamera()
    }
    if (!report) hooks.message(result.names + ' 正在前往 ' + rooms[key].name)
  }
  function play(id: string) {
    const i = Number(id)
    habits[i].play(elapsed)
    hooks.message(i ? '豆包叼来了小球，开心地摇起尾巴' : '橘子蹭了蹭你的手，发出呼噜声')
  }
  canvas.addEventListener('wheel', wheel, { passive: false })
  overlay.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  function update(input: WorldState) {
    const old = level
    const refreshed = source !== input.c
    source = input.c
    const wasStacked = stacked()
    top = 1 + (source.m21?.floors.length ?? 0)
    level = input.build ? 1 : Math.max(1, Math.min(top, input.level ?? 1))
    annex = source.m21?.floors[level - 2]
    const s = { ...input, c: floorScene(source, level) }
    const changed = !!state && (state.c.id !== s.c.id || old !== level)
    const nextAnnex = annex ? JSON.stringify(annex) : ''
    if (nextAnnex !== annexKey) {
      if (upper) free(upper)
      upper = annex && annexInterior(annex, studio)
      if (upper) scene.add(upper)
      annexKey = nextAnnex
    }
    const from = floorIndex(state?.meetings ? 'meeting' : old)
    const to = floorIndex(input.meetings ? 'meeting' : level)
    if (!input.build && from !== to && !still) {
      // A carried employee needs stationary drop targets immediately on arrival.
      const surface = input.meetings
        ? canvas.closest('.app')?.querySelector('.meeting-level:not([data-inviting]) .meeting-space')
        : overlay
      if (surface) for (const node of [canvas, surface]) {
        node.animate?.([{ translate: '0 ' + (Math.sign(from - to) * 76) + 'px', opacity: 0.45 },
          { translate: '0 0', opacity: 1 }], { duration: 290, easing: 'cubic-bezier(.16,.7,.22,1)' })
      }
    }
    if (input.build) previewKey = ''
    else if (refreshed) {
      const content = JSON.stringify([source.m21?.ground, source.m21?.floors, source.layout, source.items,
        !input.meetings && source.m21?.projectRooms?.map(r => [r.layout, r.color, r.board, r.plants, r.members]),
        source.staff.map(p => [p.id, p.look, p.seat, p.appearance])])
      if (previewContent !== content) previewKey = ''
      previewContent = content
    }
    const had = state
    if (!had || source.id !== had.c.id) choices = new SeatChoices(source.id)
    if (changed || input.build || input.planning || input.walking || input.reading) picker.cancel()
    state = s
    const period = s.period ?? periodAt('auto', new Date().getHours())
    const theme = annex ? themes[annex.theme] : groundTheme(s.c)
    const layout = s.c.layout
    if (changed || !had || had.c.layout !== layout) {
      entities.delete(manager)
      station = annex ? undefined : managerStation(layout)
      if (station) {
        manager.position.set(station.x, studio ? 0.047 : 0, station.z)
        manager.rotation.y = station.yaw
        managerFigure?.pose(0, 0, 0, station.seated, false, true)
      }
    }
    const b = bounds(layout)
    const resized = !had || JSON.stringify(b) !== JSON.stringify(bounds(had.c.layout))
    if (studio && space) {
      studio.illuminate(period)
      studio.decorate(theme)
      space.arrange(source.layout)
      space.root.visible = !annex
    } else if (
      resized ||
      JSON.stringify(had?.c.layout?.interiors) !== JSON.stringify(s.c.layout?.interiors) ||
      scene.userData.period !== period ||
      scene.userData.floor !== theme?.floor
    ) {
      setPeriod(scene, period, theme, layout)
      hour = scene.getObjectByName('hour')
      minute = scene.getObjectByName('minute')
    }
    const base = scene.getObjectByName('interior')
    if (base) base.visible = !annex
    pets.forEach(({ root }, i) => {
      root.visible = !annex
      if (annex) entities.delete(root)
      else entities.set(root, { kind: 'pet', id: String(i) })
    })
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
    if (!s.build) for (const e of s.c.staff) {
      const signal = deskSignal(s.c, e.id)
      if (!signal || mail.has(e.id)) continue
      const root = postMarker(signal.review)
      root.scale.setScalar(0.85)
      scene.add(root)
      mail.set(e.id, { root, review: signal.review })
    }
    for (const unit of units.values()) entities.delete(unit)
    units.clear()
    for (const a of amenities(layout)) {
      const unit = space?.units.get(a.facility) ?? scene.getObjectByName(a.id)
      if (!(unit instanceof T.Group)) continue
      units.set(a.id, unit)
      const preview = drag?.preview
      if (preview && 'facility' in preview && preview.id === a.id) position(unit, preview, 0.16)
      else if (!space) position(unit, a)
      if (s.build) entities.set(unit, { kind: 'item', id: a.id })
    }
    if (s.build || annex) {
      manager.visible = false
      entities.delete(manager)
    }
    const key = (JSON.stringify(layout) ?? '') + (theme?.floor ?? '')
    if (key !== layoutKey) {
      layoutKey = key
      if (built) free(built)
      built = layout ? construction(layout) : undefined
      if (built) scene.add(built)
      if (resized) {
        const points: T.Vector3[] = []
        for (let x = b.left; x <= b.right; x += 0.5)
          points.push(new T.Vector3(x, 0, b.top), new T.Vector3(x, 0, b.bottom))
        for (let z = b.top; z <= b.bottom; z += 0.5)
          points.push(new T.Vector3(b.left, 0, z), new T.Vector3(b.right, 0, z))
        grid.geometry.dispose()
        grid.geometry = new T.BufferGeometry().setFromPoints(points)
      }
      habits.forEach((h) => h.reset(elapsed, layout))
      if (
        resized ||
        (areaId && !areaId.startsWith('@') && !layout?.areas.some((a) => a.id === areaId))
      )
        home()
      else frameCamera()
    }
    grid.visible = s.build
    if ((!had && studio) || (had && s.build !== had.build)) home()
    if (changed || s.build !== had?.build) {
      habits.forEach((h) => h.reset(elapsed, layout))
      nextIdle = elapsed + (studio ? 15 : 9)
      drag = null
      frameCamera()
    }
    if (changed || wasStacked !== stacked()) {
      motion.suspend()
      control('reset')
      lastLocation = -1
      drag = null
    }
    for (const [id, m] of pieces)
      if (changed || !s.c.items.some((i) => i.id === id && i.kind === m.userData.kind)) {
        entities.delete(m)
        displays.remove(m)
        free(m)
        pieces.delete(id)
      }
    for (const i of s.c.items) {
      if (!pieces.has(i.id)) {
        const m = studio ? furniture(studio, i) : furnishing(i)
        m.userData.kind = i.kind
        pieces.set(i.id, m)
        pickable(m, { kind: 'item', id: i.id })
      }
      pieces.get(i.id)!.rotation.y = yaw(i)
      if (drag?.item?.id !== i.id) pieces.get(i.id)!.position.set(i.x, 0, i.z)
    }
    studio?.taskLights(pieces, period, layout)
    if (redrawMeetings && !previewKey) redrawMeetings()
    if(had&&had.c.id!==s.c.id)roomSound.disable()
    if(s.planning)motion.suspend()
    if (s.build) {
      for (const model of pieces.values()) displays.remove(model)
      motion.sync(s.c, true)
    } else syncSeats()
    syncPatrol()
    for (const piece of pieces.values()) {
      const chair = piece.getObjectByName('swivel')
      if (chair) {
        chair.position.set(0, 0, -0.61)
        chair.rotation.y = 0
      }
    }
    for (const [id, a] of actors) {
      if (!entities.has(a.root)) {
        if (studio) shade(a.root, 0, 0, 1.34, 1.25)
        pickable(a.root, { kind: 'staff', id })
      }
    }
    // A fresh receipt can send the actual supervisor to the CEO. Never replay
    // old trips on load or move the camera unless the player asks to listen.
    if (had && !changed && !annex && !s.build && !still && had.c !== s.c) {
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
  function project(position: T.Vector3, yd: number) {
    const xy = position.clone()
    xy.y += yd
    xy.project(camera)
    return { x: ((xy.x + 1) * w) / 2, y: ((1 - xy.y) * h) / 2 }
  }
  function label(key: string, position: T.Vector3, yd: number) {
    const el = overlay.querySelector<HTMLElement>('[data-pin="' + key + '"]')
    if (!el) return
    const { x, y } = project(position, yd)
    el.style.left = x + 'px'
    el.style.top = y + 'px'
  }
  function tick(time: number) {
    raf = requestAnimationFrame(tick)
    if (!state || state.planning || document.hidden || time - prev < (gl ? 30 : drag ? 100 : 170))
      return
    // The foreground fitting stage has its own WebGL context and clock.
    if (document.querySelector('dialog.fitting[open]')) {motion.suspend();return}
    const dt = Math.min(studio ? 0.1 : 0.25, (time - prev) / 1000)
    prev = time
    elapsed += dt
    const { c, build, selected, focus } = state
    if (minute && hour) {
      const clock = new Date(Date.now())
      minute.rotation.z = (-clock.getMinutes() * Math.PI) / 30
      hour.rotation.z = (-((clock.getHours() % 12) + clock.getMinutes() / 60) * Math.PI) / 6
    }
    for (const [id, { root }] of mail) {
      root.visible = !patrol
      root.position.y = 1.978 + (still ? 0 : Math.sin(elapsed * 2.76 + root.position.x) * 0.065)
      root.rotation.order = 'YXZ'
      root.rotation.y = angle
      root.rotation.x = -0.52
      label('mail' + id, root.position, 0)
    }
    const room = !build && c.projects?.find(meeting)
    function facilityLabel(key: Fixture, x: number, z: number, height: number) {
      const at = fixturePoint(key, { x, z }, c.layout)
      label(key, new T.Vector3(at.x, 0, at.z), height)
    }
    if (!build && (c.projects?.length || c.tasks.some((t) => t.work?.body)))
      facilityLabel('archive', 6.2, -2.12, 2.64)
    if (room) facilityLabel('meeting', -4.13, -3.8, 3.76)
    if (annex) roomsAt.forEach(({ x, z }, i) => label('room' + i, new T.Vector3(x, 0, z + 2.7), 1.31))
    if (!picker.owner && !annex && !build && !still && !motion.playing && !state.talking && elapsed >= nextIdle) {
      const pick =
        lastLocation < 0
          ? 0
          : (lastLocation + 1 + Math.floor(Math.random() * (activities.length - 1))) %
            activities.length
      lastLocation = pick
      const kind = activities[pick]
      const result = motion.visit(
        c,
        studio && areaId === '@main' && kind === 'wash' ? 'read' : kind,
        focus,
      )
      nextIdle = elapsed + (result.error ? 4 : 14 + Math.random() * 8)
    }
    if (!build && meetingReserved !== motion.meetingInUse(c)) syncSeats()
    if (patrol && player) {
      if (!state.reading) patrol.step(dt, Array.from(actors.values(), a => a.root.position))
      patrolView = player.update(patrol.camera, scene, !!state.thirdPerson, !!state.reading, !!state.talking,
        elapsed, dt, still, state.period ?? 'day')
    }
    if (patrol && !state.reading) {
      if (elapsed >= nextAim) {
        nextAim = elapsed + 0.095
        const target = sight()
        if (nearby?.owner !== target?.owner || nearby?.kind !== target?.kind) {
          nearby = target
          hooks.nearby?.(nearby)
        }
        if (target && elapsed >= glanceAfter) {
          const actor = actors.get(target.owner)
          if (actor && actor.root.position.distanceTo(patrol.camera.position) < 4.1) {
            glance = target.owner
            glanceUntil = elapsed + 1.25
            glanceAfter = elapsed + 5
          }
        }
      }
    }
    motion.step(c, elapsed, dt, still, build, patrol && {
      at: patrol.camera.position, talking: state.talking, gaze: elapsed < glanceUntil && !state.reading ? glance : '',
    })
    if (panels?.owner) projectHeads()
    const managerPin = overlay.querySelector<HTMLElement>('[data-pin="manager"]')
    manager.visible = !!station && !build && !!units.get('@ceo')?.visible
    if (managerPin) managerPin.hidden = !manager.visible
    if (manager.visible && station) {
      if (!entities.has(manager)) entities.set(manager, { kind: 'manager', id: c.id })
      managerFigure?.pose(dt, elapsed, 0, station.seated, false, still)
      managerSimple?.pose(still ? 0 : elapsed, false, station.seated, false)
      label('manager', manager.position, managerHeight())
    } else entities.delete(manager)
    const pins: Nameplate[] = []
    for (const [id, a] of actors) {
      const inRoom = a.meetingSeat >= 0
      if (a.figure) {
        const chair = pieces.get(a.placement?.desk ?? a.seat)?.getObjectByName('swivel')
        if (chair) {
          const push = 1 - a.figure.posture
          chair.position.set(0.716 * push, 0, -0.61 - push * 0.12)
          chair.rotation.y = -push * 0.46 + (a.swivel ?? 0)
        }
        if (build && drag?.preview?.id === a.seat && 'kind' in drag.preview) {
          const p = seatPoint(drag.preview)
          a.root.position.set(p.x, 0.16, p.z)
        }
      }
      const height = employeeHeight(a.figure)
      const pin = overlay.querySelector<HTMLElement>('[data-pin="e' + id + '"]')
      if (pin) {
        pin.hidden = inRoom && !a.path.length
        if (!pin.hidden) pins.push({ el: pin, ...project(a.root.position, height) })
      }
    }
    placeNameplates(pins, w, h)
    const bubble = overlay.querySelector<HTMLElement>('[data-pin="smalltalk"]')
    if (bubble) {
      const trip = [...actors.values()].find((a) => a.trip?.kind === 'brief')?.trip
      const message = trip && speech(trip, c, elapsed)
      const speaker = message && actors.get(message.speaker)
      bubble.hidden = !speaker
      if (message && speaker) {
        if (bubble.textContent !== message.line) bubble.textContent = message.line
        label('smalltalk', speaker.root.position, 2.39)
      }
    }
    if (!annex) pets.forEach((p, i) => {
      const habit = habits[i]
      const visitor = [...actors.values()].find((a) => a.trip?.kind === habit.type)
      const pose = habit.step(c.items, elapsed, dt, !build && !still, visitor, c.layout)
      if (build) {
        const pad = units.get(i ? '@dog' : '@cat')!
        p.root.position.copy(pad.position)
        p.root.position.y += 0.09
      }
      p.pose(elapsed, pose.happy, pose.moving, pose.resting)
      const icon = overlay.querySelector<HTMLElement>('[data-pin="pet' + i + '"]')
      if (icon) icon.hidden = !pose.happy
      label('pet' + i, p.root.position, 1.34)
    })
    if (!build)
      for (const a of c.layout?.areas ?? [])
        label('area' + a.id, new T.Vector3(a.x + a.w / 2, 0, a.z + a.d - 0.3), 0.16)
    for (const [id, p] of pieces)
      label('i' + id, p.position, studio && p.userData.kind === 'desk' ? 3.08 : 2.07)
    const marked =
      drag?.preview || selectedAmenity(selected, c.layout) || c.items.find((i) => i.id === selected)
    marker.visible = !!marked && build
    if (marked) {
      const rect = footprint(marked)
      marker.scale.set(rect.w + 0.12, 1, rect.d + 0.12)
      marker.position.set(marked.x, 0.118, marked.z)
      const ok = !drag?.invalid
      marker.material.color.set(ok ? '#28a37b' : '#ec5a4c')
    }
    if (patrol) {
      const actor = state.talking ? actors.get(state.talking) : undefined
      if (actor && (actor.path.length || actor.meetingSeat >= 0 || actor.trip)) {
        hooks.speak?.('')
        hooks.message('同事已离席，对话保留在聊天中')
      }
      patrol.frameSpeaker(actor?.figure?.faceAnchor.getWorldPosition(new T.Vector3()), dt, still)
      renderer.render(scene, patrolView ?? patrol.camera)
      contact?.render(scene, patrolView ?? patrol.camera)
      if (renderer instanceof T.WebGLRenderer) player?.overlay(renderer)
      return
    }
    previewFloors()
    const carried = picker.owner && actors.get(picker.owner)
    if (!carried || !picker.pointer) {
      renderer.render(scene, camera)
      contact?.render(scene, camera)
      return
    }
    // Preview the existing figure for this draw only. Its real pose, route
    // and position remain untouched when the gesture is cancelled.
    const root = carried.root
    const before = root.position.clone(), face = root.rotation.y
    const seat = picker.current
    if (seat) {
      root.position.set(seat.x, seat.lift, seat.z)
      root.rotation.y = seat.face
    } else {
      pointer.set(picker.pointer.x / w * 2 - 1, 1 - picker.pointer.y / h * 2)
      ray.setFromCamera(pointer, camera)
      ray.ray.intersectPlane(floor, root.position)
      root.position.y = 0.22
    }
    try {
      renderer.render(scene, camera)
    } finally {
      root.position.copy(before)
      root.rotation.y = face
    }
  }
  raf = requestAnimationFrame(tick)
  return {
    enhanced: !!studio,
    canDiscuss(owner: string) {
      if (!patrol) return false
      const face = atWorkstation(owner)?.figure?.faceAnchor
      if (!face) return false
      scene.updateMatrixWorld()
      const origin = patrol.camera.position
      aim.far = reach
      aim.set(origin, face.getWorldPosition(new T.Vector3()).sub(origin).normalize())
      const hit = patrolHit(aim, scene, entities, id => deskOccupant(id)?.id)
      return hit?.kind === 'person' && hit.owner === owner
    },
    answer(owner: string, text: string) {
      if (patrol && state.talking === owner) motion.answer(owner, text, elapsed)
    },
    travel(key: string, down: boolean) {
      if (!state.reading) patrol?.press(key, down)
    },
    inspectNearby() {
      const target = sight()
      if (target) interact(target)
      else hooks.message('靠近后对准员工或显示器')
    },
    toggleMouse() {
      if (!patrol || state.reading) return
      if (document.pointerLockElement === canvas) return releaseMouse()
      if (!canvas.requestPointerLock) return lockError()
      try { void canvas.requestPointerLock()?.catch(lockError) } catch { lockError() }
    },
    scrollFloor,
    paintMeetings(c: Company, rooms: readonly ProjectRoom[], plan: MeetingPlan, view: FloorView) {
      if (c.id !== source.id) return
      meetings ??= meetingScene(studio)
      const floor = meetings.update(c, rooms, plan, view)
      redrawMeetings = () => {
        previewFloors('meeting')
        renderer.render(floor, view.camera)
      }
      redrawMeetings()
    },
    releaseMeetings,
    beginSeating,
    picker,
    watchHeads(owner: string | undefined, notify: (manager: HeadPoint, employee?: HeadPoint) => void) {
      panels = { owner, notify }
      projectHeads(true)
      return () => { panels = undefined }
    },
    update,
    personAt(event: Pick<PointerEvent, 'clientX' | 'clientY'>) {
      if (state.build || state.planning) return
      const { hit } = hitAt(event)
      if (hit.kind === 'staff' || hit.kind === 'manager') return hit
      const person = hit.kind === 'item' && deskOccupant(hit.id)
      if (person) return { kind: 'staff' as const, id: person.id }
    },
    view,
    visit,
    control,
    play,
    dispose() {
      panels = undefined
      picker.cancel()
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('blur', stopWalking)
      document.removeEventListener('pointerlockchange', mouseChange)
      document.removeEventListener('pointerlockerror', lockError)
      document.removeEventListener('mousemove', freeLook)
      releaseMouse()
      player?.dispose()
      displays.dispose()
      motion.suspend()
      roomSound.disable()
      cancelAnimationFrame(raf)
      resize.disconnect()
      canvas.removeEventListener('wheel', wheel)
      overlay.removeEventListener('wheel', wheel)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      releaseMeetings()
      grid.geometry.dispose()
      grid.material.dispose()
      marker.geometry.dispose()
      marker.material.dispose()
      scene.traverse((o) => {
        if (!studio && o instanceof T.DirectionalLight) o.shadow.dispose()
      })
      free(scene)
      managerFigure?.dispose()
      for (const actor of actors.values()) actor.figure?.dispose()
      studio?.dispose()
      disposeArt()
      contact?.dispose()
      renderer.dispose()
    },
  }
}
