import { useLayoutEffect, useRef, useState } from 'react'

export function downloadBlob(blob: Blob, name: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  try {
    link.href = url
    link.download = name
    document.body.appendChild(link)
    link.click()
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  } finally {
    link.remove()
  }
  // Give the browser a chance to pick up the download. Retain only the URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Canvas encoding has no abort API. Only the live preview's own attempt can
// trigger a download, even if the user returns to the same version later.
export function usePngDownload(preview: string) {
  const pending = useRef<{ timer: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useLayoutEffect(() => {
    setBusy(false)
    setError('')
    return () => {
      if (pending.current) window.clearTimeout(pending.current.timer)
      pending.current = null
    }
  }, [preview])

  function save(canvas: HTMLCanvasElement | null, name: string) {
    if (pending.current) return
    if (!canvas) return setError('无法读取画布，请重新打开预览。')
    setBusy(true)
    setError('')
    const attempt = { timer: 0 }
    pending.current = attempt
    function finish(blob: Blob | null) {
      if (pending.current !== attempt) return
      window.clearTimeout(attempt.timer)
      pending.current = null
      setBusy(false)
      if (!blob || blob.size === 0 || blob.type !== 'image/png')
        return setError('生成 PNG 失败，请重试。')
      try {
        downloadBlob(blob, name)
      } catch {
        setError('未能启动下载，请检查浏览器下载权限后重试。')
      }
    }
    attempt.timer = window.setTimeout(() => finish(null), 30000)
    try {
      canvas.toBlob(finish, 'image/png')
    } catch {
      finish(null)
    }
  }
  return { busy, error, save }
}
