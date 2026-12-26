import { amenities, bounds, footprintOf } from '../../../../shared/domain/office/floor'
import type { ReactNode } from 'react'
import type { Company, Staff } from '../../../../shared/domain/office/model'
import { hues } from '../../../../shared/domain/office/model'
import { footprint, tones } from '../../../../shared/domain/office/layout'
import {
  facilities,
  staffLevel,
  themes,
  type Facility,
  type Floor,
  type Theme,
} from '../../../../shared/domain/office/expansion'

// Orthographic projection. All floor pads and furnishings share the same axes.
const at = (x: number, z: number, h = 0) => [35 * (x - z), 17.5 * (x + z) - 35 * h]
const pos = (x: number, z: number, h = 0) => 'translate(' + at(x, z, h).join(' ') + ')'
const wood = '#d29359'
const pine = '#1f594a'
const oak = '#f4c590'
function block(x: number, z: number, w: number, d: number, h: number, top: string, y = 0) {
  const [u, v] = at(w, 0),
    [l, t] = at(0, d)
  const edge = `M${u} ${v}l${l} ${t}l${-u} ${-v}`
  return (
    <g transform={pos(x, z, y + h)} fill={top}>
      {h > 0 && (
        <>
          <path d={edge + `v${35 * h}l${u} ${v}l${-l} ${-t}Z`} />
          <path fill="#391b0a" opacity=".17" d={`M${l} ${t}l${u} ${v}v${35 * h}l${-u} ${-v}Z`} />
          <path fill="#271707" opacity=".32" d={`M${u} ${v}l${l} ${t}v${35 * h}l${-l} ${-t}Z`} />
        </>
      )}
      <path d={edge + 'L0 0Z'} stroke={top} strokeWidth=".48" strokeLinejoin="round" />
    </g>
  )
}
function plant(x: number, z: number, y = 0) {
  return (
    <g transform={pos(x, z, y)}>
      <ellipse rx="16" ry="6" fill="#4e322a" opacity=".15" />
      <path d="M-11-14H11L8 0Q0 6-8 0Z" fill="#fff8e3" />
      <ellipse cy="-14" rx="11" ry="5" fill="#9c7452" />
      <path d="M0-13Q-26-15-17-36Q-3-31 0-13" fill={pine} />
      <path d="M0-13Q-7-37 5-44Q14-32 0-13" fill="#4b8c57" />
      <path d="M0-13Q6-31 19-29Q21-13 0-13" fill="#8bb85c" />
    </g>
  )
}
function bust(s: Staff) {
  const hair = s.appearance?.hairColor ?? ['#603c30', '#412f29', '#302c2b', '#824432', '#493a38', '#50352c'][s.look]
  return (
    <g>
      <title>{s.name}</title>
      <ellipse rx="17" ry="7" fill="#4e322a" opacity=".2" />
      <path d="M-8 0v-8m16 8v-8" stroke={s.appearance?.bottomColor ?? '#324f56'} strokeLinecap="round" strokeWidth="7" />
      <path
        d="M-13-6Q-12-35 0-32Q12-35 13-6Q0 0-13-6"
        fill={s.appearance?.topColor ?? hues[s.look]}
        stroke="#fff9ef"
        strokeWidth="2"
      />
      <circle cy="-32" r="15" fill={hair} />
      <ellipse cx="2" cy="-29" rx="12" ry="11" fill={s.appearance?.skin ?? '#ffd0a2'} />
      <path d="M-12-26Q-17-47 1-46Q15-46 15-31L5-37Q-1-31-12-26" fill={hair} />
      <circle cx="-2" cy="-29" r="1.5" fill={s.appearance?.iris ?? '#3e3226'} />
      <circle cx="8" cy="-29" r="1.5" fill={s.appearance?.iris ?? '#3e3226'} />
      <path d="M1-24q2 2 4 0" stroke="#975342" fill="none" strokeLinecap="round" />
    </g>
  )
}
function furnishing(kind: Facility, accent: string) {
  if (kind === 'empty')
    return (
      <g>
        {plant(0.9, 0.9)}
        <path
          d="M0 36L103 87L0 138L-103 87Z"
          stroke={accent}
          strokeDasharray="6 5"
          strokeWidth="2.5"
          fill="#fffbf0"
          fillOpacity=".57"
        />
        <g transform={pos(2.5, 2.5)}>
          <circle r="19" fill="#fff" />
          <path d="M0-9V9M-9 0H9" stroke={accent} strokeWidth="3" strokeLinecap="round" />
        </g>
      </g>
    )
  if (kind === 'training')
    return (
      <g>
        {block(0.55, 0.1, 3.1, 0.15, 1.3, wood, 0.35)}
        <g transform="matrix(1 .5 0 1 16 -41)">
          <rect width="99" height="38" rx="2" fill="#245747" />
          <path
            d="M8 29L20 19L31 22L49 9M58 10H89M58 18H81M58 26H75"
            fill="none"
            stroke="#f5efd6"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </g>
        {plant(4.32, 0.83)}
        {block(1.1, 1.2, 3, 0.82, 0.1, wood)}
        {[1.25, 3.6].map((x) => (
          <g key={x}>{block(x, 1.37, 0.21, 0.54, 0.6, wood)}</g>
        ))}
        {block(1.05, 1.2, 3, 0.95, 0.11, oak, 0.62)}
        {block(1.45, 1.43, 0.73, 0.49, 0.05, '#fff9dd', 0.74)}
        {block(2.55, 1.47, 0.5, 0.43, 0.12, accent, 0.74)}
        {[1, 2.32, 3.64].map((x) => (
          <g key={x}>
            {block(x, 2.67, 0.8, 0.78, 0.38, accent)}
            {block(x, 2.68, 0.8, 0.78, 0.09, '#f3bf68', 0.38)}
          </g>
        ))}
      </g>
    )
  if (kind === 'library')
    return (
      <g>
        {block(0.2, 0.41, 0.5, 3.9, 1.48, wood)}
        {[0.12, 0.76].map((y) => (
          <g key={y}>
            {Array.from({ length: 15 }, (_, i) => (
              <g key={i}>
                {block(
                  0.56,
                  0.55 + i * 0.24,
                  0.2,
                  0.18,
                  0.38 + (i % 3) * 0.064,
                  ['#efcd87', accent, '#f8f2cc', '#b15e4d', '#75a4a8'][i % 5],
                  y,
                )}
              </g>
            ))}
            {block(0.6, 0.41, 0.23, 3.9, 0.08, oak, y + 0.54)}
          </g>
        ))}
        {plant(1.8, 0.8)}
        {block(2.3, 1.3, 1.67, 1.67, 0.03, '#f3eda9')}
        {block(2.52, 1.73, 1.12, 0.67, 0.48, wood)}
        {block(2.16, 1.45, 1.88, 1.2, 0.13, oak, 0.5)}
        {block(2.52, 1.7, 0.69, 0.68, 0.05, '#fff', 0.65)}
        {block(3.29, 1.7, 0.48, 0.54, 0.08, accent, 0.65)}
        {block(2.24, 2.85, 1.39, 0.49, 0.47, accent)}
      </g>
    )
  return (
    <g>
      {[0.6, 1.83, 3.06].map((x) => (
        <g key={x}>
          {block(x, 0.5, 1, 0.87, 1.68, '#577384')}
          <g transform={'translate(' + at(x + 0.06, 1.38, 1.59).join(' ') + ') skewY(26.565)'}>
            <rect width="30" height="52" rx="2" fill="#1a3443" />
            {Array.from({ length: 5 }, (_, i) => (
              <g key={i} transform={'translate(0 ' + i * 10 + ')'}>
                <rect x="2" y="3" width="26" height="6" fill="#446576" rx="1.5" />
                <circle cx="23" cy="6" r="1.8" fill={i === 4 ? '#ffad60' : '#9eedbb'} />
                <path d="M5 6H14" stroke="#243945" strokeWidth="2" />
              </g>
            ))}
          </g>
        </g>
      ))}
      {block(0.73, 2.24, 1.97, 0.78, 0.58, '#aec0bf')}
      {block(0.63, 2.13, 2.18, 1, 0.08, '#f3f5ef', 0.58)}
      {block(1.27, 2.38, 1.14, 0.13, 0.68, '#294453', 0.72)}
      <path
        transform={'translate(' + at(1.34, 2.53, 1.1).join(' ') + ') skewY(26.565)'}
        d="M0 0H8L12-7L17 9L22-3L26 0H36"
        fill="none"
        stroke="#adeacb"
        strokeWidth="2.4"
      />
      {plant(4.31, 2.13)}
    </g>
  )
}

