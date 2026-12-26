import { useEffect, useMemo, useRef, useState } from 'react'
import { validAppearance, type Appearance } from '../../../../shared/domain/office/appearance'
import { compose } from '../application/photo/fit'
import { generate, prepare } from '../application/photo/image'
import { angles, fuse, withContour, type Angle, type Views } from '../application/photo/views'

export const labels: Record<Angle, string> = {
  front: '正脸',
  left: '左斜侧',
  right: '右斜侧',
  profileLeft: '左侧面',
  profileRight: '右侧面',
}
const rotations = { front: 0, left: -0.72, right: 0.72, profileLeft: -1.42, profileRight: 1.42 }
type Selection = {
  views: Views
  previews: Partial<Record<Angle, string>>
  current?: Angle
  progress?: string
  errors?: string[]
  notice?: string
}
const empty = (): Selection => ({ views: {}, previews: {} })
export function usePhotoFit(base: Appearance) {
  const [selection, update] = useState<Selection>()
  const [strength, adjust] = useState(100)
  const [depth, scale] = useState(100)
  const [realistic, realism] = useState(true)
  const [hair, match] = useState(true)
  const [accessories, keep] = useState(false)
  const [details, refine] = useState<boolean>()
  const [compare, show] = useState(false)
  const [frontOnly, solo] = useState(false)
  const task = useRef<AbortController>(undefined)
  const [camera, turn] = useState({ angle: 0 })
  useEffect(() => () => task.current?.abort(), [])
  function focus(key: Angle) {
    turn({ angle: rotations[key] })
  }
  function reset(open: boolean) {
    task.current?.abort()
    task.current = undefined
    update(open ? empty() : undefined)
    adjust(100)
    scale(100)
    realism(true)
    match(true)
    keep(false)
    refine(undefined)
    show(false)
    solo(false)
    focus('front')
  }
  function remove(key: Angle) {
    if (!selection || selection.progress) return
    const views = { ...selection.views },
      previews = { ...selection.previews }
    delete views[key]
    delete previews[key]
    const current = angles.find((a) => views[a])
    if (!current) {
      reset(true)
      return
    }
    update({ views, previews, current })
    focus(current)
    show(false)
    solo(false)
  }
  function view(current: Angle) {
    if (!selection?.views[current]) return
    update({ ...selection, current })
    focus(current)
  }
  async function select(files: FileList) {
    const batch = Array.from(files)
    if (!batch.length || !selection) return
    task.current?.abort()
    const stable = {
      views: selection.views,
      previews: selection.previews,
      current: selection.current,
    }
    if (batch.length > angles.length) {
      update({ ...stable, errors: ['每次最多选择 5 张照片。'] })
      return
    }
    const job = new AbortController()
    task.current = job
    show(false)
    solo(false)
    const views = { ...stable.views },
      previews = { ...stable.previews }
    const accepted = new Set<Angle>(),
      replaced: Angle[] = [],
      errors: string[] = []
    // Staging is private to this batch. Aborts cannot publish a partial result.
    const timer = window.setTimeout(() => {
      if (task.current !== job) return
      job.abort()
      update({ ...stable, errors: ['处理超时，本批照片未采用。请缩小照片重试。'] })
    }, 20000 * batch.length)
    try {
      for (const [index, file] of batch.entries()) {
        update({ ...stable, progress: '正在分析 ' + (index + 1) + ' / ' + batch.length })
        try {
          const { pixels, preview } = await prepare(file, job.signal)
          job.signal.throwIfAborted()
          const result = await generate(pixels, job.signal)
          job.signal.throwIfAborted()
          const key = result.angle
          if (accepted.has(key)) {
            errors.push('第 ' + (index + 1) + ' 张也是' + labels[key] + '，已保留本批第一张。')
            continue
          }
          if (key === 'front' && !validAppearance(compose(base, result.result, 100, true, false)))
            throw Error('未能生成有效形象。')
          if (views[key]) replaced.push(key)
          views[key] = result
          previews[key] = preview
          accepted.add(key)
        } catch (error) {
          if (job.signal.aborted) return
          errors.push(
            '第 ' +
              (index + 1) +
              ' 张未采用。' +
              (error instanceof Error && !(error instanceof DOMException)
                ? error.message
                : '请换一张更清晰的照片。'),
          )
        }
      }
      const current = angles.find((key) => accepted.has(key)) ?? stable.current
      const notice = replaced.length
        ? '已替换' + replaced.map((key) => labels[key]).join('、')
        : undefined
      update({ views, previews, current, errors, notice })
      if (current) focus(current)
    } finally {
      window.clearTimeout(timer)
      if (task.current === job) task.current = undefined
    }
  }
  const views = selection?.views
  const contour = useMemo(() => (views ? fuse(views) : undefined), [views])
  const surface = views?.front?.angle === 'front' ? views.front.surface : undefined
  const refined = details ?? !!contour
  const draft = useMemo(() => {
    const front = views?.front
    if (front?.angle !== 'front') return
    const result = compose(base, front.result, strength, hair, accessories)
    const combined = withContour(result, frontOnly ? undefined : contour, depth, refined)
    if (realistic && surface) combined.portrait = surface.id
    if (validAppearance(combined)) return combined
  }, [
    realistic,
    surface,
    views,
    base,
    strength,
    hair,
    accessories,
    refined,
    contour,
    depth,
    frontOnly,
  ])
  const blocked = !draft || !!selection?.progress || compare || frontOnly
  return {
    active: !!selection,
    realistic,
    realism,
    surface,
    selection,
    reset,
    select,
    strength,
    adjust,
    hair,
    match,
    accessories,
    keep,
    compare,
    show,
    draft,
    blocked,
    depth,
    scale,
    refined,
    refine,
    frontOnly,
    solo,
    multiple: !!contour,
    remove,
    view,
    camera,
  }
}
export type PhotoState = ReturnType<typeof usePhotoFit>
