import { useState, useEffect, useRef } from 'react'
import { Moon, Sun, Sunset, Clock3, ChevronDown, Check } from 'lucide-react'
import { periods, type Mode, type Period } from '../application/studio'
const icons = { auto: Clock3, day: Sun, sunset: Sunset, night: Moon }
export function LightPicker({
  mode,
  period,
  date,
  time,
  select,
}: {
  mode: Mode
  period: Period
  date: Date
  time: string
  select: (mode: Mode) => void
}) {
  const [open, toggle] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const Icon = icons[period]
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) toggle(false)
    }
    function close(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        toggle(false)
        ref.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <div className="lights" ref={ref}>
      <button
        className="weather"
        type="button"
        aria-label="办公室光照"
        title={'办公室光照 · ' + periods[mode]}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <Icon size={20} />
        <b>{time}</b>
        <span>周{'日一二三四五六'[date.getDay()]}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="light-picker glass" role="group" aria-label="选择光照">
          <h3>办公室光照</h3>
          {(Object.keys(periods) as Mode[]).map((k) => {
            const Item = icons[k]
            return (
              <button
                key={k}
                type="button"
                aria-pressed={mode === k}
                onClick={() => {
                  select(k)
                  toggle(false)
                }}
              >
                <Item />
                {periods[k]}
                {mode === k && <Check />}
              </button>
            )
          })}
          <small>只调整场景，不改变工作时间。</small>
        </div>
      )}
    </div>
  )
}
