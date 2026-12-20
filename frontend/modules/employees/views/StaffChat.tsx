import { useLayoutEffect, useRef } from 'react'
import { ArrowUp, CircleStop, Info, Trash2 } from 'lucide-react'
import type { StaffChat as Conversation } from '../hooks/useStaffChat'

export function StaffChat({
  name,
  chat,
  budget,
  settings,
  models,
}: {
  name: string
  chat: Conversation
  budget: () => void
  settings: () => void
  models: () => void
}) {
  const { log, pending, unavailable, model } = chat
  const thread = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = thread.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log, pending, chat.problem])
  const action = unavailable?.action
  const hint =
    action === 'budget'
      ? '设置预算'
      : action === 'refresh'
        ? '重新同步'
        : action === 'models'
          ? '模型中心'
          : '员工设置'
  const canSend = !pending && !unavailable && !!chat.text.trim()
  function submit() {
    if (canSend) void chat.send()
    input.current?.focus()
  }
  return (
    <section className="staff-chat" aria-label={'和' + name + '聊天'}>
      <div className="staff-chat-log" role="log" aria-label="聊天消息" ref={thread}>
        {!log.length && !pending && !chat.problem && (
          <p className="staff-chat-empty">
            {unavailable ? '与' + name + '的聊天尚未开始' : '和' + name + '打个招呼吧'}
          </p>
        )}
        {log.map((row, i) => (
          <div className="staff-exchange" key={i}>
            <p className="staff-sent">{row.message}</p>
            <p className="staff-received">{row.reply}</p>
          </div>
        ))}
        {pending && (
          <div className="staff-exchange">
            <p className="staff-sent">{pending.message}</p>
            <p className="staff-received">正在等{name}回复…</p>
            <button type="button" className="link" onClick={chat.stop}>
              <CircleStop size={16} /> 停止
            </button>
          </div>
        )}
        {chat.problem && (
          <p className="staff-chat-error" role="alert">
            {chat.problem}
          </p>
        )}
      </div>
      <div className="staff-compose">
        <textarea
          ref={input}
          id="employee-message"
          aria-label={'给' + name + '发消息'}
          placeholder={pending ? '等待回复…' : '说点什么…'}
          maxLength={1200}
          rows={2}
          value={pending ? '' : chat.text}
          readOnly={!!pending}
          onChange={(ev) => chat.edit(ev.target.value)}
          onKeyDown={(ev) => {
            if (
              ev.key !== 'Enter' ||
              ev.shiftKey ||
              ev.nativeEvent.isComposing ||
              ev.nativeEvent.keyCode === 229 ||
              ev.repeat
            )
              return
            ev.preventDefault()
            submit()
          }}
        />
        <button
          type="button"
          className="staff-send"
          disabled={!canSend}
          onClick={submit}
        >
          <ArrowUp size={16} />
          发送
        </button>
      </div>
      {pending ? null : unavailable ? (
        <div className="staff-chat-note" role="status">
          <span>{unavailable.notice}{chat.text.trim() && !chat.problem ? '，草稿未发送' : ''}</span>
          <button
            type="button"
            className="link"
            onClick={
              action === 'budget'
                ? budget
                : action === 'refresh'
                  ? chat.refresh
                  : action === 'models'
                    ? models
                    : settings
            }
          >
            {hint}
          </button>
        </div>
      ) : (
        <small className="staff-chat-note">发送将使用 {model?.model}，可能产生费用。</small>
      )}
      <div className="staff-chat-tools">
        <details>
          <summary>
            <Info size={13} /> 聊天说明
          </summary>
          <p>
            按 Enter 发送，Shift + Enter
            换行。聊天不派工，不读取便签和文件。清空或刷新页面后，不再带入本页聊天内容。
          </p>
          {!unavailable && model && (
            <p>
              发送即同意将本条消息、员工姓名、岗位、工作说明、已确认偏好和本页最近六组模型对话交给{' '}
              {model.destination}。每次发送只请求一次，停止后仍可能计费。
            </p>
          )}
        </details>
        {!!log.length && !pending && (
          <button className="link" type="button" onClick={chat.clear}>
            <Trash2 size={13} /> 清空本页聊天
          </button>
        )}
      </div>
    </section>
  )
}
