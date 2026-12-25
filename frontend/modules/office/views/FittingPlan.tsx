import { useRef, type PointerEvent } from 'react'
import {
  catalogue,
  layer,
  fittings,
  type Fitting,
  type Suite,
} from '../../../../shared/domain/office/fittings'
import { fixtures } from '../../../../shared/domain/office/floor'
import { conflict, seating } from '../../../../shared/domain/office/seating'
import type { Layout } from '../../../../shared/domain/office/layout'
import type { Point } from '../../../../shared/domain/office/model'

function Symbol({
  q,
  active,
  bad,
  index,
}: {
  q: Fitting
  active: boolean
  bad: boolean
  index: number
}) {
  const k = q.kind,
    [name, w, d] = catalogue[k]
  const ink = bad ? '#bf4735' : active ? '#12785c' : '#79512e'
  const plant = k === 'plant' || k === 'palm' || k === 'fern'
  const seat = k === 'chair' || k === 'swivel'
  const table = k === 'conference' || k === 'square' || k === 'executive'
  const light = k === 'lamp' || k === 'pendant'
  const dark = seat ? '#346450' : '#71461f'
  const face = bad
    ? '#f6c1b2'
    : seat
      ? '#abd4b7'
      : table
        ? '#f0bf7d'
        : k === 'fridge'
          ? '#fff9e3'
          : '#e7b58a'
  return (
    <g transform={'translate(' + q.x + ' ' + q.z + ')'}>
      <g transform={'rotate(' + q.rotation * 90 + ')'}>
        {active && (
          <rect
            x={-w / 2 - 0.058}
            y={-d / 2 - 0.058}
            width={w + 0.116}
            height={d + 0.116}
            rx=".105"
            fill="none"
            stroke={ink}
            strokeWidth=".029"
            strokeDasharray=".067 .035"
          />
        )}
        {plant || light || k === 'side' ? (
          <g>
            <circle
              r={w / 2}
              fill={light ? '#fce293' : '#e2b17e'}
              stroke={ink}
              strokeWidth=".021"
            />
            {plant ? (
              Array.from({ length: 7 }, (_, i) => (
                <ellipse
                  key={i}
                  rx={w * 0.127}
                  ry={w * 0.264}
                  cy={-w * 0.197}
                  fill={['#42785c', '#7cab6f', '#5b905a'][i % 3]}
                  transform={'rotate(' + i * 51 + ')'}
                />
              ))
            ) : (
              <circle r={w * 0.22} fill="#fffaea" stroke={ink} strokeWidth=".015" />
            )}
          </g>
        ) : (
          <>
            <rect
              x={-w / 2}
              y={-d / 2}
              width={w}
              height={d}
              fill={face}
              stroke={ink}
              strokeWidth={active || bad ? 0.035 : 0.018}
              rx={seat ? 0.155 : 0.056}
            />
            {seat && (
              <path
                d="M-.28 -.17 Q0 -.32 .28 -.17"
                fill="none"
                stroke="#44876a"
                strokeWidth=".09"
                strokeLinecap="round"
              />
            )}
            {table &&
              [-1, 1].map((x) => (
                <rect
                  key={x}
                  x={x * w * 0.32 - 0.14}
                  y="-.18"
                  width=".28"
                  height=".36"
                  rx=".018"
                  fill="#fff7de"
                  transform={'rotate(' + x * 8 + ')'}
                />
              ))}
            {layer(k) === '地面' && (
              <path d={'M-.087 ' + (d / 2 - 0.11) + ' h.174 l-.087 .08Z'} fill={dark} />
            )}
          </>
        )}
      </g>
      {!plant && !light && (
        <text
          fill={dark}
          fontSize={layer(k) === '墙面' ? 0.126 : 0.15}
          textAnchor="middle"
          dy=".052"
          transform={d > w * 1.8 ? 'rotate(-90)' : ''}
          fontWeight="650"
        >
          {seat ? index : name}
        </text>
      )}
    </g>
  )
}

