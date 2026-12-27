import * as T from 'three'
import { paintCover } from '../../projects/application/cover'
import { deskReport } from './deskReport'
import type { DeskWork } from './deskWork'

function draw(g: CanvasRenderingContext2D, name: string, role: string, work: DeskWork,
  report?: ReturnType<typeof deskReport>) {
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
  if (report?.kind === '数据表' && report.series.length && report.series.every(r => r.value >= 0)) {
    text(report.cols[report.column], 18, 79, 21, '#15443d')
    report.series.slice(0, 4).forEach((r, i) => {
      const y = 108 + i * 29
      text(r.name, 18, y, 17, '#324946', 93)
      g.fillStyle = '#d7e6da'
      g.fillRect(119, y - 14, 154, 14)
      g.fillStyle = '#278875'
      g.fillRect(119, y - 14, 154 * r.value / report.max, 14)
      text(r.label, 285, y, 16, '#264838', 78)
    })
  } else if (report?.kind === '清单') {
    text('清单  ' + report.done + ' / ' + report.checklist.length, 18, 78, 20, '#17443c')
    report.checklist.slice(0, 4).forEach((row, i) =>
      text((row.done ? '☑  ' : '□  ') + row.label, 18, 108 + i * 29, 18, row.done ? '#367765' : '#283539'))
  } else if (report?.kind === '代码' || report?.kind === '测试记录') {
    g.fillStyle = '#152938'
    g.fillRect(0, 48, 384, 166)
    text(report.kind === '代码' ? report.language : report.kind, 16, 73, 16, '#f7c179')
    report.preview.split('\n', 5).forEach((line, i) =>
      text((i + 1) + '   ' + line, 16, 98 + i * 25, 16, /^(-|FAIL|ERROR)/.test(line) ? '#ffac9e' : '#aceddc'))
  } else if (file.cover) {
    g.save()
    g.translate(0, 48)
    g.scale(0.32, 0.32)
    paintCover(g, file.body, file.cover)
    g.restore()
  } else {
    text(file.title, 18, 85, 24, '#15443d')
    const source = (report?.preview || file.step).slice(0, 280).replace(/[#*]/g, '').trim()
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
  private readonly board = new T.PlaneGeometry(1.31, 0.328)
  private readonly support = new T.BoxGeometry(0.042, 0.28, 0.042)
  private readonly trim = new T.MeshStandardMaterial({ color: '#6c7869' })
  private readonly displays = new Map<T.Group, {
    mesh: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>
    texture: T.CanvasTexture; context: CanvasRenderingContext2D; key: string; body?: string
    sign?: { root: T.Group; material: T.MeshBasicMaterial; label: string }
    image?: HTMLImageElement
  }>()
  update(desk: T.Group, name: string, role: string, work: DeskWork, walking = false) {
    const display = desk.getObjectByName('display')
    if (!display) return
    let screen = this.displays.get(desk)
    if (!screen) {
      const canvas = document.createElement('canvas')
      canvas.width = 768
      canvas.height = 512
      const context = canvas.getContext('2d')
      if (!context) return
      context.scale?.(2, 2)
      const texture = new T.CanvasTexture(canvas)
      texture.anisotropy = 4
      texture.colorSpace = T.SRGBColorSpace
      const mesh = new T.Mesh(this.plane, new T.MeshBasicMaterial({ map: texture, toneMapped: false }))
      mesh.name = 'desk-screen'
      mesh.rotation.x = -Math.PI / 24
      mesh.position.set(0, 0.597, 0.047)
      display.add(mesh)
      screen = { mesh, texture, context, key: '' }
      this.displays.set(desk, screen)
    }
    if (display.userData.baseAngle === undefined) display.userData.baseAngle = display.rotation.y
    display.rotation.y = display.userData.baseAngle + (walking ? -0.43 : 0)
    display.scale.setScalar(walking ? 1.035 : 0.94)
    if (screen.sign) screen.sign.root.visible = walking
    const label = JSON.stringify([name, role, work.active?.step, work.result?.step])
    if (walking && screen.sign?.label !== label) {
      const card = document.createElement('canvas')
      card.width = 640
      card.height = 156
      const g = card.getContext('2d')
      if (g) {
        g.fillStyle = '#123f38'
        g.fillRect(0, 0, 640, 156)
        g.fillStyle = work.active ? '#fec578' : work.result ? '#8ce7b1' : '#bfd8cc'
        g.fillRect(0, 0, 17, 156)
        g.font = '600 61px system-ui'
        g.fillStyle = '#fff9e9'
        g.textAlign = 'center'
        g.fillText(name, 326, 70, 560)
        g.fillStyle = '#a9dfce'
        g.font = '500 41px system-ui'
        g.fillText(role, 326, 129, 560)
        const map = new T.CanvasTexture(card)
        map.colorSpace = T.SRGBColorSpace
        if (!screen.sign) {
          const root = new T.Group()
          root.position.set(display.position.x, 2.23, display.position.z)
          root.rotation.y = display.rotation.y
          const pole = new T.Mesh(this.support, this.trim)
          pole.position.y = -0.275
          root.add(pole)
          const material = new T.MeshBasicMaterial({ map, toneMapped: false })
          for (const side of [0, Math.PI]) {
            const face = new T.Mesh(this.board, material)
            face.name = 'desk-sign'
            face.rotation.y = side
            face.position.z = Math.cos(side) * 0.012
            root.add(face)
          }
          desk.add(root)
          screen.sign = { root, material, label }
        } else {
          screen.sign.material.map?.dispose()
          screen.sign.material.map = map
          screen.sign.label = label
        }
      }
    }
    const file = work.result ?? work.active
    const key = JSON.stringify([name, role, work.active?.step, file?.title, file?.step, file?.at, file?.cover])
    if (key === screen.key && file?.body === screen.body) return
    if (screen.image) screen.image.onload = null
    screen.image = undefined
    const report = work.result && deskReport(work.result)
    draw(screen.context, name, role, work, report)
    screen.texture.needsUpdate = true
    screen.key = key
    screen.body = file?.body
    if (report?.kind === '图片') {
      const image = new Image()
      screen.image = image
      image.onload = () => {
        if (this.displays.get(desk) !== screen || screen.image !== image) return
        const scale = Math.min(384 / image.width, 166 / image.height)
        const w = image.width * scale, h = image.height * scale
        screen.context.fillStyle = '#152938'
        screen.context.fillRect(0, 48, 384, 166)
        screen.context.drawImage(image, (384 - w) / 2, 48 + (166 - h) / 2, w, h)
        screen.texture.needsUpdate = true
      }
      image.src = report.png
    }
  }
  remove(desk: T.Group) {
    const screen = this.displays.get(desk)
    if (!screen) return
    if (screen.image) screen.image.onload = null
    const display = screen.mesh.parent
    if (display) {
      display.rotation.y = display.userData.baseAngle
      display.scale.setScalar(0.94)
    }
    screen.sign?.root.removeFromParent()
    screen.sign?.material.map?.dispose()
    screen.sign?.material.dispose()
    screen.texture.dispose()
    screen.mesh.material.dispose()
    screen.mesh.removeFromParent()
    this.displays.delete(desk)
  }
  dispose() {
    for (const desk of this.displays.keys()) this.remove(desk)
    this.plane.dispose()
    this.board.dispose()
    this.support.dispose()
    this.trim.dispose()
  }
}
