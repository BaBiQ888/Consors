import type { Area } from '../../../../shared/domain/office/layout'
import { useState, useRef, useEffect } from 'react'
import {
  Armchair,
  BookOpen,
  BriefcaseBusiness,
  ChevronDown,
  Coffee,
  Footprints,
  LayoutGrid,
  Map as FloorMap,
  MessagesSquare,
  PawPrint,
  Droplets,
  X,
} from 'lucide-react'
import {
  rooms,
  visits,
  activities,
  type Room,
  type Visit,
} from '../../../../shared/domain/office/rooms'

const icons = {
  all: LayoutGrid,
  desks: Armchair,
  meeting: MessagesSquare,
  tea: Coffee,
  ceo: BriefcaseBusiness,
  wash: Droplets,
  lounge: BookOpen,
  pets: PawPrint,
}

export function FloorGuide({
  room,
  areas,
  areaId,
  view,
  visit,
  meeting,
  live,
  expand,
  floors,
  inStudio,
  switchStudio,
  demoPhase,
  rehearse,
}: {
  inStudio: boolean
  switchStudio: () => void
  demoPhase: string
  rehearse: () => void
  room: Room
  areas: Area[]
  areaId: string
  view: (key: Room, area?: string) => void
  visit: (kind: Visit) => void
  meeting: () => void
  live: boolean
  expand: () => void
  floors: number
}) {
  const [open, toggle] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  function close() {
    toggle(false)
    ref.current?.querySelector('button')?.focus()
  }
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) toggle(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  const area = areas.find((a) => a.id === areaId)
  const Icon = room === 'all' ? FloorMap : icons[room]
  return (
    <div className="floor-guide" ref={ref}>
      <div className="floor-switch glass">
        <button
          type="button"
          aria-label="楼层导览"
          title="楼层导览"
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          <Icon size={16} />
          <span>{area?.name ?? (room === 'all' ? '楼层导览' : rooms[room].name)}</span>
          <ChevronDown size={14} />
        </button>
        <button
          type="button"
          aria-pressed={inStudio}
          title="小满样板间 · 固定陈设，最多六人"
          onClick={() => {
            close()
            switchStudio()
          }}
        >
          {inStudio ? '返回办公室' : '小满样板间'}
        </button>
        {inStudio && (
          <button
            type="button"
            className="preview-motion"
            title="只播放动作，不运行任务或调用模型"
            onClick={() => {
              close()
              rehearse()
            }}
          >
            <Footprints size={15} />
            {demoPhase ? '停止演示 · ' + demoPhase : '动作演示'}
          </button>
        )}
        {(area || room !== 'all') && (
          <button
            aria-label="返回全层"
            title="返回全层"
            onClick={() => {
              view('all')
              close()
            }}
          >
            <X size={14} />
          </button>
        )}
      </div>
      {open && (
        <div className="floor-menu glass" role="group" aria-label="选择房间和活动">
          <div className="line">
            <h3>楼层导览</h3>
            <button
              className="link"
              onClick={() => {
                close()
                view('meeting')
                meeting()
              }}
            >
              {live ? '回到会议' : '发起选题会'}
            </button>
          </div>
          {inStudio && <small>小满样板间 · 座位按当前团队展示，布置时返回原办公室。</small>}
          <div className="room-grid">
            {(Object.keys(rooms) as Room[]).map((key) => {
              const Item = icons[key]
              return (
                <button
                  key={key}
                  aria-pressed={!area && room === key}
                  onClick={() => {
                    view(key)
                    close()
                  }}
                >
                  <Item size={16} />
                  {inStudio && key === 'wash'
                    ? '水槽'
                    : inStudio && key === 'lounge'
                      ? '休息区'
                      : rooms[key].name}
                </button>
              )
            })}
            {areas.map((a) => (
              <button
                key={a.id}
                title={a.dept || a.name}
                aria-pressed={a.id === areaId}
                onClick={() => {
                  view('all', a.id)
                  close()
                }}
              >
                <BriefcaseBusiness size={16} />
                <span>{a.name}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="ws-floors"
            onClick={() => {
              close()
              expand()
            }}
          >
            <FloorMap size={16} />共 {floors} 层 · 管理楼层与装修
          </button>
          <h3>
            <Footprints size={16} />
            办公室日常
          </h3>
          <small>只邀请空闲员工，不调用模型。</small>
          <div className="room-grid outings">
            {activities.map((kind) => (
              <button
                key={kind}
                onClick={() => {
                  visit(kind)
                  close()
                }}
              >
                {visits[kind].action}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
