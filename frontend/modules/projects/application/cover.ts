import type { Route } from '../../../../shared/domain/collaboration/project'

// Rasterize only local primitives and plain text. Neither Markdown nor model
// output is interpreted as executable markup, a URL, or a canvas instruction.
export function paintCover(g: CanvasRenderingContext2D, title: string, route: Route) {
  const story = route === 'story'
  const paper = '#fff4d9',
    ink = '#183f35',
    green = '#76b492',
    yellow = '#ffc552',
    orange = '#ef784d'
  const bg = story ? '#ffe2bd' : '#16493d',
    fg = story ? ink : paper
  const rect = (x: number, y: number, w: number, h: number, r: number, c: string) => {
    g.fillStyle = c
    g.beginPath()
    g.roundRect(x, y, w, h, r)
    g.fill()
  }
  const dot = (x: number, y: number, r: number, c: string) => {
    g.fillStyle = c
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  const poly = (c: string, ...points: number[]) => {
    g.fillStyle = c
    g.beginPath()
    for (let i = 0; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
    g.closePath()
    g.fill()
  }
  const font = (size: number, weight = 700) => {
    g.font =
      weight +
      ' ' +
      size +
      'px "PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif'
  }
  g.save()
  g.fillStyle = bg
  g.fillRect(0, 0, 1200, 512)
  dot(957, 254, 300, story ? '#ffce9d' : '#205846')
  dot(957, 254, 222, story ? orange : '#38755b')
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) dot(1110 + i * 22, 395 + j * 22, 3, fg)
  if (story) {
    // Two overlapping speech balloons with an original portrait.
    rect(730, 100, 220, 128, 36, paper)
    poly(paper, 774, 214, 765, 260, 825, 215)
    ;[788, 837, 886].forEach((x) => dot(x, 164, 12, ink))
    dot(999, 240, 99, ink)
    rect(895, 249, 210, 113, 50, ink)
    dot(972, 269, 74, '#fbbb87')
    rect(896, 185, 150, 62, 30, ink)
    dot(938, 228, 35, ink)
    dot(938, 275, 7, ink)
    dot(981, 275, 7, ink)
    dot(996, 295, 10, '#f38964')
    dot(951, 297, 13, ink)
    rect(937, 280, 28, 18, 0, '#fbbb87')
    rect(919, 336, 84, 39, 15, '#fbbb87')
    rect(836, 357, 269, 230, 100, green)
    poly(paper, 901, 355, 959, 391, 1027, 355)
    poly(ink, 735, 371, 916, 371, 966, 512, 780, 512)
    dot(848, 438, 16, yellow)
  } else {
    for (let i = 0; i < 3; i++) {
      g.save()
      g.translate(808 + i * 112, 125 + i * 70)
      g.rotate((i - 1) * 0.13)
      rect(-69, -52, 198, 205, 19, ink)
      rect(-74, -60, 198, 205, 19, [yellow, green, paper][i])
      dot(-32, -18, 18, ink)
      font(20)
      g.fillStyle = paper
      g.fillText(String(i + 1), -38, -11)
      if (i < 2) {
        for (let row = 0; row < 3; row++) rect(-48, 27 + row * 24, row === 2 ? 82 : 130, 10, 5, ink)
      } else {
        dot(25, 56, 60, orange)
        poly(paper, -14, 53, 14, 74, 64, 18, 71, 31, 17, 100, -21, 64)
      }
      g.restore()
    }
  }
  dot(80, 77, 13, story ? orange : yellow)
  font(22)
  g.fillStyle = fg
  g.fillText('C O N S O R S    /    ' + (story ? '用户故事' : '功能拆解'), 109, 85)
  // Balance the lines, keeping the edition subtitle together when possible.
  let rows: string[] = []
  for (let size = 76; size >= 22; size -= 2) {
    font(size, 800)
    rows = []
    let shortTail = false
    for (const part of title.split(' · ').length === 2 ? title.split(' · ') : [title]) {
      let row = ''
      for (const char of Array.from(part)) {
        if (row && g.measureText(row + char).width > 585) {
          rows.push(row)
          row = ''
        }
        row += char
      }
      if (row && row !== part && Array.from(row).length <= 2) shortTail = true
      if (row) rows.push(row)
    }
    if (rows.length <= 3 && (!shortTail || size <= 52)) {
      rows.forEach((r, i) =>
        g.fillText(r, 67, 260 + size * 0.31 + (i - (rows.length - 1) / 2) * size * 1.22, 590),
      )
      break
    }
  }
  rect(68, 426, 70, 6, 3, story ? orange : yellow)
  font(20, 600)
  g.fillText('工作室手记    /    STUDIO NOTES', 155, 436)
  g.restore()
}