type Drag = { start: Point; q: Fitting; id: number }
export function FittingPlan({
  suite,
  layout,
  id,
  select,
  stage,
  finish,
  showPaths,
}: {
  suite: Suite
  layout: Layout
  id: string
  select: (id: string) => void
  stage: (q?: Fitting) => void
  finish: () => void
  showPaths: boolean
}) {
  const { w, d } = fixtures[suite]
  const list = fittings(suite, layout),
    meeting = suite === 'meeting',
    vertical = d > w * 1.5
  const seats =
    meeting && showPaths ? seating(layout).seats.filter((q, i) => q.seated || i < 4) : []
  const ref = useRef<SVGGElement>(null),
    drag = useRef<Drag | undefined>(undefined)
  function point(e: PointerEvent) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      ref.current!.getScreenCTM()!.inverse(),
    )
    return { x: p.x, z: p.y }
  }
  const round = (n: number) => Math.round(n * 20) / 20
  const width = (vertical ? d : w) + 0.67,
    depth = (vertical ? w : d) + 0.61
  const activeLayer = layer(list.find((v) => v.id === id)?.kind ?? 'coffee')
  const pieces = list
    .filter((q) => suite !== 'tea' || layer(q.kind) === activeLayer)
    .sort(
      (a, b) =>
        Number(a.id === id) - Number(b.id === id) ||
        Number(layer(a.kind) !== '地面') - Number(layer(b.kind) !== '地面'),
    )
  return (
    <svg
      className="fitting-plan"
      aria-label={fixtures[suite].name + '家具平面图'}
      viewBox={[-width / 2, -depth / 2, width, depth].join(' ')}
      onPointerMove={(e) => {
        const a = drag.current
        if (!a || a.id !== e.pointerId) return
        const p = point(e),
          dx = round(p.x - a.start.x),
          dz = round(p.z - a.start.z)
        if (dx || dz) stage({ ...a.q, x: round(a.q.x + dx), z: round(a.q.z + dz) })
        else stage()
      }}
      onPointerUp={(e) => {
        if (drag.current?.id !== e.pointerId) return
        drag.current = undefined
        finish()
      }}
      onPointerCancel={() => {
        drag.current = undefined
        stage()
      }}
    >
      <defs>
        <pattern id="fitting-grid" width=".25" height=".25" patternUnits="userSpaceOnUse">
          <rect width=".25" height=".25" fill="#fff5de" stroke="#e4d4b9" strokeWidth=".009" />
        </pattern>
      </defs>
      <g ref={ref} transform={vertical ? 'rotate(-90)' : ''}>
        {meeting ? (
          <>
            <path
              d="M 2.7 -.54 V -1.575 H -2.7 V 1.575 H .84 L2.7 .33 V-.54"
              fill="url(#fitting-grid)"
            />
            <path
              d="M 2.7 -.54 V -1.575 H -2.7 V 1.575 H .84 L2.7 .33"
              fill="none"
              stroke="#a5744e"
              strokeWidth=".06"
              strokeLinejoin="round"
            />
            <path
              d="M2.93 -.1 H2.36 l.1 -.083 M2.36 -.1 l.1 .083"
              fill="none"
              stroke="#138265"
              strokeWidth=".034"
            />
            <text x="2.34" y="-.23" fontSize=".145" fill="#165b49">
              入口
            </text>
          </>
        ) : (
          <rect
            x={-w / 2}
            y={-d / 2}
            width={w}
            height={d}
            rx=".043"
            stroke="#ac8862"
            strokeWidth=".035"
            fill="url(#fitting-grid)"
          />
        )}
        {seats.map((s, i) => (
          <g key={i}>
            <polyline
              points={s.path.map((p) => p.x + ',' + p.z).join(' ')}
              fill="none"
              stroke="#258261"
              strokeWidth=".029"
              strokeDasharray=".066 .043"
              strokeLinecap="round"
            />
            {!s.seated && (
              <circle
                cx={s.x}
                cy={s.z}
                r=".19"
                stroke="#388a6d"
                strokeWidth=".023"
                strokeDasharray=".036"
                fill="#d5eedf"
              />
            )}
          </g>
        ))}
        {pieces.map((q) => {
          const n = list.filter((v) => v.kind === q.kind).findIndex((v) => v.id === q.id) + 1
          return (
            <g
              key={q.id}
              aria-label={catalogue[q.kind][0] + ' ' + n}
              role="button"
              tabIndex={0}
              data-unit={q.id}
              onClick={() => select(q.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') select(q.id)
              }}
              onPointerDown={(e) => {
                if (e.button !== 0 || drag.current) return
                e.preventDefault()
                e.currentTarget.ownerSVGElement!.setPointerCapture(e.pointerId)
                drag.current = { start: point(e), q, id: e.pointerId }
                select(q.id)
              }}
            >
              <Symbol q={q} index={n} active={id === q.id} bad={!!conflict(suite, list, q)} />
            </g>
          )
        })}
      </g>
    </svg>
  )
}
