import { ArrowUp, ArrowRight, ArrowDown, ArrowLeft, Minus, Plus } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import { emptyLayout, type Snapshot } from '../../../../shared/domain/office/layout'
import {
  bounds,
  band,
  limit,
  directions,
  sides,
  count,
  resizeFloor,
  type Side,
} from '../../../../shared/domain/office/floor'

const arrows = { north: ArrowUp, east: ArrowRight, south: ArrowDown, west: ArrowLeft }
export function FloorResize({
  c,
  arrange,
  plan = false,
  onChange,
}: {
  c: Company
  arrange: (next: Snapshot, message?: string) => boolean
  plan?: boolean
  onChange?: () => void
}) {
  const p = c.layout ?? emptyLayout,
    b = bounds(p)
  function change(side: Side, delta: 1 | -1) {
    const next = resizeFloor(p, side, delta)
    if (next === p) return
    const size = bounds(next)
    if (
      arrange(
        { items: c.items, layout: next },
        sides[side] +
          '侧已' +
          (delta === 1 ? '扩建' : '收回') +
          band +
          ' 米 · 办公区 ' +
          size.width * size.depth +
          ' m²',
      )
    )
      onChange?.()
  }
  return (
    <section className="floor-resize" aria-label="四向扩建">
      <div className="line">
        <h3>扩建办公区</h3>
        <span>
          {b.width} × {b.depth} m · {b.width * b.depth} m²
        </span>
      </div>
      <div className="floor-sides">
        {directions.map((side) => {
          const n = count(side, p),
            Arrow = arrows[side],
            name = sides[side] + '区'
          const area = (side === 'north' || side === 'south' ? b.width : b.depth) * band
          return (
            <div key={side} className={n ? 'extended' : ''}>
              <button
                disabled={!n}
                title={'收回' + name + ' 6 米'}
                aria-label={plan && side === 'south' && n === 1 ? '收起扩建区' : '收回' + name}
                onClick={() => change(side, -1)}
              >
                <Minus />
              </button>
              <span>
                <Arrow />
                {sides[side]} <small>{n * band}m</small>
              </span>
              <button
                disabled={n >= limit}
                title={'扩建' + name + ' +' + area + ' m²'}
                aria-label={
                  side === 'south' && !n
                    ? plan
                      ? '扩建空地'
                      : '扩建南区 +' + area + ' m²'
                    : '扩建' + name
                }
                onClick={() => change(side, 1)}
              >
                <Plus />
              </button>
            </div>
          )
        })}
      </div>
      <small>每次向外扩 6 米，每侧最多 {limit * band} 米。收回前请腾空。</small>
    </section>
  )
}
