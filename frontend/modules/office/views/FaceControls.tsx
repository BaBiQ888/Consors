import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, RotateCcw, Undo2 } from 'lucide-react'
import {
  axes,
  features,
  part,
  paired,
  revise,
  type Feature,
  type Axis,
  type Sculpt,
  type Side,
} from '../../../../shared/domain/office/face'
import { dimensions, reviseContour, type Dimension } from '../../../../shared/domain/office/contour'
import type { Appearance } from '../../../../shared/domain/office/appearance'
import type { Handle } from '../application/showroom/facePicking'

const titles: Record<Feature, string> = {
  eye: '眼睛',
  brow: '眉毛',
  nose: '鼻子',
  mouth: '嘴巴',
  ear: '耳朵',
}
const shapes: Record<Feature, string> = {
  eye: '眼尾弧度',
  brow: '眉峰弧度',
  nose: '鼻尖翘度',
  mouth: '嘴角弧度',
  ear: '耳廓弯曲',
}
const labels: Record<Axis, string> = {
  size: '整体大小',
  width: '宽度',
  height: '高度',
  x: '水平位置',
  y: '上下位置',
  tilt: '倾斜角度',
  shape: '弧度',
}
const contourTitles: Record<Dimension, string> = {
  bridge: '鼻梁高度',
  tip: '鼻尖突出',
  cheek: '颧骨饱满',
  lip: '唇部突出',
  chin: '下巴前后',
  jaw: '下颌宽度',
  length: '下脸长度',
}
const sides = [
  ['both', '左右联动'],
  ['left', '画面左侧'],
  ['right', '画面右侧'],
] as const
const outlines: Record<Feature, React.ReactNode> = {
  eye: <path d="M2 12Q12 0 22 12Q12 24 2 12ZM15.5 12a3.5 3.5 0 1 1-7 0a3.5 3.5 0 1 1 7 0" />,
  brow: <path d="M2 14Q10 5 16 8L22 12Q11 9 2 14Z" />,
  nose: <path d="M12 3Q12 10 8 14Q6 17 11 18Q13 20 15 18M16 12Q21 15 18 17" />,
  mouth: <path d="M2 12Q8 7 10 8L12 9L14 8Q16 7 22 12Q13 24 2 12ZM2 12Q12 14 22 12" />,
  ear: (
    <path d="M5 10C4 1 19 0 19 10C19 15 14 15 13 19C12 23 6 22 6 17M9 11C9 5 16 6 15 11Q11 11 10 15" />
  ),
}

type Change = (patch: Partial<Appearance>, key?: string) => void
export function useFaceControls(value: Appearance, initial: Appearance, change: Change) {
  const [active, enable] = useState(false)
  const [feature, pick] = useState<Feature>('eye')
  const [contourMode, contouring] = useState(false)
  function select(f: Feature) {
    contouring(false)
    pick(f)
  }
  const [side, choose] = useState<Side>('both')
  const [clear, uncover] = useState(false)
  const [compare, showOriginal] = useState(false)
  function exit() {
    enable(false)
    contouring(false)
    uncover(false)
    showOriginal(false)
  }
  const shown = useMemo<Appearance>(() => {
    const source = compare ? initial : value
    return clear
      ? { ...source, hair: 'short', fringe: 'none', glasses: 'none', headwear: 'none' }
      : source
  }, [value, initial, compare, clear])
  function set(sculpt?: Sculpt, key = '') {
    change({ sculpt }, key)
  }
  function grab(handle: Handle) {
    const { sign, feature: f } = handle
    const target = side === 'both' ? 'both' : sign < 0 ? 'left' : 'right'
    select(f)
    if (paired(f)) choose(target)
    const start = value.sculpt?.[part(f, sign)]
    const gesture = 'drag:' + performance.now()
    return (dx: number, dy: number) => {
      const delta = handle.move(dx, dy)
      set(
        revise(value.sculpt, f, target, {
          x: (start?.x ?? 0) + delta.x,
          y: (start?.y ?? 0) + delta.y,
        }),
        gesture,
      )
    }
  }
  return {
    active,
    contourMode,
    contouring,
    contour: value.contour,
    change,
    enable,
    feature,
    select,
    side,
    choose,
    exit,
    shown,
    clear,
    uncover,
    compare,
    showOriginal,
    grab,
    set,
    sculpt: value.sculpt,
  }
}
export type FaceControlsState = ReturnType<typeof useFaceControls>

function NumberField({
  label,
  n,
  apply,
}: {
  label: string
  n: number
  apply: (v: number) => void
}) {
  const [text, edit] = useState<string>()
  return (
    <input
      type="number"
      aria-label={label + '数值'}
      step={1}
      min={-100}
      max={100}
      value={text ?? n}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        edit(e.target.value)
        if (Number.isFinite(e.target.valueAsNumber)) {
          const v = Math.min(100, Math.max(-100, Math.round(e.target.valueAsNumber)))
          if (v !== e.target.valueAsNumber) edit(String(v))
          apply(v)
        }
      }}
      onBlur={() => edit(undefined)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
    />
  )
}

