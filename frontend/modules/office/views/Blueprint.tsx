import type { PointerEvent } from 'react'
import { decor, type Company, type Item, type Point } from '../../../../shared/domain/office/model'
import {
  along,
  areaWalls,
  fixed,
  footprint,
  segments,
  snap,
  south,
  tones,
  type Layout,
  type Part,
  type Snapshot,
  type Wall,
} from '../../../../shared/domain/office/layout'

const labels = ['橘子', '豆包', '会议室', '茶水间', '阅读角', '档案柜', '茶几', '绿植']
const stroke = { oak: '#975c36', sage: '#397461', books: '#4d6380' }
export type Scope = 'all' | 'main' | 'south'
function bounds(plan: Layout | undefined, scope: Scope) {
  if (scope === 'south' && plan?.expanded) return { top: 4.75, height: 7.25 }
  return { top: -6, height: scope === 'main' ? 12 : south(plan) + 6.5 }
}
export function planPoint(e: PointerEvent<SVGSVGElement>, plan: Layout, scope: Scope): Point {
  const r = e.currentTarget.getBoundingClientRect()
  const { top, height } = bounds(plan, scope)
  const scale = Math.min(r.width / 15, r.height / height)
  return {
    x: snap((e.clientX - r.left - r.width / 2) / scale),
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
  const depth = south(plan) + 5.5
  const { top, height } = bounds(plan, scope)
  const accent = invalid ? '#cc493a' : '#12664c'
  return (
    <svg
      className="floorplan"
      viewBox={'-7.5 ' + top + ' 15 ' + height}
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
        <pattern
          id="locked-space"
          width=".16"
          height=".16"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(40)"
        >
          <rect width=".16" height=".16" fill="#e5e8de" />
          <path d="M0 0V.16" stroke="#bcc9bc" strokeWidth=".022" />
        </pattern>
      </defs>
      <rect
        x="-7"
        y="-5.5"
        width="14"
        height={depth}
        fill="#fffdf5"
        stroke="#476e61"
        strokeWidth=".068"
        rx=".08"
      />
      {plan?.expanded && (
        <>
          <rect x="-6.96" y="5.5" width="13.92" height="5.96" fill="#e8f3ea" />
          <path d="M-7 5.5H7" stroke="#689d84" strokeDasharray=".12 .09" strokeWidth=".05" />
        </>
      )}
      <rect x="-7" y="-5.5" width="14" height={depth} fill="url(#plan-grid)" />
      {fixed.map(({ x, z, w, d }, i) => (
        <g key={i} transform={'translate(' + x + ' ' + z + ')'}>
          <rect
            x={-w / 2}
            y={-d / 2}
            width={w}
            height={d}
            rx=".14"
            fill="url(#locked-space)"
            stroke="#92a49a"
            strokeWidth=".026"
          />
          <text
            transform={d > w * 1.6 ? 'rotate(-90)' : undefined}
            fontSize={w < 1.5 && d < 1.6 ? 0.26 : 0.33}
            fill="#62796e"
          >
            {labels[i]}
          </text>
        </g>
      ))}
      <path d="M6.91 .32V2.34" stroke="#fffbec" strokeWidth=".22" />
      <path d="M6.36 1.33h.82m-.22 -.22.22 .22-.22 .22" fill="none" stroke="#518574" strokeWidth=".06" />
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
            <title>{i.kind === 'desk' ? i.id + ' · ' + (owner?.name ?? '空闲') : decor[i.kind]}</title>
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
        <circle r=".13" cx={anchor.x} cy={anchor.z} fill="#d88138" stroke="white" strokeWidth=".049" />
      )}
    </svg>
  )
}
