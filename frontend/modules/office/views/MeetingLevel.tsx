import { useEffect, useRef, useState, type PointerEvent as DragEvent, type RefObject } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, House, MessagesSquare, Plus, UsersRound, X } from 'lucide-react'
import type { Company } from '../../../../shared/domain/office/model'
import {
  clearDiscussion, deleteRoom, designRoom, joinRoom, leaveRoom, projectRooms, roomCapacity,
  roomColors, roomLayouts, roomLimit, type ProjectRoom, type RoomDesign,
} from '../../../../shared/domain/office/projectRooms'
import type { ModuleProps } from '../../platform/application/workspace'
import type { RoomSession } from '../application/roomDiscussion'
import type { office } from '../application/office'
import Avatar from './Avatar'
import { RoomChat } from './RoomChat'
import { RoomProject } from './RoomProject'

type Props = Pick<ModuleProps, 'c' | 'mutate'> & {
  roomSession: RoomSession
  world: RefObject<ReturnType<typeof office> | null>
  showProjectBudget: (id: string) => void
  switchLevel: (meetings: boolean) => void
  openFile: (id: string) => void
  blocked: boolean
}
type Tab = '群聊' | '项目' | '布置'
const tabs: Tab[] = ['群聊', '项目', '布置']
const pageSize = 4

function Panorama({ room, world, c }: { room: ProjectRoom; c: Company; world: Props['world'] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const people = room.members.map(id => c.staff.find(s => s.id === id))
  const key = JSON.stringify([room.id, room.board, room.plants, room.layout, room.color,
    people.map(p => [p?.id, p?.look, p?.appearance])])
  useEffect(() => {
    const canvas = ref.current
    if (canvas) world.current?.paintRoom(canvas, c, room)
  }, [key, world])
  return <canvas aria-hidden="true" ref={ref} className="meeting-picture" />
}

function RoomDesignEditor({ room, creating, mutate, done, preview }: {
  room: ProjectRoom; creating: boolean; mutate: Props['mutate']
  done: (id: string) => void; preview: (next: RoomDesign) => void
}) {
  const [ask, confirm] = useState<'remove' | 'clear'>()
  return <form className="room-form" onSubmit={e => {
    e.preventDefault()
    let id = ''
    if (mutate(team => { id = designRoom(team, creating ? '' : room.id, room) })) done(id)
  }}>
    <label>会议室名称<input required aria-label="会议室名称" maxLength={24} value={room.name}
      onChange={e => preview({ ...room, name: e.target.value })} /></label>
    <fieldset>
      <legend>桌椅布局</legend>
      {(Object.keys(roomLayouts) as RoomDesign['layout'][]).map(layout =>
        <button type="button" key={layout} aria-pressed={room.layout === layout}
          onClick={() => preview({ ...room, layout })}>{roomLayouts[layout]}</button>)}
    </fieldset>
    <fieldset>
      <legend>房间配色</legend>
      {(Object.keys(roomColors) as RoomDesign['color'][]).map(color =>
        <button key={color} type="button" aria-pressed={room.color === color}
          onClick={() => preview({ ...room, color })}><i data-tone={color} />{roomColors[color]}</button>)}
    </fieldset>
    <div className="room-line">
      <label><input type="checkbox" checked={room.plants}
        onChange={() => preview({ ...room, plants: !room.plants })} />绿植</label>
      <label><input type="checkbox" checked={room.board}
        onChange={() => preview({ ...room, board: !room.board })} />白板</label>
    </div>
    <button className="primary" disabled={!room.name.trim()}>{creating ? '创建会议室' : '保存布置'}</button>
    {!creating && (!ask ? <div className="room-line">
      {!!room.posts.length && <button type="button" className="link" onClick={() => confirm('clear')}>清空讨论</button>}
      <button type="button" className="link" onClick={() => confirm('remove')}>删除会议室</button>
    </div> : <div>
      <p>将永久删除{ask === 'clear' ? '本室聊天记录' : '本室和群聊记录'}，保留员工、项目和交付物。</p>
      <div className="room-line">
        <button type="button" onClick={() => confirm(undefined)}>取消</button>
        <button type="button" onClick={() => {
          if (mutate(team => (ask === 'clear' ? clearDiscussion : deleteRoom)(team, room.id, room.revision)))
            done(ask === 'clear' ? room.id : '')
        }}>{ask === 'clear' ? '确认清空' : '确认删除'}</button>
      </div>
    </div>)}
  </form>
}

function newRoom(rooms: readonly ProjectRoom[]): ProjectRoom {
  let n = rooms.length + 1
  while (rooms.some(r => r.name === '会议室 ' + n)) n++
  return { id: '', name: '会议室 ' + n, layout: 'table', color: 'mint', plants: true, board: true,
    members: [], project: '', posts: [], revision: 0, sharedFrom: 0 }
}
function roomAt(x: number, y: number) {
  return document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-project-room]')?.dataset.projectRoom
}

