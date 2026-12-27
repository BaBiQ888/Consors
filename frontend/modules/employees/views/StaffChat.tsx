import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, CircleStop, Settings2, Trash2 } from 'lucide-react'
import type { StaffChat as Conversation } from '../hooks/useStaffChat'
import { EntryContext, type EntryItem } from '../hooks/entryClient'
import { AttentionContext, listenForWork } from '../hooks/useWorkStatus'
import { deliveryTitle } from '../application/deliveryTitle'
import { VoiceBar } from '../../office/views/VoiceBar'
import { download } from './DeliveryReader'

function useRecentDrafts(chat: Conversation) {
  const [items, set] = useState<EntryItem[]>([])
  const [index, select] = useState(0)
  const [quoted, quote] = useState(false)
  const [error, warn] = useState('')
  const [attempt, refresh] = useState(0)
  const [busy, saving] = useState(false)
  const flight = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!chat.canRead) return
    return listenForWork(chat.company, () => refresh((n) => n + 1))
  }, [chat.company, chat.canRead])
  useLayoutEffect(() => {
    set([])
    select(0)
    quote(false)
    saving(false)
    warn('')
    if (!chat.canRead) return
    const ctrl = new AbortController()
    void chat.deliveries(ctrl.signal).then((rows) => {
      if (!ctrl.signal.aborted) set(rows)
    }).catch(() => {
      if (!ctrl.signal.aborted) warn('近期交稿暂时无法读取。')
    })
    return () => {
      ctrl.abort()
      flight.current?.abort()
      flight.current = null
    }
  }, [chat.actor, chat.owner, chat.canRead, attempt])

  // A reply can arrive while the chat is already open. Never change a selected
  // quotation in place. The send/download paths revalidate the exact version.
  const arrived = useContext(AttentionContext)?.page?.items.find((row) =>
    row.owner === chat.owner && row.id === row.root && row.origin?.kind === 'private' &&
    row.origin.id === chat.owner && row.state === 'done',
  )?.id
  const newest = useRef(arrived)
  useEffect(() => {
    if (newest.current === arrived || quoted || busy || chat.pending) return
    newest.current = arrived
    if (arrived && !items.some((item) => item.id === arrived)) refresh((n) => n + 1)
  }, [arrived, busy, quoted, chat.pending, items])
  const current = items[index]
  async function save(title: string) {
    if (flight.current || !current) return
    const ctrl = new AbortController()
    flight.current = ctrl
    saving(true)
    try {
      const [verified] = await chat.deliveries(ctrl.signal, current)
      ctrl.signal.throwIfAborted()
      download({ title }, verified.result)
    } catch {
      if (!ctrl.signal.aborted) {
        quote(false)
        warn('无法核对最新交稿，刷新后再下载。')
      }
    } finally {
      if (!ctrl.signal.aborted) {
        saving(false)
        flight.current = null
      }
    }
  }
  return {
    items, current, quoted, quote, select, save, busy, error,
    reload: () => refresh((n) => n + 1),
  }
}

