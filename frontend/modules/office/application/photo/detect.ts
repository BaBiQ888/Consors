import { predict } from './inference'

export type Pixels = { width: number; height: number; data: Uint8ClampedArray }
export type Models = readonly [string, string]
type Box = { x: number; y: number; side: number; angle: number }
export class PhotoError extends Error {}
const unclear = '没能看清五官，请换一张光线均匀、无遮挡的正面照。'

function crop(src: Pixels, box: Box, size: number, detection = false) {
  const { width, height, data } = src
  const rgb = new Float32Array(size * size * 3)
  const scale = box.side / size
  const u = Math.cos(box.angle) * scale,
    v = Math.sin(box.angle) * scale
  for (let y = 0, k = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - size / 2,
        dy = y + 0.5 - size / 2
      const sx = box.x + u * dx - v * dy - 0.5,
        sy = box.y + v * dx + u * dy - 0.5
      if (sx < 0 || sy < 0 || sx >= width - 1 || sy >= height - 1) {
        if (detection) rgb.fill(-1, k, k + 3)
        k += 3
        continue
      }
      const i = Math.floor(sx),
        j = Math.floor(sy),
        a = sx - i,
        b = sy - j
      for (let c = 0; c < 3; c++) {
        const at = (j * width + i) * 4 + c,
          below = at + width * 4
        const top = data[at] + a * (data[at + 4] - data[at])
        const bottom = data[below] + a * (data[below + 4] - data[below])
        const value = (top + b * (bottom - top)) / 255
        rgb[k++] = detection ? value * 2 - 1 : value
      }
    }
  }
  return rgb
}

// Short-range BlazeFace has two anchors per cell at stride 8, six at 16.
// Merge overlapping predictions for the strongest face, rejecting groups.
function subject(src: Pixels, model: string) {
  const { width, height } = src
  const side = Math.max(width, height)
  const [boxes, scores] = predict(
    model,
    crop(src, { x: width / 2, y: height / 2, side, angle: 0 }, 128, true),
  )
  const matches = []
  for (let i = 0; i < scores.length; i++) {
    const score = 1 / (1 + Math.exp(-scores[i]))
    if (score < 0.65) continue
    const stride = i < 512 ? 8 : 16
    const cell = i < 512 ? Math.floor(i / 2) : Math.floor((i - 512) / 6)
    const grid = 128 / stride
    const at = i * 16
    const x = ((cell % grid) + 0.5) * stride + boxes[at]
    const y = (Math.floor(cell / grid) + 0.5) * stride + boxes[at + 1]
    const size = Math.max(boxes[at + 2], boxes[at + 3])
    const angle = Math.atan2(boxes[at + 7] - boxes[at + 5], boxes[at + 6] - boxes[at + 4])
    if (size > 0) matches.push({ x, y, size, angle, score })
  }
  const best = matches.sort((a, b) => b.score - a.score)[0]
  if (!best) throw new PhotoError('没有检测到清晰的人脸，请换一张单人正面照。')
  let sum = 0,
    x = 0,
    y = 0,
    length = 0,
    angle = 0
  for (const b of matches) {
    if (Math.hypot(b.x - best.x, b.y - best.y) > 0.55 * Math.max(b.size, best.size)) {
      throw new PhotoError('检测到多张人脸，请裁剪到只保留一个人。')
    }
    sum += b.score
    x += b.x * b.score
    y += b.y * b.score
    length += b.size * b.score
    angle += b.angle * b.score
  }
  const face = ((length / sum) * side) / 128
  if (face < 76 || face < side * 0.14) throw new PhotoError('人脸太小，请裁剪到头部和肩膀附近。')
  return {
    x: ((x / sum - 64) * side) / 128 + width / 2,
    y: ((y / sum - 64) * side) / 128 + height / 2,
    side: face * 1.5,
    angle: angle / sum,
  }
}

export function detect(src: Pixels, models: Models) {
  const box = subject(src, models[0])
  const image = crop(src, box, 192)
  const [mesh, flag] = predict(models[1], image)
  const x = (i: number) => mesh[i * 3],
    y = (i: number) => mesh[i * 3 + 1]
  const w = x(454) - x(234),
    h = y(152) - y(10)
  if (
    flag[0] < 1.4 ||
    !mesh.every(Number.isFinite) ||
    w < 54 ||
    h < 68 ||
    h > 188 ||
    h / w < 0.85 ||
    h / w > 1.85
  )
    throw new PhotoError(unclear)
  if (
    Math.abs(box.angle) > 0.68 ||
    Math.abs((x(1) - x(234)) / w - 0.5) > 0.135 ||
    Math.abs(y(33) - y(263)) > h * 0.085
  )
    throw new PhotoError('请面向镜头，选择头部端正的照片。')
  const u = (box.side / 192) * Math.cos(box.angle),
    v = (box.side / 192) * Math.sin(box.angle)
  // Hair can extend beyond the crop. Sample in the original reduced image.
  function pixel(px: number, py: number) {
    const i = Math.floor(box.x + (px - 96) * u - (py - 96) * v)
    const j = Math.floor(box.y + (px - 96) * v + (py - 96) * u)
    if (i < 0 || j < 0 || i >= src.width || j >= src.height) return
    const p = (j * src.width + i) * 4
    return [src.data[p], src.data[p + 1], src.data[p + 2]]
  }
  if (![10, 152, 33, 263].every((i) => pixel(x(i), y(i))))
    throw new PhotoError('脸部超出画面，请选择包含完整脸部的照片。')
  return { mesh, pixel }
}
export type FaceScan = ReturnType<typeof detect>
