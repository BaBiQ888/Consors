import type { Appearance } from '../../../../shared/domain/office/appearance'
import { Portrait } from './Portrait'
import { hues } from '../../../../shared/domain/office/model'
export default function Avatar({
  look,
  appearance,
  size = 42,
}: {
  look: number
  appearance?: Appearance
  size?: number
}) {
  if (appearance) return <Portrait value={appearance} size={size} />
  const curly = look === 0 || look === 3,
    cap = look === 1 || look === 5,
    glasses = look === 1 || look === 4
  const hair = ['#603c30', '#412f29', '#302c2b', '#824432', '#493a38', '#50352c'][look],
    shade = hues[look]
  const skin = ['#ffd7a9', '#ffcb96', '#edb388', '#ffcd9e', '#ecb88f', '#ffd0a0'][look]
  return (
    <svg width={size} height={size} viewBox="0 0 56 56" className="portrait" aria-hidden>
      <circle cx="28" cy="28" r="28" fill={shade} opacity=".29" />
      <ellipse cx="28" cy="26" rx="18.5" ry={curly ? 20 : 17} fill={hair} />
      {curly && <circle cx="29" cy="9" r="8" fill={hair} />}
      <path d="M10 56Q11 40 28 40T46 56" fill={shade} />
      <circle cx="12" cy="31" r="4" fill={skin} />
      <circle cx="44" cy="31" r="4" fill={skin} />
      <rect x="12" y="14" width="32" height="31" rx="14.5" fill={skin} />
      <path d="M11 28C9 5 46 4 45 28Q37 25 35 19Q32 23 24 24L26 20Q18 26 11 28" fill={hair} />
      {cap && (
        <>
          <path d="M9 20Q10 5 28 5T47 20" fill={shade} />
          <rect x="12" y="16" width="37" height="6" rx="3" fill={shade} />
          <circle cx="29" cy="12" r="2.3" fill="#fff8e6" />
        </>
      )}
      {[21, 35].map((cx) => (
        <g key={cx}>
          <ellipse cx={cx} cy="31" rx="1.6" ry="2.2" fill="#39271f" />
          <ellipse
            cx={cx + (cx === 21 ? -3 : 3)}
            cy="35"
            rx="3.2"
            ry="1.6"
            fill="#ec8866"
            opacity=".67"
          />
          {glasses && (
            <circle cx={cx} cy="31" r="6" fill="none" stroke="#35342c" strokeWidth="1.7" />
          )}
        </g>
      ))}
      {glasses && <path d="M27 30h2" stroke="#333" strokeWidth="2" />}
      <path
        d="M25 37q3 3.7 6 0"
        fill="none"
        stroke="#a55040"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {(look === 2 || look === 3) && (
        <g fill={shade} stroke="#293c41" strokeWidth="2">
          <path d="M8 32V25C8 1 48 1 48 25V32" fill="none" />
          <rect x="6" y="25" width="7" height="12" rx="3" />
          <rect x="43" y="25" width="7" height="12" rx="3" />
        </g>
      )}
    </svg>
  )
}