export function FaceControls({ state: s }: { state: FaceControlsState }) {
  const { feature, side, sculpt } = s
  const both = paired(feature) && side === 'both'
  const key = part(feature, side === 'right' ? 1 : -1)
  const values = sculpt?.[key]
  const other = sculpt?.[part(feature, 1)]
  const drag = useRef('')
  const multiple = both && axes.some((axis) => (values?.[axis] ?? 0) !== (other?.[axis] ?? 0))
  return (
    <div className="sculpt-tools">
      <div className="sculpt-heading">
        <button onClick={s.exit}>
          <ArrowLeft />
          返回
        </button>
        <h3>精细捏脸</h3>
        <button
          disabled={!sculpt && !s.contour}
          onClick={() => s.change({ sculpt: undefined, contour: undefined })}
          title="清除五官精调，保留预设和穿搭"
        >
          <RotateCcw />
          全部归零
        </button>
      </div>
      <div className="sculpt-parts" role="group" aria-label="选择五官">
        {features.map((f) => (
          <button
            key={f}
            aria-pressed={!s.contourMode && feature === f}
            onClick={() => s.select(f)}
          >
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              {outlines[f]}
            </svg>
            {titles[f]}
          </button>
        ))}
        <button aria-pressed={s.contourMode} onClick={() => s.contouring(true)}>
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M8 21v-3C-2 9 9-1 16 4c2 1 2 4 2 5l3 4-3 1v3q0 2-4 2v2M13 9h2" />
          </svg>
          轮廓
        </button>
      </div>
      <div className="sculpt-scroll" key={s.contourMode ? 'contour' : feature}>
        {s.contourMode ? (
          <div className="sculpt-scope">
            <label className="contour-toggle">
              <input
                type="checkbox"
                checked={!!s.contour?.refined}
                onChange={(e) =>
                  s.change({ contour: reviseContour(s.contour, { refined: e.target.checked }) })
                }
              />
              细致五官
            </label>
            <button disabled={!s.contour} onClick={() => s.change({ contour: undefined })}>
              <Undo2 />
              轮廓归零
            </button>
          </div>
        ) : (
          <div className="sculpt-scope">
            {paired(feature) ? (
              <div role="group" aria-label="调整范围">
                {sides.map(([k, t]) => (
                  <button aria-pressed={side === k} key={k} onClick={() => s.choose(k)}>
                    {t}
                  </button>
                ))}
              </div>
            ) : (
              <strong>{titles[feature]}精调</strong>
            )}
            <button
              disabled={!values && !(both && other)}
              onClick={() => s.set(revise(sculpt, feature, side))}
            >
              <Undo2 />
              局部归零
            </button>
          </div>
        )}
        {!s.contourMode && multiple && (
          <small>两侧数值不同。联动时显示左侧数值，只同步你调整的项目。</small>
        )}
        {(s.contourMode
          ? dimensions.map((key) => ({
              title: contourTitles[key],
              label: '轮廓' + contourTitles[key],
              group: 'contour' + key,
              n: s.contour?.[key] ?? 0,
              canReset: !!s.contour?.[key],
              apply: (v: number, group: string) =>
                s.change({ contour: reviseContour(s.contour, { [key]: v }) }, group),
            }))
          : axes.map((axis) => {
              const title =
                axis === 'shape'
                  ? shapes[feature]
                  : axis === 'x' && paired(feature)
                    ? '内外位置'
                    : labels[axis]
              return {
                title,
                label: titles[feature] + title,
                group: feature + side + axis,
                n: values?.[axis] ?? 0,
                canReset: !!values?.[axis] || !!(both && other?.[axis]),
                apply: (v: number, group: string) =>
                  s.set(revise(sculpt, feature, side, { [axis]: v }), group),
              }
            })
        ).map(({ title, label, n, group, apply, canReset }) => {
          return (
            <div className="sculpt-slider" key={group}>
              <span>{title}</span>
              <input
                type="range"
                aria-label={label}
                min={-100}
                max={100}
                step={1}
                value={n}
                style={
                  {
                    '--start': Math.min(50, 50 + n / 2) + '%',
                    '--end': Math.max(50, 50 + n / 2) + '%',
                  } as React.CSSProperties
                }
                onPointerDown={() => {
                  drag.current = 'drag:' + performance.now()
                }}
                onLostPointerCapture={() => {
                  drag.current = ''
                }}
                onPointerUp={() => {
                  drag.current = ''
                }}
                onChange={(e) => apply(e.target.valueAsNumber, drag.current || group)}
              />
              <NumberField label={label} n={n} apply={(v) => apply(v, group)} />
              <button
                aria-label={'重置' + title}
                title={'重置' + title}
                disabled={!canReset}
                onClick={() => apply(0, group)}
              >
                <RotateCcw />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
