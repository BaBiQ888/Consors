import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ImagePlus,
  LoaderCircle,
  ShieldCheck,
  Sparkles,
  SplitSquareHorizontal,
  RefreshCw,
} from 'lucide-react'
import { validAppearance, type Appearance } from '../../../../shared/domain/office/appearance'
import { compose, type PortraitFit } from '../application/photo/fit'
import { generate, prepare } from '../application/photo/image'

type Selection = { preview?: string; result?: PortraitFit; error?: string; busy?: boolean }
export function usePhotoFit(base: Appearance) {
  const [selection, update] = useState<Selection>()
  const [strength, adjust] = useState(100)
  const [hair, match] = useState(true)
  const [accessories, keep] = useState(false)
  const [compare, show] = useState(false)
  const task = useRef<AbortController>(undefined)
  useEffect(() => () => task.current?.abort(), [])
  function reset(open: boolean) {
    task.current?.abort()
    task.current = undefined
    update(open ? {} : undefined)
    adjust(100)
    match(true)
    keep(false)
    show(false)
  }
  async function select(files: FileList) {
    if (!files.length) return
    task.current?.abort()
    show(false)
    if (files.length > 1) {
      update({ error: '请每次只选择一张照片。' })
      return
    }
    const job = (task.current = new AbortController())
    const timer = window.setTimeout(() => {
      if (task.current !== job) return
      job.abort()
      update({ error: '处理超时，请换一张更小的照片再试。' })
    }, 20000)
    update({ busy: true })
    try {
      const { pixels, preview } = await prepare(files[0], job.signal)
      job.signal.throwIfAborted()
      update({ preview, busy: true })
      const result = await generate(pixels, job.signal)
      job.signal.throwIfAborted()
      if (!validAppearance(compose(base, result, 100, true, false)))
        throw Error('未能生成有效形象，请换一张照片。')
      update({ preview, result })
    } catch (error) {
      if (!job.signal.aborted)
        update({
          error:
            error instanceof Error && !(error instanceof DOMException)
              ? error.message
              : '照片处理失败，请换一张照片或使用手动捏脸。',
        })
    } finally {
      window.clearTimeout(timer)
      if (task.current === job) task.current = undefined
    }
  }
  const draft = useMemo(
    () =>
      selection?.result ? compose(base, selection.result, strength, hair, accessories) : undefined,
    [selection?.result, base, strength, hair, accessories],
  )
  return {
    active: !!selection,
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
  }
}

export function PhotoPanel({ state: p }: { state: ReturnType<typeof usePhotoFit> }) {
  const input = useRef<HTMLInputElement>(null)
  const [drag, highlight] = useState(false)
  const { busy, preview, error } = p.selection!
  const ready = !!p.draft
  return (
    <div
      className="photo-panel fitting-scroll"
      onDragOver={(e) => {
        e.preventDefault()
        highlight(true)
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
          highlight(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        highlight(false)
        void p.select(e.dataTransfer.files)
      }}
    >
      <div className="photo-heading">
        <button onClick={() => p.reset(false)}>
          <ArrowLeft />
          返回
        </button>
        <h3>
          <Sparkles />
          AI 捏脸
        </h3>
      </div>
      <input
        type="file"
        hidden
        ref={input}
        accept="image/jpeg,image/png,image/webp"
        aria-label="上传人像照片"
        onChange={(e) => {
          if (e.target.files) void p.select(e.target.files)
          e.target.value = ''
        }}
      />
      {preview ? (
        <div className="photo-reference">
          <img alt="本次参考照" src={preview} />
          <div>
            <strong role="status">{busy ? '正在分析五官…' : '形象已生成'}</strong>
            <div className="photo-actions">
              <button onClick={() => input.current?.click()}>
                <RefreshCw />
                更换照片
              </button>
              {ready && (
                <button aria-pressed={p.compare} onClick={() => p.show(!p.compare)}>
                  <SplitSquareHorizontal />
                  {p.compare ? '查看生成结果' : '对比原形象'}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <button className="photo-upload" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? <LoaderCircle /> : <ImagePlus />}
          <strong>{busy ? '正在读取照片…' : '选择照片'}</strong>
          <span>也可以拖入单张 JPG、PNG 或 WebP · 最大 10 MB</span>
        </button>
      )}
      {drag && <div className="photo-drop">松开以生成形象</div>}
      {busy && (
        <div role="status" className="photo-progress">
          <LoaderCircle />
          正在本机生成，可随时返回
        </div>
      )}
      {error && (
        <p className="photo-error" role="alert">
          {error}
        </p>
      )}
      {ready ? (
        <div className="photo-match">
          <h3>
            五官调整幅度<output>{p.strength}%</output>
          </h3>
          <input
            aria-label="五官调整幅度"
            type="range"
            min="0"
            max="140"
            step="5"
            value={p.strength}
            onChange={(e) => {
              p.show(false)
              p.adjust(Number(e.target.value))
            }}
          />
          <div className="photo-checks">
            <label>
              <input
                type="checkbox"
                checked={p.hair}
                onChange={(e) => {
                  p.show(false)
                  p.match(e.target.checked)
                }}
              />
              匹配发型与发色
            </label>
            <label>
              <input
                type="checkbox"
                checked={p.accessories}
                onChange={(e) => {
                  p.show(false)
                  p.keep(e.target.checked)
                }}
              />
              保留原配饰
            </label>
          </div>
          <p>保留原穿搭和体型。肤色和发色受光线影响，可在精调后返回色板修改。</p>
        </div>
      ) : (
        !busy && (
          <div className="photo-tips">
            <strong>使用清晰的单人正面照</strong>
            <p>
              尽量露出额头和脸部轮廓，避免逆光或遮挡。选择照片后会自动生成，原穿搭和体型会保留。
            </p>
          </div>
        )
      )}
      <div className="photo-privacy">
        <ShieldCheck />
        仅在本机处理。照片不会上传，也不会写入存档。
      </div>
    </div>
  )
}