export function StaffChat({
  name,
  chat,
  budget,
  settings,
  models,
  assign,
  inScene,
}: {
  inScene?: boolean
  name: string
  chat: Conversation
  budget: () => void
  settings: () => void
  models: () => void
  assign?: (goal: string) => void
}) {
  const { log, pending, unavailable, model } = chat
  const thread = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const { openWork } = useContext(EntryContext)
  const drafts = useRecentDrafts(chat)
  const { current, quoted } = drafts
  const title = current && deliveryTitle(name, current.result, current.updated)
  useEffect(() => {
    void chat.restore()
  }, [chat.actor, chat.owner])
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
    if (canSend) {
      void chat.send(quoted ? current : undefined)
      drafts.quote(false)
    }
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
            {row.quoted && <small>本次引用了交稿 · 不带入后续消息</small>}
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
      {drafts.error ? (
        <div className="staff-chat-note" role="status">
          {drafts.error}
          <button type="button" className="link" onClick={drafts.reload}>刷新交稿</button>
        </div>
      ) : current && (
        <details className="staff-chat-drafts">
          <summary>近期交稿 · {title}</summary>
          {drafts.items.length > 1 && (
            <select
              aria-label="选择近期交稿"
              value={current.id}
              disabled={drafts.busy}
              onChange={(ev) => {
                drafts.quote(false)
                drafts.select(ev.target.selectedIndex)
              }}
            >
              {drafts.items.map((row, i) => (
                <option key={row.id} value={row.id}>
                  {i + 1} · {deliveryTitle(name, row.result, row.updated)}
                </option>
              ))}
            </select>
          )}
          <div className="staff-draft-body">{current.result}</div>
          <div className="staff-chat-tools">
            {openWork && (
              <button type="button" className="link" onClick={() => openWork(current.id)}>
                {current.review ? '已验收' : '待验收'} · 查看工作单
              </button>
            )}
            <button
              type="button" className="link" disabled={drafts.busy}
              onClick={() => void drafts.save(title)}
            >
              下载 Markdown
            </button>
            <button type="button" className="link" disabled={drafts.busy} onClick={drafts.reload}>
              刷新交稿
            </button>
            <button
              type="button" className="link"
              disabled={!!pending || quoted || !!unavailable}
              onClick={() => {
                drafts.quote(true)
                input.current?.focus()
              }}
            >
              引用这份稿
            </button>
          </div>
        </details>
      )}
      {quoted && (
        <div className="staff-chat-note" role="status">
          <span>仅本次发送交稿全文 · {title}</span>
          <button type="button" className="link" onClick={() => drafts.quote(false)}>取消引用</button>
        </div>
      )}
      <VoiceBar
        inScene={inScene}
        key={JSON.stringify([chat.company, chat.owner, chat.actor])}
        company={chat.company}
        person={chat.person}
        listeners={[chat.owner]}
        limit={1200}
        canSubmit={!unavailable && !pending && !quoted && !chat.text.trim()}
        draft={(text) => {
          if (chat.text.trim() || pending) return false
          chat.edit(text)
          input.current?.focus()
          return true
        }}
        submit={async (text, signal) => {
          if (pending || unavailable || quoted || chat.text.trim() || signal.aborted) throw Error()
          chat.edit(text)
          return (await chat.send(undefined, signal)) || undefined
        }}
      />
      <div className="staff-compose">
        <textarea
          ref={input}
          id={chat.manager ? 'manager-message' : 'employee-message'}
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
        <small className="staff-chat-note">发送可能产生模型费用。</small>
      )}
      {chat.temporary && <small role="status">浏览器存储不可用，聊天记录可能无法保存或清除。</small>}
      {assign && !pending && !quoted && chat.text.trim() && (
        <button type="button" className="link" onClick={() => assign(chat.text.trim())}>
          用这段话起草任务
        </button>
      )}
      <div className="staff-chat-tools">
        <details>
          <summary>
            <Settings2 size={13} /> 聊天设置{chat.retained && ' · 已保留'}
          </summary>
          <label className="staff-chat-note staff-chat-retain">
            <input type="checkbox" aria-label="在此浏览器保留聊天" disabled={!!pending || !chat.scope}
              checked={!!chat.retained} onChange={(e) => chat.keep(e.target.checked)} />
            在此浏览器保留聊天 · 最近 12 组，公共设备请勿开启
          </label>
          <p>
            按 Enter 发送，Shift + Enter
            换行。聊天不派工，不读取便签和文件。普通对话默认仅在此标签页恢复。开启保留会把最近十二组存到本机，重新打开时带入。取消保留会删除本机副本，仅留此页。引用交稿的对话不缓存、不带入下次发送。
          </p>
          {!unavailable && model && (
            <p>
              {chat.manager ? '发送即同意将本条消息、总经理身份和最近六组普通对话交给'
                : '发送即同意将本条消息、主动引用的交稿正文、员工姓名、岗位、工作说明、已确认偏好和最近六组普通对话交给'}{' '}
              {model.model}（{model.destination}）。每次发送只请求一次，停止后仍可能计费。
            </p>
          )}
        </details>
        {(!!log.length || !!chat.retained) && !pending && (
          <button className="link" type="button" onClick={() => {
            drafts.quote(false)
            chat.clear()
          }}>
            <Trash2 size={13} /> {chat.retained ? '清空本机聊天' : '清空本页聊天'}
          </button>
        )}
      </div>
    </section>
  )
}
