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
} from 'lucide-react'
import type { Appearance } from '../../../../shared/domain/office/appearance'
import { actions, preview, type Action } from '../application/showroom/preview'
import { Portrait } from './Portrait'

const startAngle = -0.32
type Touch = { x: number; y: number }
const gap = (a: Touch, b: Touch) => Math.hypot(a.x - b.x, a.y - b.y)
export function AppearanceStage({ look, value }: { look: number; value: Appearance }) {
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
  const state = { look, value, action, paused, angle, zoom }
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
  }, [value, action, paused, angle, zoom])
  return (
    <div className="fitting-stage">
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
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        }}
        onLostPointerCapture={(e) => pointers.current.delete(e.pointerId)}
        onPointerMove={(e) => {
          const p = pointers.current,
            old = p.get(e.pointerId)
          if (!old) return
          const next = { x: e.clientX, y: e.clientY },
            other = [...p.values()].find((x) => x !== old)
          if (other) magnify(Math.max(1, gap(next, other)) / Math.max(1, gap(old, other)))
          else rotate((a) => a + (next.x - old.x) * 0.014)
          p.set(e.pointerId, next)
        }}
      />
      {flat ? (
        <div className="fitting-flat">
          <Portrait value={value} size={185} />
          <span>当前设备未启用 WebGL 2，显示头像预览</span>
        </div>
      ) : (
        <>
          <div className="fitting-guide">
            <MoveHorizontal size={16} />
            拖动旋转 · 滚轮或双指缩放
          </div>
          <div className="fitting-camera">
            <button
              aria-label={zoom > 1.45 ? '查看全身' : '查看面部'}
              title={zoom > 1.45 ? '查看全身' : '查看面部'}
              onClick={() => scale(zoom > 1.45 ? 1 : 2.13)}
            >
              {zoom > 1.45 ? <PersonStanding /> : <ScanFace />}
            </button>
            <button aria-label="放大" onClick={() => magnify(1.18)}>
              <ZoomIn />
            </button>
            <button aria-label="缩小" onClick={() => magnify(1 / 1.18)}>
              <ZoomOut />
            </button>
            <button
              aria-label="重置视角"
              title="重置视角"
              onClick={() => {
                scale(1)
                rotate(startAngle)
              }}
            >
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
