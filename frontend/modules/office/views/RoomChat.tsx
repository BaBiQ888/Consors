import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Send, Square } from 'lucide-react'
import type { ProjectRoom } from '../../../../shared/domain/office/projectRooms'
import type { ModuleProps } from '../../platform/application/workspace'
import { discuss, roomSpeakers, type RoomSession } from '../application/roomDiscussion'

type Props = Pick<ModuleProps, 'c' | 'mutate'> & {
  room: ProjectRoom
  roomSession: RoomSession
  visible: boolean
  draft: string
  edit: (value: string) => void
}

export function RoomChat({ c, room, roomSession, mutate, visible, draft, edit }: Props) {
  const [audience, select] = useState('')
  const [speaking, setSpeaking] = useState('')
  const [error, report] = useState('')
  const history = useRef<HTMLDivElement>(null)
  const pending = useRef<AbortController | null>(null)
  const people = roomSpeakers(c, room)
  const invited = people.filter(p => audience === 'all' || p.id === audience)
  const everyone = people.length > 0 && people.length === room.members.length
  const canSend = !audience || (audience === 'all' ? everyone : invited.length === 1)
  useLayoutEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight
  }, [visible, room.posts.length])
  const group = JSON.stringify([room.id, room.project, room.members])
  useEffect(() => {
    select('')
    report('')
    return () => pending.current?.abort()
  }, [group])
  async function send() {
    if (!draft.trim() || pending.current || !room.members.length || !canSend) return
    const request = new AbortController()
    pending.current = request
    report('')
    try {
      await discuss(c, room, draft, audience, roomSession(request.signal), mutate,
        request.signal, setSpeaking, () => edit(''))
    } catch (err) {
      if (!request.signal.aborted) report((err as Error).message)
    } finally {
      pending.current = null
      setSpeaking('')
    }
  }
  if (!visible) return null
  return <div className="room-chat">
    <div ref={history} className="room-thread" role="log" aria-label={room.name + '群聊'}>
      {!room.posts.length && <p className="room-empty">{room.members.length
        ? '说说这次项目要一起完成什么。' : '把下方员工拖进来，开始组队。'}</p>}
      {room.posts.map((post, index) => <div key={index} className={post.by ? 'room-message' : 'room-message mine'}>
        <small>{post.name} · {new Date(post.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</small>
        <p>{post.text}</p>
      </div>)}
    </div>
    {!!room.members.length && <form onSubmit={e => { e.preventDefault(); void send() }}>
      <textarea aria-label="会议室消息" rows={2} maxLength={1200} value={draft} disabled={!!speaking}
        placeholder="发给项目组…" onChange={e => edit(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void send()
          }
        }} />
      <div className="room-line">
        <select aria-label="选择回复成员" value={audience} disabled={!!speaking}
          onChange={e => { select(e.target.value); report('') }}>
          <option value="">只留言</option>
          <option value="all" disabled={!everyone}>请全组回复</option>
          {room.members.map(id => <option key={id} value={id} disabled={!people.some(p => p.id === id)}>
            @{c.staff.find(s => s.id === id)?.name}
          </option>)}
        </select>
        {speaking ? <button type="button" onClick={() => pending.current?.abort()}><Square size={13} />停止</button>
          : <button className="primary" disabled={!draft.trim() || !canSend}><Send size={14} />发送</button>}
      </div>
      {speaking ? <small role="status">{speaking} 正在回复…</small>
        : !everyone && !audience ? <small>可留言。请成员回复需要在线、空闲并开启会议发言权限。</small>
        : audience && <small>发送将把项目目标和本组最近的讨论交给所选成员，最多调用 {invited.length} 次。
          {[...new Set(invited.map(s => s.model + ' · ' + s.destination))].join('、')}</small>}
      {error && <p role="alert" className="error">{error}</p>}
    </form>}
  </div>
}
