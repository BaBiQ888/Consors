import type { Company } from '../../../../shared/domain/office/model'
import { facilities } from '../../../../shared/domain/office/expansion'
import type { FloorNavigation } from './floorNavigation'
import { count, directions, sides } from '../../../../shared/domain/office/floor'
import type { Area, Layout } from '../../../../shared/domain/office/layout'
import { roomSound } from '../application/showroom/roomSound'
import { hasLocalService } from '../../../infrastructure/transport/http'
import { useState, useRef, useEffect, useSyncExternalStore } from 'react'
import {
  Volume2,
  VolumeX,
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
  enterRooms,
  countHere,
  c,
  inStudio,
  layout,
  concise,
  demoPhase,
  rehearse,
  previewMeeting,
}: {
  inStudio: boolean
  layout?: Layout
  concise?: boolean
  demoPhase: string
  rehearse: () => void
  previewMeeting: () => void
  room: Room
  areas: Area[]
  areaId: string
  view: (key: Room, area?: string) => void
  visit: (kind: Visit) => void
  meeting: () => void
  live: boolean
  expand: () => void
  floors: FloorNavigation
  enterRooms: () => void
  countHere: number
  c: Company
}) {
  const levels = ['办公室', ...(c.m21?.floors.map(f => f.name) ?? [])]
  const floor = c.m21?.floors[floors.level - 2]
  const sound = useSyncExternalStore(roomSound.subscribe, roomSound.read)
  const canSpeak = inStudio && hasLocalService()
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
  const side = directions.find((k) => areaId === '@' + k)
  const zone = areaId === '@main' ? '主办公区' : side ? sides[side] + '区' : ''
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
          <span aria-live="polite">
            {levels.length > 1 && floors.level + 'F · '}
            {area?.name || zone || (room !== 'all' ? rooms[room].name : levels.length > 1 ? levels[floors.level - 1] : '大厅')}
          </span>
          {levels.length > 1 && <small>{countHere} 人</small>}
          <ChevronDown size={14} />
        </button>
        <button type="button" onClick={enterRooms} aria-label="进入会议室层">
          <MessagesSquare size={15} />会议室层
        </button>
        {inStudio && (!concise || demoPhase) && (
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
        {canSpeak && (
          <button
            type="button"
            className="room-audio"
            aria-label="会议与汇报声音"
            aria-pressed={sound.enabled}
            title={
              sound.enabled
                ? '关闭会议与汇报声音'
                : '开启后，在本机合成新发言、汇报和会议演示的语音'
            }
            onClick={() => (sound.enabled ? roomSound.disable() : roomSound.enable())}
          >
            {sound.enabled ? <Volume2 size={16} /> : <VolumeX size={16} />}会议与汇报
          </button>
        )}
        {(area || room !== 'all' || side) && (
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
      {!open && canSpeak && (sound.name || sound.error) && (
        <div className="room-subtitle glass" role="status">
          {sound.name && <b>{sound.name}</b>}
          {sound.error || sound.line}
        </div>
      )}
      {open && (
        <div className="floor-menu glass" role="group" aria-label="选择房间和活动">
          {levels.length > 1 && (
            <>
              <h3>切换楼层</h3>
              <div className="room-grid level-list">
                {levels.map((name, i) => (
                  <button key={i} aria-pressed={floors.level === i + 1}
                    onClick={() => { floors.select(i + 1); close() }}>
                    <b>{i + 1}F</b><span>{name}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {floor ? (
            <div className="room-grid">
              {floor.rooms.map((r, i) => (
                <button key={i} onClick={() => { close(); floors.manage(i) }}>
                  {'ABCD'[i]} · {facilities[r.kind].title}
                </button>
              ))}
            </div>
          ) : (
            <>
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
              <div className="room-grid">
                {inStudio && (
                  <button
                    type="button"
                    aria-pressed={areaId === '@main'}
                    onClick={() => {
                      view('all', '@main')
                      close()
                    }}
                  >
                    <LayoutGrid size={16} />
                    主办公区
                  </button>
                )}
                {directions
                  .filter((k) => count(k, layout) > 0)
                  .map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={areaId === '@' + k}
                      onClick={() => {
                        view('all', '@' + k)
                        close()
                      }}
                    >
                      <LayoutGrid size={16} />
                      {sides[k]}区
                    </button>
                  ))}
                {(Object.keys(rooms) as Room[]).map((key) => {
                  const Item = icons[key]
                  return (
                    <button
                      key={key}
                      aria-pressed={!areaId && room === key}
                      onClick={() => {
                        view(key)
                        close()
                      }}
                    >
                      <Item size={16} />
                      {rooms[key].name}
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
            </>
          )}
          <button
            type="button"
            className="ws-floors"
            onClick={() => {
              close()
              expand()
            }}
          >
            <FloorMap size={16} />共 {levels.length} 层 · 管理楼层与装修
          </button>
          {!floor && (
            <>
              <h3>
                <Footprints size={16} />
                办公室日常
              </h3>
              <small>只邀请空闲员工，不创建任务。</small>
              <div className="room-grid outings">
                {inStudio && !live && !demoPhase && (
                  <button
                    onClick={() => {
                      close()
                      previewMeeting()
                    }}
                  >
                    <MessagesSquare size={15} />
                    会议演示
                  </button>
                )}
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
            </>
          )}
        </div>
      )}
    </div>
  )
}
