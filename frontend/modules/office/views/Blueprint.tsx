import {
  amenities,
  bounds,
  count,
  destinations,
  entrance,
  fixtures,
  spots,
  stripView,
  type Side,
} from '../../../../shared/domain/office/floor'
import { activities } from '../../../../shared/domain/office/rooms'
import type { PointerEvent } from 'react'
import { decor, type Company, type Item, type Point } from '../../../../shared/domain/office/model'
import {
  along,
  areaWalls,
  footprint,
  segments,
  snap,
  tones,
  type Layout,
  type Part,
  type Snapshot,
  type Wall,
} from '../../../../shared/domain/office/layout'

const stroke = { oak: '#975c36', sage: '#397461', books: '#4d6380' }
export type Scope = 'all' | 'wing' | Side
function frame(plan: Layout | undefined, scope: Scope) {
  const b = bounds(plan)
  if (scope === 'wing')
    return { left: b.left - 0.5, top: b.top - 0.5, width: b.width + 7, height: b.depth + 1 }
  if (scope === 'all' || !count(scope, plan))
    return { left: b.left - 0.5, top: b.top - 0.5, width: b.width + 1, height: b.depth + 1 }
  const view = stripView(scope, plan)
  return {
    left: view.x - view.width / 2 - 0.5,
    top: view.z - view.depth / 2 - 0.75,
    width: view.width + 1,
    height: view.depth + 1.25,
  }
}
export function planPoint(e: PointerEvent<SVGSVGElement>, plan: Layout, scope: Scope): Point {
  const r = e.currentTarget.getBoundingClientRect()
  const { left, top, width, height } = frame(plan, scope)
  const scale = Math.min(r.width / width, r.height / height)
  return {
    x: snap((e.clientX - r.left - r.width / 2) / scale + width / 2 + left),
    z: snap((e.clientY - r.top - r.height / 2) / scale + height / 2 + top),
  }
}
function Panel({ wall: w, active, bad }: { wall: Wall; active: boolean; bad: boolean }) {
  const center = along(w, w.length / 2),
    end = along(w, w.length)
  return (
    <g>
      <line x1={w.x} y1={w.z} x2={end.x} y2={end.z} stroke="transparent" strokeWidth={0.45} />
      {segments(w).map((s, i) => (
        <rect
          key={i}
          x={s.x - s.w / 2}
          y={s.z - s.d / 2}
          width={s.w}
          height={s.d}
          rx={0.036}
          fill={bad ? '#ca4939' : active ? '#125342' : stroke[w.style]}
        />
      ))}
      {w.door && (
        <g
          transform={
            'translate(' + center.x + ' ' + center.z + ') rotate(' + (w.axis === 'x' ? 0 : 90) + ')'
          }
          stroke="#427a6b"
          strokeWidth={0.038}
          fill="none"
        >
          <path d="M-.75 0v1.5" strokeWidth={0.058} />
          <path d="M-.75 1.5A1.5 1.5 0 0 0 .75 0" strokeDasharray=".11 .075" />
          <path d="M-.72 0H.72" strokeDasharray=".05 .1" />
        </g>
      )}
    </g>
  )
}
function Symbol({ i }: { i: Item }) {
  return (
    <g
      transform={'rotate(' + (i.rotation ?? 0) * 90 + ')'}
      stroke="#50796b"
      strokeWidth=".038"
      fill="#fffdf4"
    >
      {i.kind === 'desk' && (
        <>
          <rect x="-1.25" y="-.14" width="2.5" height="1.08" rx=".11" fill="#f5d7ae" />
          <rect x="-.39" y="-.95" width=".78" height=".71" rx=".24" fill="#6a9887" />
          <path d="M-.32 -.88H.32" stroke="#f2fff4" />
          <rect x="-.5" y="-.025" width="1" height=".45" rx=".05" />
          <path d="M-.4 .3h.8M-.4 .16h.8" stroke="#a5bbac" />
          <circle cx=".91" cy=".14" r=".13" fill="#fff4d1" />
        </>
      )}
      {i.kind === 'sofa' && (
        <>
          <rect x="-1.09" y="-.5" width="2.18" height="1" rx=".23" fill="#e6a47a" />
          <rect x="-.78" y="-.2" width="1.56" height=".68" rx=".13" fill="#f9c89c" />
          <path d="M0 -.2V.46" />
        </>
      )}
      {i.kind === 'shelf' && (
        <>
          <rect x="-.72" y="-.29" width="1.44" height=".58" fill="#efc999" rx=".05" />
          {Array.from({ length: 8 }, (_, n) => (
            <rect
              key={n}
              x={-0.64 + n * 0.162}
              y="-.15"
              width=".116"
              height=".33"
              fill={['#527b6b', '#d99073', '#fff7d4'][n % 3]}
              stroke="none"
            />
          ))}
        </>
      )}
      {i.kind === 'plant' &&
        Array.from({ length: 6 }, (_, n) => (
          <ellipse
            key={n}
            cx="0"
            cy="-.215"
            rx=".134"
            ry=".23"
            transform={'rotate(' + n * 60 + ')'}
            fill={n % 2 ? '#93b294' : '#52906d'}
          />
        ))}
      {i.kind === 'stool' && <circle r=".404" fill="#8eb7ae" />}
      {i.kind === 'lamp' && (
        <>
          <circle r=".383" fill="#ffdf91" />
          <circle r=".13" />
        </>
      )}
    </g>
  )
}
const handle = (x: number, z: number) => (
  <g data-resize="yes" transform={'translate(' + x + ' ' + z + ')'} className="resize-corner">
    <circle r=".31" fill="transparent" />
    <rect
      x="-.164"
      y="-.164"
      width=".328"
      height=".328"
      rx=".066"
      fill="#fff"
      stroke="#185e49"
      strokeWidth=".065"
    />
  </g>
)

