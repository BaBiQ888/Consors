import type { PortraitFit } from './fit'
import type { Pixels } from './detect'

declare const __CONSORS_PHOTO__: string
const invalid = '无法读取照片，请选择 JPG、PNG 或 WebP 静态图片。'

// Check the encoded dimensions before requesting a potentially large bitmap.
export function dimensions(buffer: ArrayBuffer) {
  const b = new DataView(buffer)
  const code = (at: number) => b.getUint32(at)
  const u16 = (at: number) => b.getUint16(at)
  if (buffer.byteLength < 24) throw Error(invalid)
  if (code(0) === 0x89504e47 && code(4) === 0x0d0a1a0a && code(12) === 0x49484452) {
    return [code(16), code(20)]
  }
  if (u16(0) === 0xffd8) {
    let p = 2
    while (p + 9 <= buffer.byteLength && b.getUint8(p) === 255) {
      const marker = b.getUint8(p + 1)
      if (marker === 255) {
        p++
        continue
      }
      const size = u16(p + 2)
      if (size < 2 || marker === 0xda || marker === 0xd9) break
      if (marker >= 0xc0 && marker <= 0xc3 && size >= 7) return [u16(p + 7), u16(p + 5)]
      p += 2 + size
    }
  }
  if (buffer.byteLength >= 30 && code(0) === 0x52494646 && code(8) === 0x57454250) {
    const frame = code(12)
    if (frame === 0x56503858 && !(b.getUint8(20) & 2))
      return [1 + (b.getUint32(23, true) >>> 8), 1 + (b.getUint32(26, true) >>> 8)]
    if (frame === 0x56503820 && b.getUint8(23) === 157 && u16(24) === 0x012a)
      return [b.getUint16(26, true) & 16383, b.getUint16(28, true) & 16383]
    if (frame === 0x5650384c && b.getUint8(20) === 47) {
      const packed = b.getUint32(21, true)
      return [1 + (packed & 16383), 1 + ((packed >>> 14) & 16383)]
    }
  }
  throw Error(invalid)
}

export async function prepare(file: File, signal: AbortSignal) {
  if (file.size > 10 * 1024 * 1024) throw Error('照片超过 10 MB，请先压缩或裁剪。')
  const [w, h] = dimensions(await file.slice(0, 1024 * 1024).arrayBuffer())
  if (Math.min(w, h) < 128) throw Error('照片太小，请选择短边至少 128 像素的图片。')
  if (w * h > 32000000 || Math.max(w, h) > 12000)
    throw Error('照片分辨率过高，请裁剪到 3200 万像素以内。')
  signal.throwIfAborted()
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw Error(invalid)
  }
  const canvas = document.createElement('canvas')
  try {
    signal.throwIfAborted()
    const ratio = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
    const width = (canvas.width = Math.round(bitmap.width * ratio))
    const height = (canvas.height = Math.round(bitmap.height * ratio))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw Error('此浏览器无法预处理照片，请使用新版浏览器。')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    const pixels = ctx.getImageData(0, 0, width, height)
    // Only a downsampled preview without file metadata survives in the panel.
    const thumb = Math.min(ratio, 400 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.round(bitmap.width * thumb)
    canvas.height = Math.round(bitmap.height * thumb)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return { pixels, preview: canvas.toDataURL('image/jpeg', 0.91) }
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}

export async function generate(pixels: Pixels, signal: AbortSignal): Promise<PortraitFit> {
  signal.throwIfAborted()
  const url = URL.createObjectURL(new Blob([__CONSORS_PHOTO__], { type: 'text/javascript' }))
  let worker: Worker | undefined
  let abort: () => void = () => {}
  const failure = '无法在此设备上生成形象，请重试或使用手动捏脸。'
  try {
    worker = new Worker(url)
    const job = worker
    return await new Promise<PortraitFit>((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      job.onerror = () => reject(Error(failure))
      job.onmessageerror = () => reject(Error(failure))
      job.onmessage = ({ data }) =>
        data.result ? resolve(data.result) : reject(Error(data.message || failure))
      job.postMessage(pixels, [pixels.data.buffer])
    })
  } finally {
    signal.removeEventListener('abort', abort)
    worker?.terminate()
    URL.revokeObjectURL(url)
  }
}
