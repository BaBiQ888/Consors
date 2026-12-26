import { action, type BusinessContext } from './contracts'
import { approval } from './orgSupport'
import { download } from './projectSupport'

// Keep the chat, hidden workspace and authorization dialog out of the print job.
export function printText(title: string, text: string) {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals')
  frame.style.cssText = 'position:fixed;inset:0 auto auto -200vw;width:800px;height:600px;border:0'
  document.body.append(frame)
  try {
    const doc = frame.contentDocument
    const view = frame.contentWindow
    if (!doc?.body || !view) throw Error('无法准备打印，请核对浏览器权限。')
    doc.title = title
    const pre = doc.createElement('pre')
    pre.style.cssText = 'font-size:12pt;white-space:pre-wrap;overflow-wrap:anywhere'
    pre.textContent = text
    doc.body.append(pre)
    view.print()
    return '已请求打印 · ' + title + '，打印或保存 PDF 请以系统结果为准。'
  } finally { frame.remove() }
}

async function media(ctx: BusinessContext) {
  const file = ctx.ports.attachment
  const ext = file?.name.split('.').pop()?.toLowerCase()
  if (!file || !ext || !/^(pdf|png|jpe?g|webp)$/.test(ext) || !file.size || file.size > 12_000_000)
    throw Error('请提供不超过 12 MB 的 PDF、PNG、JPEG 或 WebP。')
  const pdf = ext === 'pdf'
  if (pdf && await file.slice(0, 5).text() !== '%PDF-') throw Error('PDF 文件头无效。')
  ctx.signal.throwIfAborted()
  const type = pdf ? 'application/pdf' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext)
  return { name: file.name, blob: file.slice(0, file.size, type), pdf }
}

export const mediaActions = {
  preview: action('仅在本人要求查看时，在浏览器打开本次 PDF 或图片附件，PDF 可从系统预览打印。', '', async ctx => {
    const file = await media(ctx)
    return { ...approval(['打开所选本机附件 · ' + file.name], async () => {
      if (!ctx.ports.current()) throw Error('授权已变化。')
      const url = URL.createObjectURL(file.blob)
      try {
        window.open(url, '_blank', 'noopener,noreferrer')
        return '已请求浏览器预览 · ' + file.name + '，请核对弹窗权限。'
      } finally { setTimeout(() => URL.revokeObjectURL(url), 60000) }
    }, 'read'), gesture: true }
  }),
  rotate: action('将选定的本次图片附件顺时针旋转并下载 PNG 副本，angle 可填 0、90、180、270。', 'angle', async (ctx, a) => {
    const file = await media(ctx)
    if (file.pdf || !['0', '90', '180', '270'].includes(a.angle)) throw Error('请核对图片类型和旋转角度。')
    return approval(['下载旋转副本 · ' + file.name + ' · ' + a.angle + '°'], async signal => {
      if (!ctx.ports.current()) throw Error('授权已变化。')
      const angle = Number(a.angle)
      const bitmap = await createImageBitmap(file.blob)
      const canvas = document.createElement('canvas')
      try {
        signal.throwIfAborted()
        if (bitmap.width * bitmap.height > 25000000) throw Error('超过 2500 万像素的图片仅支持预览。')
        canvas.width = angle % 180 ? bitmap.height : bitmap.width
        canvas.height = angle % 180 ? bitmap.width : bitmap.height
        const painter = canvas.getContext('2d')
        if (!painter) throw Error('无法创建画布。')
        painter.translate(canvas.width / 2, canvas.height / 2)
        painter.rotate(angle * Math.PI / 180)
        painter.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
        const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
        if (!png) throw Error('转换 PNG 失败。')
        const data = new Uint8Array(await png.arrayBuffer())
        signal.throwIfAborted()
        if (!ctx.ports.current()) throw Error('授权已变化。')
        return download(file.name.replace(/\.[^.]+$/, '') + '-旋转.png', data, 'image/png')
      } finally {
        bitmap.close()
        canvas.width = canvas.height = 0
      }
    }, 'local')
  }),
}
