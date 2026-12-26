import type { ActingState } from './ActingPanel'
import type { Surface } from '../application/photo/surface'
import type { PhotoState } from './usePhotoFit'
import type { FaceControlsState } from './FaceControls'
import { useEffect, useRef, useState } from 'react'
import {
  RotateCcw,
  ZoomIn,
  ZoomOut,
  ScanFace,
  PersonStanding,
  Pause,
  Play,
  MoveHorizontal,
  Glasses,
  SplitSquareHorizontal,
} from 'lucide-react'
import type { Appearance } from '../../../../shared/domain/office/appearance'
import { actions, preview, type Action } from '../application/showroom/preview'
import { Portrait } from './Portrait'

const startAngle = -0.32
type Touch = { x: number; y: number }
const gap = (a: Touch, b: Touch) => Math.hypot(a.x - b.x, a.y - b.y)
export function AppearanceStage({
  look,
  value,
  fine,
  photo,
  surface,
  acting,
}: {
  acting: ActingState
  surface?: Surface
  look: number
  value: Appearance
  photo?: PhotoState
  fine: FaceControlsState
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<ReturnType<typeof preview>>(undefined)
  const pointers = useRef(new Map<number, Touch>())
  const [action, act] = useState<Action>('站立')
  const [paused, pause] = useState(
    () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  )
  const [angle, rotate] = useState(startAngle)
  const [zoom, scale] = useState(1)
  const [flat, fallback] = useState(false)
  const detail = fine.active || !!photo || acting.active
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ origin: Touch; move: (dx: number, dy: number) => void } | null>(null)
  const state = {
    direction: acting.direction,
    surface,
    look,
    value,
    action,
    paused: paused || dragging,
    angle,
    zoom,
    detail,
  }
  const focusZoom = 2.38
  function reset() {
    scale(detail ? focusZoom : 1)
    rotate(detail ? 0 : startAngle)
  }
  useEffect(reset, [detail])
  useEffect(() => {
    if (acting.active && acting.request) pause(false)
  }, [acting.request])
  useEffect(() => {
    acting.pause(paused || dragging)
  }, [paused, dragging, acting.playing])
  useEffect(() => {
    if (photo) {
      rotate(photo.camera.angle)
      scale(focusZoom)
    }
  }, [photo?.camera])
  useEffect(() => {
    if (fine.active && fine.contourMode) {
      rotate(-0.91)
      scale(focusZoom)
    } else if (fine.active && !drag.current) rotate(0)
  }, [fine.active, fine.contourMode])
  function endDrag() {
    drag.current = null
    setDragging(false)
  }
  function pick(el: HTMLCanvasElement, x: number, y: number) {
    if (!fine.active || fine.compare || zoom <= 1.45) return
    const rect = el.getBoundingClientRect()
    return renderer.current?.pick(x - rect.left, y - rect.top)
  }
  function magnify(k: number) {
    scale((old) => Math.max(0.78, Math.min(2.75, old * k)))
  }
  useEffect(() => {
    const el = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      magnify(Math.exp(-e.deltaY * 0.0015))
    }
    function lost() {
      renderer.current?.dispose()
      renderer.current = undefined
      fallback(true)
    }
    try {
      renderer.current = preview(el, state)
    } catch {
      fallback(true)
    }
    if (!renderer.current) {
      fallback(true)
      return
    }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('webglcontextlost', lost)
    return () => {
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('webglcontextlost', lost)
      renderer.current?.dispose()
      renderer.current = undefined
    }
  }, [])
  useEffect(() => {
    renderer.current?.update(state)
  }, [
    value,
    action,
    paused,
    angle,
    zoom,
    detail,
    dragging,
    acting.request,
    acting.active,
    acting.playing,
  ])
  return (
    <div className={detail ? 'fitting-stage sculpt-stage' : 'fitting-stage'}>
      <canvas
        ref={canvas}
        aria-label="实时 3D 预览"
        tabIndex={0}
        hidden={flat}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            rotate((a) => a + (e.key === 'ArrowLeft' ? -0.18 : 0.18))
            e.preventDefault()
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          const origin = { x: e.clientX, y: e.clientY }
          pointers.current.set(e.pointerId, origin)
          if (pointers.current.size > 1) {
            endDrag()
            return
          }
          const hit = pick(e.currentTarget, e.clientX, e.clientY)
          if (hit) {
            drag.current = { origin, move: fine.grab(hit) }
            setDragging(true)
          }
        }}
        onLostPointerCapture={(e) => {
          pointers.current.delete(e.pointerId)
          endDrag()
        }}
        onPointerMove={(e) => {
          const p = pointers.current,
            old = p.get(e.pointerId)
          if (!old) {
            e.currentTarget.style.cursor = pick(e.currentTarget, e.clientX, e.clientY) ? 'move' : ''
            return
          }
          const next = { x: e.clientX, y: e.clientY },
            other = [...p.values()].find((x) => x !== old)
          if (other) magnify(Math.max(1, gap(next, other)) / Math.max(1, gap(old, other)))
          else if (drag.current) {
            const { origin, move } = drag.current
            move(next.x - origin.x, next.y - origin.y)
          } else rotate((a) => a + (next.x - old.x) * 0.014)
          p.set(e.pointerId, next)
        }}
      />
      {photo?.draft && (
        <div className="sculpt-view">
          {photo.multiple && (
            <button
              aria-pressed={photo.frontOnly}
              onClick={() => {
                photo.show(false)
                photo.solo(!photo.frontOnly)
              }}
            >
              {photo.frontOnly ? '查看融合结果' : '仅看正脸生成'}
            </button>
          )}
          <button
            aria-pressed={photo.compare}
            onClick={() => {
              photo.solo(false)
              photo.show(!photo.compare)
            }}
          >
            {photo.compare ? '查看生成结果' : '对比原形象'}
          </button>
        </div>
      )}
      {fine.active && (
        <div className="sculpt-view">
          <button aria-pressed={fine.compare} onClick={() => fine.showOriginal(!fine.compare)}>
            <SplitSquareHorizontal />
            {fine.compare ? '正在看原貌' : '对比原貌'}
          </button>
          <button
            aria-pressed={fine.clear}
            title="临时隐藏发型与配饰，不影响保存"
            onClick={() => fine.uncover(!fine.clear)}
          >
            <Glasses />
            {fine.clear ? '恢复穿戴' : '移开遮挡'}
          </button>
        </div>
      )}
      {flat ? (
        <div className="fitting-flat">
          <Portrait value={value} size={185} />
          <span>当前设备未启用 WebGL 2，显示头像预览</span>
        </div>
      ) : (
        <>
          <div className="fitting-guide">
            <MoveHorizontal size={16} />
            {fine.active && zoom > 1.45 && !fine.compare
              ? '拖动五官定位 · 拖动空白旋转'
              : '拖动旋转 · 滚轮或双指缩放'}
          </div>
          <div className="fitting-camera">
            <button
              aria-label={zoom > 1.45 ? '查看全身' : '查看面部'}
              title={zoom > 1.45 ? '查看全身' : '查看面部'}
              onClick={() => scale(zoom > 1.45 ? 1 : detail ? focusZoom : 2.13)}
            >
              {zoom > 1.45 ? <PersonStanding /> : <ScanFace />}
            </button>
            <button aria-label="放大" onClick={() => magnify(1.18)}>
              <ZoomIn />
            </button>
            <button aria-label="缩小" onClick={() => magnify(1 / 1.18)}>
              <ZoomOut />
            </button>
            <button aria-label="重置视角" title="重置视角" onClick={reset}>
              <RotateCcw />
            </button>
          </div>
          <div className="fitting-actions" role="group" aria-label="动作预览">
            {actions.map((x) => (
              <button
                key={x}
                aria-pressed={x === action}
                onClick={() => {
                  act(x)
                  pause(false)
                }}
              >
                {x}
              </button>
            ))}
            <button aria-label={paused ? '继续动画' : '暂停动画'} onClick={() => pause(!paused)}>
              {paused ? <Play /> : <Pause />}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