function ground(c: Company, theme: Theme) {
  const { floor, wall, trim, accent } = themes[theme]
  const { depth, width, left, top, right } = bounds(c.layout)
  const scale = 21 / (depth + width)
  const staff = new Map(c.staff.filter(s => staffLevel(c, s.id) === 1).map((s) => [s.seat, s]))
  const furniture = c.items.slice().sort((a, b) => a.x + a.z - (b.x + b.z))
  const tiles: ReactNode[] = []
  for (let z = 0; z < depth; z++)
    tiles.push(<g key={z}>{block(0, z, width, 1, 0, z % 2 ? floor : wall)}</g>)
  return (
    <g
      transform={
        'translate(' + (425 - (width - depth) * 17.5 * scale) + ' 88) scale(' + scale + ')'
      }
    >
      {block(0, 0, width, depth, 0.43, trim, -0.44)}
      {tiles}
      {block(0, 0, width, 0.17, 1.8, wall)}
      {block(0, 0, 0.17, depth, 1.8, wall)}
      {amenities(c.layout)
        .filter((a) => a.x < right)
        .map((a) => {
          const r = footprintOf(a),
            k = a.facility
          const odd = !!((a.rotation ?? 0) % 2)
          return (
            <g key={k} transform={pos(r.x - left, r.z - top)}>
              {block(-r.w / 2, -r.d / 2, r.w, r.d, 0.05, accent)}
              {k === 'meeting' ? (
                <>
                  {block(-r.w * 0.32, -r.d * 0.23, r.w * 0.64, r.d * 0.46, 0.63, oak)}
                  {[-1, 1].flatMap((x) =>
                    [-1, 1].map((z) => (
                      <g key={x + ':' + z}>
                        {block(x - 0.26, z - 0.26, 0.52, 0.52, 0.49, '#d99b66')}
                      </g>
                    )),
                  )}
                </>
              ) : k === 'lamp' ? (
                plant(0, 0)
              ) : (
                <>
                  {block(
                    -r.w * 0.45,
                    -r.d * 0.45,
                    r.w * 0.9,
                    r.d * 0.9,
                    k === 'archive' ? 1.4 : 0.73,
                    k === 'tea' ? wood : trim,
                  )}
                  {k === 'tea' && plant(odd ? 0 : r.w * 0.32, odd ? r.d * 0.32 : 0, 0.75)}
                </>
              )}
            </g>
          )
        })}
      {(c.layout?.areas ?? []).map((a) => (
        <g key={a.id} opacity=".72">
          {block(a.x - left, a.z - top, a.w, a.d, 0, tones[a.tone])}
        </g>
      ))}
      {furniture.map((item) => {
        const r = footprint(item),
          s = staff.get(item.id)
        return (
          <g transform={pos(item.x - left, item.z - top)} key={item.id}>
            {item.kind === 'desk' ? (
              <>
                {block(-r.w * 0.41, -r.d * 0.3, r.w * 0.82, r.d * 0.41, 0.67, oak)}
                {block(-0.38, -0.5, 0.76, 0.14, 0.49, '#417078', 0.75)}
                {s ? (
                  <g transform={pos(0.47, 0.43)}>{bust(s)}</g>
                ) : (
                  block(0, 0.45, 0.53, 0.52, 0.39, accent)
                )}
              </>
            ) : item.kind === 'plant' ? (
              plant(0, 0)
            ) : (
              block(
                -r.w * 0.4,
                -r.d * 0.4,
                r.w * 0.8,
                r.d * 0.8,
                item.kind === 'shelf' ? 1.4 : 0.67,
                trim,
              )
            )}
          </g>
        )
      })}
    </g>
  )
}

