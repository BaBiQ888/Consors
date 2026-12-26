import type { Seat } from './seats'

type Point = { x: number; y: number }
type Target = Point & { seat: Seat; button: HTMLButtonElement }
type Pointer = Pick<PointerEvent, 'clientX' | 'clientY'>

// Markers are projected through the current camera, even when a partition
// hides the seat mesh. No picking against blurred floors or the dragged figure.
export class SeatPicker {
  private layer?: HTMLElement
  private targets: Target[] = []
  private selected?: Target
  private restore?: HTMLElement
  private radius = 0
  owner = ''
  pointer?: Point
  get current() { return this.selected?.seat }

  constructor(
    private canvas: HTMLCanvasElement,
    private project: (s: Seat) => Point,
    private drop: (owner: string, seat: Seat) => void,
  ) {}

  begin(owner: string, seats: Seat[], scale: number, keyboard?: HTMLElement) {
    this.cancel()
    const stage = this.canvas.parentElement
    if (!stage || !seats.length) return false
    this.owner = owner
    this.restore = keyboard
    const layer = document.createElement('div')
    layer.className = 'seat-targets'
    layer.setAttribute('role', 'group')
    layer.setAttribute('aria-label', '选择空座，按 Esc 取消')
    this.layer = layer
    this.targets = seats.map(seat => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'seat-target'
      button.dataset.seat = seat.key
      button.setAttribute('aria-label', '坐到' + seat.title)
      button.tabIndex = keyboard ? 0 : -1
      if (keyboard) {
        button.onfocus = () => this.mark(target)
        button.onclick = () => this.finish(seat)
      }
      layer.append(button)
      const target = { seat, button, x: 0, y: 0 }
      return target
    })
    stage.append(layer)
    this.layout(scale)
    if (keyboard) {
      layer.classList.add('keyboard')
      layer.addEventListener('focusout', e => {
        if (this.layer === layer && !layer.contains(e.relatedTarget as Node | null)) {
          this.restore = undefined
          this.cancel()
        }
      })
      const first = this.targets.find(t => !t.button.hidden)
      if (!first) {
        this.cancel()
        return false
      }
      first.button.focus({ preventScroll: true })
    }
    return true
  }

  layout(scale: number) {
    if (!this.layer) return
    this.radius = Math.max(18, Math.min(55, scale * 0.63))
    const size = Math.max(18, Math.min(34, scale * 0.58))
    this.layer.style.setProperty('--seat-size', size + 'px')
    const { width, height } = this.canvas.getBoundingClientRect()
    for (const t of this.targets) {
      const { x, y } = this.project(t.seat)
      t.x = x
      t.y = y
      t.button.hidden = x < 0 || y < 0 || x > width || y > height
      t.button.style.left = x + 'px'
      t.button.style.top = y + 'px'
    }
  }
  private mark(hit?: Target) {
    if (hit === this.selected) return
    this.selected?.button.removeAttribute('data-target')
    hit?.button.setAttribute('data-target', '')
    this.selected = hit
  }
  move(e: Pointer) {
    const rect = this.canvas.getBoundingClientRect()
    const x = e.clientX - rect.left, y = e.clientY - rect.top
    const inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height
    this.pointer = inside ? { x, y } : undefined
    let nearest: Target | undefined, distance = this.radius
    if (inside) for (const t of this.targets) {
      const d = Math.hypot(t.x - x, t.y - y)
      if (t.button.hidden || d > distance) continue
      distance = d
      nearest = t
    }
    this.mark(nearest)
    return nearest?.seat.title
  }
  finish(seat = this.current) {
    const owner = this.owner
    this.cancel()
    if (seat && owner) this.drop(owner, seat)
  }
  cancel() {
    if (!this.layer) return
    const layer = this.layer
    this.layer = undefined
    layer.remove()
    this.owner = ''
    this.pointer = undefined
    this.targets = []
    this.selected = undefined
    this.restore?.focus({ preventScroll: true })
    this.restore = undefined
  }
}
