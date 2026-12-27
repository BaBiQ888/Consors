import * as T from 'three'
import { paintCover } from '../../projects/application/cover'
import type { DeskWork } from './deskWork'

function draw(g: CanvasRenderingContext2D, name: string, role: string, work: DeskWork) {
  const { active, result } = work
  const file = result ?? active
  const text = (line: string, x: number, y: number, size: number, color: string, width = 344) => {
    g.fillStyle = color
    g.font = '600 ' + size + 'px system-ui,sans-serif'
    let title = Array.from(line.slice(0, 100)).slice(0, 45).join('')
    if (g.measureText(title).width > width) {
      while (title.length && g.measureText(title + '…').width > width) title = Array.from(title).slice(0, -1).join('')
      title += '…'
    }
    g.fillText(title, x, y)
  }
  g.fillStyle = '#123b38'
  g.fillRect(0, 0, 384, 256)
  text(name, 18, 33, 24, '#fffcf0', 176)
  text(active?.step ?? result?.step ?? '暂无交稿', 206, 32, 18, '#98efd0', 162)
  if (!file) {
    const gradient = g.createLinearGradient(0, 36, 384, 250)
    gradient.addColorStop(0, '#15423c')
    gradient.addColorStop(1, '#31685d')
    g.fillStyle = gradient
    g.fillRect(0, 48, 384, 208)
    for (const [x, y, r, color] of [[285, 141, 43, '#ffd58c'], [290, 354, 191, '#609a85'],
      [80, 409, 240, '#244e46']] as const) {
      g.fillStyle = color
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.fill()
    }
    text('Consors', 18, 110, 33, '#e4f6df')
    text(role, 19, 142, 18, '#cce8d9', 204)
    return
  }
  g.fillStyle = '#fff7e7'
  g.fillRect(0, 48, 384, 208)
  if (file.cover) {
    g.save()
    g.translate(0, 48)
    g.scale(0.32, 0.32)
    paintCover(g, file.body, file.cover)
    g.restore()
  } else {
    text(file.title, 18, 85, 24, '#15443d')
    const source = (file.body || file.step).slice(0, 280).replace(/[#*]/g, '').trim()
    let y = 117, line = ''
    for (const char of source) {
      if (char === '\n' || g.measureText(line + char).width > 344) {
        if (line.trim()) { text(line, 18, y, 19, '#344f47'); y += 27 }
        line = ''
        if (y > 204) break
      }
      if (char !== '\n') line += char
    }
    if (line && y <= 204) text(line, 18, y, 19, '#344f47')
  }
  text(result ? '最近交稿  /  ' + result.step : '当前工作  /  暂无交稿', 18, 240, 17, '#387666')
}

// The same texture survives camera movement. Only repaint when the visible
// receipt changes. Each display owns its canvas and material, never the office.
export class DeskDisplays {
  private readonly plane = new T.PlaneGeometry(1.059, 0.707)
  private readonly displays = new Map<T.Group, {
    mesh: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>
    texture: T.CanvasTexture; context: CanvasRenderingContext2D; key: string
  }>()
  update(desk: T.Group, name: string, role: string, work: DeskWork) {
    const display = desk.getObjectByName('display')
    if (!display) return
    let screen = this.displays.get(desk)
    if (!screen) {
      const canvas = document.createElement('canvas')
      canvas.width = 384
      canvas.height = 256
      const context = canvas.getContext('2d')
      if (!context) return
      const texture = new T.CanvasTexture(canvas)
      texture.colorSpace = T.SRGBColorSpace
      const mesh = new T.Mesh(this.plane, new T.MeshBasicMaterial({ map: texture, toneMapped: false }))
      mesh.name = 'desk-screen'
      mesh.rotation.x = -Math.PI / 24
      mesh.position.set(0, 0.597, 0.047)
      display.add(mesh)
      screen = { mesh, texture, context, key: '' }
      this.displays.set(desk, screen)
    }
    const file = work.result ?? work.active
    const key = JSON.stringify([name, role, work.active?.step, file?.title, file?.step, file?.body.slice(0, 280), file?.cover])
    if (key === screen.key) return
    draw(screen.context, name, role, work)
    screen.texture.needsUpdate = true
    screen.key = key
  }
  remove(desk: T.Group) {
    const screen = this.displays.get(desk)
    if (!screen) return
    screen.texture.dispose()
    screen.mesh.material.dispose()
    screen.mesh.removeFromParent()
    this.displays.delete(desk)
  }
  dispose() {
    for (const desk of this.displays.keys()) this.remove(desk)
    this.plane.dispose()
  }
}