const squares = [
  [0, 0],
  [5.85, 0],
  [0, 5.85],
  [5.85, 5.85],
]
export default function Plan({
  c,
  floor,
  selected,
  choose,
}: {
  c: Company
  floor?: Floor
  selected: number
  choose: (i: number) => void
}) {
  const colors = themes[floor?.theme ?? c.m21?.ground ?? 'oak']
  return (
    <svg
      className="m21-plan"
      viewBox="0 0 850 528"
      role="group"
      aria-label={floor ? '房间分布，点击选择' : '一层工位示意图'}
    >
      <ellipse cx="425" cy="328" rx="291" ry="127" fill="#677768" opacity=".1" />
      {floor ? (
        <g transform="translate(425 86)">
          {block(-0.1, -0.1, 11.2, 11.2, 0.42, colors.trim, -0.55)}
          {floor.rooms.map((room, index) => {
            const [x, z] = squares[index]
            const active = selected === index
            const title = String.fromCharCode(65 + index) + ' · ' + facilities[room.kind].title
            return (
              <g
                transform={pos(x, z)}
                key={index}
                className="m21-room"
                role="button"
                tabIndex={0}
                aria-label={title}
                aria-pressed={active}
                onClick={() => choose(index)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    choose(index)
                  }
                }}
              >
                {block(0, 0, 5.15, 5.15, 0.14, colors.floor, -0.14)}
                {Array.from({ length: 6 }, (_, i) => (
                  <path
                    key={i}
                    transform={pos(0, (i + 1) * 0.74)}
                    d="M0 0l180.25 90.125"
                    stroke={colors.trim}
                    opacity=".28"
                  />
                ))}
                {block(0, 0, 5.15, 0.16, z === 0 ? 1.8 : 0.23, colors.wall)}
                {block(0, 0.16, 0.16, 4.99, x === 0 ? 1.8 : 0.23, colors.wall)}
                <g pointerEvents="none">
                  {furnishing(room.kind, colors.accent)}
                  {room.visitors.map((id, i) => {
                    const person = c.staff.find((p) => p.id === id)
                    return (
                      person && (
                        <g key={id} transform={pos(1.69 + i * 1.18, 2.93)}>
                          {bust(person)}
                        </g>
                      )
                    )
                  })}
                </g>
                <path
                  className="m21-outline"
                  d="M0 0l180.25 90.125L0 180.25l-180.25-90.125Z"
                  fill="transparent"
                  stroke={colors.accent}
                  strokeWidth={active ? 5 : 2}
                  strokeLinejoin="round"
                />
              </g>
            )
          })}
          {floor.rooms.map((room, index) => {
            const [x, z] = squares[index]
            const active = selected === index
            const title = String.fromCharCode(65 + index) + ' · ' + facilities[room.kind].title
            return (
              <g
                key={index}
                transform={pos(x, z, -4.18)}
                className="m21-label"
                aria-hidden="true"
                onClick={() => choose(index)}
              >
                <rect
                  x="-76"
                  y="-20"
                  width="152"
                  height="40"
                  rx="19"
                  fill={active ? colors.accent : '#fffdf6'}
                  stroke={colors.accent}
                  strokeWidth="1.5"
                />
                <text
                  textAnchor="middle"
                  y="8"
                  fontSize="24"
                  fontWeight="650"
                  fill={active ? '#fff' : colors.accent}
                >
                  {title}
                </text>
              </g>
            )
          })}
        </g>
      ) : (
        ground(c, c.m21?.ground ?? 'oak')
      )}
    </svg>
  )
}