export function MeetingLevel({
  c, mutate, roomSession, openFile, showProjectBudget, world, switchLevel, blocked,
}: Props) {
  const rooms = projectRooms(c)
  const [selected, select] = useState('')
  const [tab, show] = useState<Tab>('群聊')
  const [design, preview] = useState<RoomDesign>()
  const [creating, create] = useState(false)
  const [page, turn] = useState(0)
  const pages = Math.max(1, Math.ceil(rooms.length / pageSize))
  const current = Math.min(page, pages - 1)
  const [employee, choose] = useState('')
  const [hover, highlight] = useState('')
  const [drafts, edit] = useState(new Map<string, string>())
  const ghost = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: string; pointer: number; x: number; y: number; moved: boolean } | null>(null)
  const room = creating ? newRoom(rooms) : rooms.find(r => r.id === selected)
  const shown = room && design ? { ...room, name: design.name, layout: design.layout,
    color: design.color, board: design.board, plants: design.plants } : room
  const visible = shown ? [shown] : rooms.slice(current * pageSize, (current + 1) * pageSize)
  const staff = c.staff.filter(s => !c.m17?.suspended.includes(s.id))
  const picked = staff.find(s => s.id === employee)
  function reset() {
    drag.current = null
    if (ghost.current) ghost.current.hidden = true
    highlight('')
    choose('')
  }
  function open(id: string) {
    reset()
    create(false)
    preview(undefined)
    select(id)
    show('群聊')
    const index = rooms.findIndex(r => r.id === id)
    if (index >= 0) turn(Math.floor(index / pageSize))
    else if (id) turn(Math.floor(rooms.length / pageSize))
  }
  function add(id: string, who: string) {
    mutate(team => joinRoom(team, id, who), '已加入项目组')
    reset()
  }
  useEffect(() => { if (blocked) reset() }, [blocked])
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || blocked || e.defaultPrevented) return
      e.preventDefault()
      if (drag.current || employee) reset()
      else if (room) open('')
      else switchLevel(false)
    }
    function hidden() { if (document.hidden) reset() }
    window.addEventListener('blur', reset)
    window.addEventListener('keydown', escape)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('blur', reset)
      window.removeEventListener('keydown', escape)
      document.removeEventListener('visibilitychange', hidden)
    }
  })
  function start(e: DragEvent<HTMLButtonElement>, id: string) {
    if (blocked || e.button !== 0 || e.isPrimary === false || drag.current) return
    drag.current = { id, pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  function move(e: DragEvent) {
    const d = drag.current
    if (blocked || !d || d.pointer !== e.pointerId) return
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return
    d.moved = true
    choose(d.id)
    const target = roomAt(e.clientX, e.clientY)
    highlight(target ?? '')
    if (ghost.current) {
      ghost.current.hidden = false
      ghost.current.style.transform = 'translate(' + (e.clientX + 10) + 'px,' + (e.clientY - 46) + 'px)'
    }
  }
  function finish(e: DragEvent) {
    const d = drag.current
    if (blocked || !d || d.pointer !== e.pointerId) return
    move(e)
    const target = roomAt(e.clientX, e.clientY)
    reset()
    if (d.moved && target) add(target, d.id)
    else if (!d.moved) choose(employee === d.id ? '' : d.id)
  }
  return <section className="meeting-level" aria-label="会议室层">
    <div className="meeting-tools">
      <div className="glass">
        <button onClick={() => switchLevel(false)}><House size={16} />大厅</button>
        <button onClick={() => open('')} aria-label="会议室层总览" aria-pressed={!room}>
          {room ? <ArrowLeft size={16} /> : <MessagesSquare size={16} />}会议室层
          <small>{rooms.length}</small>
        </button>
      </div>
      {!room && pages > 1 && <div className="glass">
        <button aria-label="上一组会议室" disabled={!current} onClick={() => turn(current - 1)}><ChevronLeft /></button>
        {current + 1} / {pages}
        <button aria-label="下一组会议室" disabled={current + 1 >= pages} onClick={() => turn(current + 1)}><ChevronRight /></button>
      </div>}
      {!room && rooms.length < roomLimit && <button className="primary" onClick={() => {
        reset()
        create(true)
        show('布置')
      }}><Plus size={16} />添加会议室</button>}
    </div>
    <div className={'meeting-spread' + (room ? ' opened' : '')} data-count={visible.length}>
      {!visible.length && <p className="room-empty">添加一间会议室，就可以邀请员工组队。</p>}
      {visible.map(r => {
        const project = c.goalProjects?.find(p => p.id === r.project)
        const has = r.members.includes(employee)
        const full = r.members.length >= roomCapacity
        return <button type="button" className="meeting-suite" key={r.id}
          data-project-room={r.id || undefined} data-tone={r.color}
          data-available={!!employee && !has && !full || undefined}
          data-receiving={hover === r.id && !!r.id || undefined}
          aria-label={creating ? '布置预览' : employee ? '邀请' + picked?.name + '加入' + r.name : '进入' + r.name}
          onClick={() => {
            if (creating) return
            if (employee && (has || full)) return
            if (employee) add(r.id, employee)
            else if (!room) open(r.id)
          }}>
          <Panorama {...{ world, c }} room={r} />
          <span className="room-plate"><b>{r.name || '未命名'}</b>
            <small><UsersRound size={13} />{r.members.length}/{roomCapacity}</small></span>
          <span className="room-description">
            {employee ? has ? '已加入' : full ? '座位已满' : '加入项目组' :
              project?.title || r.members.map(id => c.staff.find(s => s.id === id)?.name).join(' · ') ||
              (creating ? roomLayouts[r.layout] : '拖入员工组队')}
          </span>
        </button>
      })}
      {room && shown && <section className="meeting-bubble glass" key={room.id} aria-label="会议室小窗">
        <div className="room-line">
          <h3>{creating ? '添加会议室' : room.name}</h3>
          <button className="icon" aria-label="返回会议室层" onClick={() => open('')}><X size={17} /></button>
        </div>
        {!creating && <>
          <div className="room-people">
            {room.members.map(id => {
              const p = staff.find(s => s.id === id)
              return p && <button key={id} title="移出项目组" aria-label={'移出' + p.name}
                onClick={() => mutate(team => leaveRoom(team, room.id, id))}>
                <Avatar look={p.look} appearance={p.appearance} size={23} />{p.name}<X size={11} />
              </button>
            })}
          </div>
          <div className="room-tabs">
            {tabs.map(t => <button key={t} aria-pressed={tab === t} onClick={() => {
              preview(undefined)
              show(t)
            }}>{t}</button>)}
          </div>
        </>}
        {!creating && <RoomChat {...{ c, room, roomSession, mutate }} visible={tab === '群聊'}
          draft={drafts.get(room.id) ?? ''} edit={text => edit(before => new Map(before).set(room.id, text))} />}
        {tab === '项目' && <RoomProject {...{ c, room, mutate, openFile }}
          openBudget={() => showProjectBudget(room.project)} />}
        {tab === '布置' && <RoomDesignEditor room={shown} {...{ creating, mutate, preview }} done={open} />}
      </section>}
    </div>
    {!creating && <div className="meeting-roster glass" aria-label="邀请员工">
      <strong>{picked ? '选择会议室' : '拖入组队'}</strong>
      <div>{staff.map(p => <button key={p.id} aria-label={'选择员工' + p.name}
        aria-pressed={p.id === employee} onPointerDown={e => start(e, p.id)}
        onPointerMove={move} onPointerUp={finish} onPointerCancel={reset}
        onLostPointerCapture={() => { if (drag.current) reset() }}
        onClick={e => { if (!e.detail) choose(employee === p.id ? '' : p.id) }}>
        <Avatar look={p.look} appearance={p.appearance} size={30} />{p.name}
      </button>)}</div>
    </div>}
    <div className="office-ghost" ref={ghost} hidden>{picked?.name}</div>
  </section>
}
