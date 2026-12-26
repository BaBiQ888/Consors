import { Fragment } from 'react'
import { Pin, PinOff } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import { staffLevel } from '../../../../shared/domain/office/expansion'
import type { FloorNavigation } from './floorNavigation'

export function FloorRail({ c, floors }: { c: Company; floors: FloorNavigation }) {
  const { level, locked, select, toggle } = floors
  const levels = ['办公室', ...(c.m21?.floors.map(f => f.name) ?? [])]
  const counts = levels.map(() => 0)
  for (const s of c.staff) counts[staffLevel(c, s.id) - 1]++
  const label = locked ? '取消固定楼层' : '固定当前楼层'
  return (
    <div className="floor-rail glass" role="group" aria-label="办公楼层">
      <button type="button" aria-label={label} title={label} aria-pressed={locked} onClick={toggle}>
        {locked ? <PinOff size={16} /> : <Pin size={16} />}
      </button>
      <div>
        {levels.map((name, i) => {
          const text = (i + 1) + 'F ' + name
          return (
            <Fragment key={i}>
              {i === 0 && <button type="button" data-meeting aria-label="切换到会议室层"
                title="会议室层" aria-pressed={floors.meetings} onClick={floors.showMeetings}>会议</button>}
              <button type="button" data-level={i + 1} aria-pressed={!floors.meetings && level === i + 1}
                aria-label={'切换到 ' + text} title={text + ' · ' + counts[i] + ' 人'}
                onClick={() => select(i + 1)}>
                {i + 1}F
              </button>
            </Fragment>
          )
        }).reverse()}
      </div>
    </div>
  )
}
