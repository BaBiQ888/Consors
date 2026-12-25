import { shapeOf } from '../application/faceShape'
import type { Appearance } from '../../../../shared/domain/office/appearance'

export function Portrait({ value: a, size }: { value: Appearance; size: number }) {
  const { hairColor: hair, skin, accent } = a
  const long = a.hair === 'long' || a.hair === 'bob'
  const happy = a.eyes === 'happy'
  const width = a.width / 100
  const nose = shapeOf('nose', 1, a.sculpt)
  const mouth = shapeOf('mouth', 1, a.sculpt)
  const smile = a.mouth === 'smile' ? 1.25 : a.mouth === 'laugh' ? 2.5 : 0
  function pose(q: ReturnType<typeof shapeOf>, x: number, y: number) {
    return `translate(${x + (q.x - q.cx) * 38} ${y - (q.y - q.cy) * 38}) rotate(${(-q.angle * 180) / Math.PI}) scale(${q.width} ${q.height}) translate(${-x} ${-y})`
  }
  return (
    <svg className="portrait" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="31" fill={a.topColor} opacity=".24" />
      <ellipse cx="32" cy="29" rx={21 * width} ry="21" fill={hair} />
      {a.hair === 'bun' && a.headwear !== 'cap' && <circle cx="34" cy="10" r="10" fill={hair} />}
      {a.hair === 'pony' && <ellipse cx="50" cy="40" rx="11" ry="18" fill={hair} />}
      {long && (
        <rect
          x={32 - 21 * width}
          y="23"
          width={42 * width}
          height={a.hair === 'long' ? 34 : 25}
          fill={hair}
          rx="9"
        />
      )}
      <path d="M13 56Q16 44 32 44Q48 44 51 56Q32 70 13 56" fill={a.topColor} />
      {a.top === 'hoodie' ? (
        <path
          d="M24 47Q24 52 32 51T40 47M28 51v6m8-6v6"
          stroke="#fff5df"
          fill="none"
          strokeWidth="1.4"
        />
      ) : a.top !== 'knit' ? (
        <path d="M24 47L32 58L40 47" fill="#fff5e5" />
      ) : (
        <path d="M26 48Q32 52 38 48" stroke="#fff5df" strokeWidth="3" fill="none" />
      )}
      <g transform={'translate(32 0) scale(' + width + ' 1) translate(-32 0)'}>
        {[-1, 1].map((s) => {
          const ear = shapeOf('ear', s, a.sculpt)
          return (
            <g key={s} transform={pose(ear, 32 + s * 18, 34)}>
              <ellipse cx={32 + s * 18} cy="34" rx={4 + ear.shape * 0.9} ry="4" fill={skin} />
              {a.earrings !== 'none' && (
                <circle
                  cx={32 + s * 19.5}
                  cy="38"
                  r={a.earrings === 'pearl' ? 2.3 : 1.6}
                  fill={a.earrings === 'pearl' ? '#fff9eb' : '#eaa848'}
                />
              )}
            </g>
          )
        })}
        <rect
          x={a.face === 'oval' ? 16 : 14}
          y="15"
          width={a.face === 'oval' ? 32 : 36}
          height={34 + (a.contour?.length ?? 0) * 0.021}
          rx={a.face === 'square' ? 10 : 17}
          fill={skin}
        />
        <path d="M12 35 Q10 8 32 9 Q54 8 52 35 Q49 20 32 20Q16 20 12 35" fill={hair} />
        {long && (
          <path
            d={
              a.hair === 'long'
                ? 'M11 23Q9 46 14 55L19 49L16 24M53 23Q55 46 50 55L45 49L48 24'
                : 'M11 24L10 43L18 44L17 23M53 24L54 43L46 44L47 23'
            }
            fill={hair}
          />
        )}
        {a.fringe !== 'none' && (
          <path
            fill={hair}
            d={
              a.fringe === 'straight'
                ? 'M13 26Q15 9 32 10T51 26H38L37 23L36 26Z'
                : a.fringe === 'split'
                  ? 'M12 29Q10 9 32 9T52 29Q39 26 32 18Q25 26 12 29'
                  : 'M12 30Q10 9 32 9T52 30Q45 26 42 20Q36 26 26 25L29 21Q25 25 12 30'
            }
          />
        )}
        {a.hair === 'curly' &&
          Array.from({ length: 9 }, (_, i) => (
            <circle
              key={i}
              cx={32 + Math.sin(i * 0.41 - 1.64) * 17}
              cy={27 - Math.cos(i * 0.41 - 1.64) * 13}
              r="5.5"
              fill={hair}
            />
          ))}
        {[-1, 1].map((s) => {
          const eye = shapeOf('eye', s, a.sculpt),
            brow = shapeOf('brow', s, a.sculpt)
          const rx = a.eyes === 'round' ? 2.45 : 2.1,
            ry = a.eyes === 'round' ? 2.5 : 3.1
          return (
            <g key={s} transform={'translate(' + (32 + s * 7) + ' 34)'}>
              <g transform={pose(brow, 0, -5)}>
                <path
                  d={`M-2.8 -5Q0 ${(a.brows === 'arc' ? -7 : a.brows === 'tilt' ? -6 : -5) - 2.4 * brow.shape} 2.8 ${a.brows === 'tilt' ? -7 : -5}`}
                  transform={'scale(' + s + ' 1)'}
                  stroke={hair}
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
              <ellipse
                cx={s * 4.2}
                cy="3.4"
                rx="3"
                ry="1.7"
                fill="#e96f58"
                opacity={a.contour?.refined ? 0.24 : 0.55}
              />
              <g transform={pose(eye, 0, 0)}>
                {happy ? (
                  <path
                    d={`M-2.1 1Q0 ${-3 - 2 * eye.shape} 2.1 1`}
                    fill="none"
                    stroke={a.iris}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                ) : (
                  <>
                    {a.contour?.refined && <ellipse rx="3.3" ry="2.55" fill="#fff3dd" />}
                    <path
                      d={`M0 ${-ry} C${rx * 1.33} ${-ry - eye.shape} ${rx * 1.33} ${ry - eye.shape} 0 ${ry} C${-rx * 1.33} ${ry - eye.shape} ${-rx * 1.33} ${-ry - eye.shape} 0 ${-ry}`}
                      fill={a.iris}
                    />
                    <circle cx="-.6" cy="-1" r=".72" fill="white" />
                  </>
                )}
              </g>
              {a.glasses !== 'none' && (
                <rect
                  x="-5.9"
                  y="-5.6"
                  width="11.8"
                  height="11.2"
                  rx={a.glasses === 'square' ? 2.6 : 5.6}
                  stroke="#303337"
                  strokeWidth="1.55"
                  fill="none"
                />
              )}
            </g>
          )
        })}
        {a.glasses !== 'none' && <path d="M30.5 33h3" stroke="#303337" strokeWidth="1.4" />}
        <circle
          transform={pose(nose, 32, 37)}
          cx="32"
          cy={37 - 0.28 * nose.shape}
          r={a.nose === 'button' ? 1.55 : a.nose === 'soft' ? 0.65 : 1}
          fill="#ac5037"
          opacity={0.46 + 0.19 * nose.shape}
        />
        <path
          transform={pose(mouth, 32, 41)}
          d={`M29.5 ${40.5 - mouth.shape * 1.38} Q32 ${40.5 + smile * 2 + mouth.shape * 1.6} 34.5 ${40.5 - mouth.shape * 1.38}${a.mouth === 'laugh' ? 'Z' : ''}`}
          fill={a.mouth === 'laugh' ? '#dd7566' : 'none'}
          stroke="#903d31"
          strokeWidth="1.55"
          strokeLinecap="round"
        />
        {a.headwear === 'cap' && (
          <g fill={accent}>
            <path d="M11 22Q12 4 32 4T53 22" />
            <rect x="9" y="19" width="46" height="5.5" rx="3" />
            <circle cx="32" cy="13" r="3" fill="#fff3ce" />
          </g>
        )}
        {a.headwear === 'headset' && (
          <g fill={accent} stroke="#533d32" strokeWidth="2">
            <path d="M10 33V28C10 0 54 0 54 28V33" fill="none" />
            <rect x="6" y="27" width="8" height="14" rx="4" />
            <rect x="50" y="27" width="8" height="14" rx="4" />
          </g>
        )}
        {a.headwear === 'bow' && (
          <>
            <path d="M32 10Q19 0 21 10T32 10Q45 0 43 10T32 10" fill={accent} />
            <circle cx="32" cy="10" r="3" fill={accent} />
          </>
        )}
      </g>
    </svg>
  )
}
