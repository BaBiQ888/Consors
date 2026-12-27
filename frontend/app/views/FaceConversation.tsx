import { useLayoutEffect, useRef } from 'react'
import { MessageCircle, Monitor, X } from 'lucide-react'
import { StaffChat } from '../../modules/employees/views/StaffChat'
import type { ShellState } from '../hooks/useShell'

// Chat is a second view onto the same staff thread. No microphone, model,
// quotation or work order is started by walking up to a seat.
export function FaceConversation({ state }: { state: ShellState }) {
  const { patrol, c, interaction, world } = state
  const person = c.staff.find(s => s.id === patrol.talking)!
  const chat = state.staffChat(person)
  const desk = patrol.feed.screens.get(person.id)
  const result = patrol.topic ?? desk?.result
  const file = patrol.topic ?? desk?.active ?? desk?.result
  const panel = useRef<HTMLDialogElement>(null)
  const waiting = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const node = panel.current!
    node.showModal()
    if (matchMedia('(pointer:fine)').matches) node.querySelector('textarea')?.focus({ preventScroll: true })
    return () => node.close()
  }, [])
  useLayoutEffect(() => {
    const last = chat.log.at(-1)
    if (waiting.current && !chat.pending && last?.message === waiting.current && !chat.problem)
      world.current?.answer(person.id, last.reply)
    waiting.current = chat.pending?.message
  }, [chat.pending, chat.log, person.id, world])
  function draft(message: string) {
    if (chat.text || chat.pending) return
    chat.edit(message.slice(0, 1100))
    panel.current?.querySelector('textarea')?.focus({ preventScroll: true })
  }
  const end = () => patrol.speak('')
  return <dialog className="face-conversation" aria-label={'和' + person.name + '面对面交流'}
    ref={panel} onCancel={ev => { ev.preventDefault(); end() }}
    onKeyDown={ev => {
      if (ev.key !== 'Escape' || ev.nativeEvent.isComposing || ev.defaultPrevented) return
      ev.preventDefault()
      end()
    }}>
    <div className="desk-head">
      <MessageCircle size={20} /><strong>{person.name}</strong><small>{person.role}</small>
      <button className="icon" title="查看电脑" aria-label="查看对方电脑"
        onClick={() => patrol.inspectDesk(person.id)}><Monitor /></button>
      <button className="icon" aria-label="结束面对面交流" title="继续巡视 (Esc)" onClick={end}><X /></button>
    </div>
    <div className="face-body">
      <div className="face-context">
        <small>{patrol.topic ? '正在讨论的交稿' : desk?.active ? '当前工作' : file ? '最近交稿' : '在岗情况'} · {file?.step ?? state.status(person.id)}</small>
        {file && <strong>{file.title}</strong>}
        {patrol.feed.error && <small>后台未连接，仅显示本地记录</small>}
        {!chat.text && !chat.pending && <div>
          <button type="button" onClick={() => draft(file
            ? '关于《' + file.title + '》，当前记录为“' + file.step + '”。请根据已确认的信息说明进度、困难和下一步。'
            : '你手头有哪些已确认的工作？有需要我协助的地方吗？')}>起草进度询问</button>
          {result && <button type="button" onClick={() => draft('关于《' + result.title +
            '》（' + result.step + '），我有一条修改建议，想先和你讨论一下。')}>起草修改建议</button>}
        </div>}
      </div>
      {interaction.active(person.id) ? <StaffChat inScene
        chat={chat} name={person.name} budget={state.showBudget}
        settings={() => interaction.choose(person.id, 'settings')} models={() => state.operate(33)}
        assign={interaction.draft(person.id).goal ? undefined : goal => {
          interaction.edit(person.id, { ...interaction.draft(person.id), goal })
          patrol.togglePatrol()
          interaction.choose(person.id, 'task')
        }}
      /> : <p>员工当前不在岗。</p>}
    </div>
  </dialog>
}