type Press = (e: PointerEvent<SVGSVGElement>) => void
export function Blueprint({
  draft,
  scope,
  c,
  active,
  invalid,
  anchor,
  down,
  move,
  up,
  cancel,
}: {
  scope: Scope
  draft: Snapshot
  c: Company
  active?: Part
  invalid: boolean
  anchor?: Point
  down: Press
  move: Press
  up: Press
  cancel: () => void
}) {
  const plan = draft.layout
  const b = bounds(plan)
  const { left, top, width, height } = frame(plan, scope)
  const accent = invalid ? '#cc493a' : '#12664c'
  return (
    <svg
      className="floorplan"
      viewBox={[left, top, width, height].join(' ')}
      aria-label="办公室平面图"
      role="group"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
    >
      <defs>
        <pattern id="plan-grid" width=".5" height=".5" patternUnits="userSpaceOnUse">
          <path d="M.5 0H0V.5" fill="none" stroke="#8fa99a" strokeWidth=".014" />
          <circle r=".024" fill="#7b9887" />
        </pattern>
      </defs>
      <rect
        x={b.left}
        y={b.top}
        width={b.width}
        height={b.depth}
        fill="#e7f3e8"
        stroke="#476e61"
        strokeWidth=".068"
        rx=".08"
      />
      <rect
        x="-7"
        y="-5.5"
        width="14"
        height="11"
        fill="#fffdf5"
        stroke="#689d84"
        strokeWidth=".043"
        strokeDasharray=".13 .08"
      />
      <rect x={b.left} y={b.top} width={b.width} height={b.depth} fill="url(#plan-grid)" />
      {scope === 'wing' && (
        <rect
          x={b.right}
          y="-5.5"
          width="6"
          height="11"
          stroke="#738d79"
          strokeWidth=".055"
          fill="#e4e9dd"
        />
      )}
      <path d={'M' + b.right + ' .32v2.02'} stroke="#fffbec" strokeWidth=".22" />
      {amenities(plan).map((a) => {
        const f = a.facility
        if (
          (f === 'ceo' || f === 'wash') &&
          scope !== 'wing' &&
          a.x > b.right &&
          !plan?.placements?.[f]
        )
          return null
        const { w, d, name } = fixtures[f],
          r = footprint(a),
          selected = active?.id === a.id
        const dark = selected ? accent : '#387466',
          light = selected && invalid ? '#fbe1d8' : selected ? '#bde0cd' : '#d2e6d9'
        const points =
          f === 'meeting'
            ? [entrance(plan)]
            : activities.filter((k) => destinations[k] === f).flatMap((k) => spots(k, plan))
        const long = r.d > r.w * 1.4
        return (
          <g key={a.id} data-object={a.id}>
            <title>{name} · 可移动和旋转</title>
            <g
              transform={
                'translate(' + a.x + ' ' + a.z + ') rotate(' + (a.rotation ?? 0) * 90 + ')'
              }
            >
              <rect
                x={-w / 2}
                y={-d / 2}
                width={w}
                height={d}
                rx=".135"
                fill={light}
                stroke={dark}
                strokeWidth={selected ? 0.082 : 0.035}
              />
              <path
                d={'M' + -w * 0.39 + ' ' + (-d / 2 + 0.1) + 'h' + w * 0.78}
                stroke={dark}
                opacity=".6"
                strokeLinecap="round"
                strokeWidth=".074"
              />
              {f === 'meeting' && (
                <>
                  <rect
                    x="-1.77"
                    y="-.64"
                    width="3.54"
                    height="1.28"
                    rx=".28"
                    fill="#ffefd3"
                    stroke="#ae906b"
                    strokeWidth=".04"
                  />
                  {[-1, 1].flatMap((x) =>
                    [-1, 1].map((z) => (
                      <rect
                        key={x + ',' + z}
                        x={x - 0.34}
                        y={z - 0.27}
                        width=".68"
                        height=".54"
                        rx=".17"
                        fill="#6f9f8f"
                      />
                    )),
                  )}
                  <path d="M2.7 -.18V1.11" stroke="#fffdf5" strokeWidth=".14" />
                </>
              )}
              {f === 'tea' && (
                <>
                  <rect
                    x="-2.72"
                    y="-.34"
                    width="1.2"
                    height=".75"
                    rx=".1"
                    fill="#fff7df"
                    stroke="#6c9887"
                    strokeWidth=".04"
                  />
                  <circle cx="-1.27" r=".23" fill="#bb9166" />
                  <circle cx="1.26" r=".23" fill="#bb9166" />
                  <rect x="1.76" y="-.37" width="1.04" height=".82" rx=".085" fill="#fdedcb" />
                </>
              )}
              {selected && (
                <path
                  d={'M-.17 ' + (d / 2 - 0.26) + 'l.17 .16.17 -.16'}
                  stroke={dark}
                  strokeWidth=".055"
                  fill="none"
                />
              )}
            </g>
            <text
              fontWeight="600"
              transform={'translate(' + a.x + ' ' + a.z + ')' + (long ? ' rotate(-90)' : '')}
              fontSize={Math.min(0.34, Math.max(r.w, r.d) / (name.length + 1.2))}
              fill="#234b41"
            >
              {name}
            </text>
            {selected &&
              points.map((q, i) => (
                <circle
                  key={i}
                  cx={q.x}
                  cy={q.z}
                  r=".157"
                  fill={dark}
                  stroke="white"
                  strokeWidth=".047"
                  pointerEvents="none"
                />
              ))}
          </g>
        )
      })}
      {plan?.areas.map((a) => {
        const selected = active?.id === a.id
        return (
          <g key={a.id} data-object={a.id}>
            <rect
              x={a.x}
              y={a.z}
              width={a.w}
              height={a.d}
              fill={selected && invalid ? '#ef9685' : tones[a.tone]}
              fillOpacity=".46"
              stroke={selected ? accent : '#739581'}
              strokeWidth={selected ? 0.076 : 0.036}
              strokeDasharray={selected ? undefined : '.14 .08'}
            />
            {areaWalls(a).map((w) => (
              <Panel key={w.id} wall={w} active={selected} bad={selected && invalid} />
            ))}
            <text x={a.x + a.w / 2} y={a.z + 0.45} fontSize=".33" fontWeight="650" fill="#22473c">
              {a.name.slice(0, Math.max(3, Math.floor(a.w / 0.375)))}
            </text>
            {a.dept && (
              <text x={a.x + a.w / 2} y={a.z + 0.87} fontSize=".253" fill="#42614a">
                {a.dept.slice(0, Math.max(3, Math.floor(a.w / 0.29)))}
              </text>
            )}
          </g>
        )
      })}
      {plan?.walls.map((w) => (
        <g key={w.id} data-object={w.id}>
          <Panel wall={w} active={active?.id === w.id} bad={active?.id === w.id && invalid} />
        </g>
      ))}
      {draft.items.map((i) => {
        const { w, d } = footprint(i),
          selected = i.id === active?.id,
          owner = c.staff.find((e) => e.seat === i.id)
        return (
          <g key={i.id} data-object={i.id} transform={'translate(' + i.x + ' ' + i.z + ')'}>
            <title>
              {i.kind === 'desk' ? i.id + ' · ' + (owner?.name ?? '空闲') : decor[i.kind]}
            </title>
            <rect
              x={-w / 2}
              y={-d / 2}
              width={w}
              height={d}
              fill={selected ? accent : 'transparent'}
              fillOpacity=".14"
              rx=".12"
              stroke={selected ? accent : 'none'}
              strokeWidth=".062"
            />
            <Symbol i={i} />
            {i.kind === 'desk' && (
              <text
                y={0.023}
                fill="#204638"
                fontSize=".315"
                fontWeight="650"
                stroke="#fffdf2"
                strokeWidth=".124"
                paintOrder="stroke"
              >
                {i.id} · {owner?.name.slice(0, 3) ?? '空闲'}
              </text>
            )}
          </g>
        )
      })}
      {active && 'w' in active && (
        <g data-object={active.id}>{handle(active.x + active.w, active.z + active.d)}</g>
      )}
      {active && 'axis' in active && (
        <g data-object={active.id}>
          {handle(along(active, active.length).x, along(active, active.length).z)}
        </g>
      )}
      {anchor && (
        <circle
          r=".13"
          cx={anchor.x}
          cy={anchor.z}
          fill="#d88138"
          stroke="white"
          strokeWidth=".049"
        />
      )}
    </svg>
  )
}
