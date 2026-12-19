import { BriefcaseBusiness, X } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import { type Task, progress } from '../../../shared/domain/office/model'

export const clock = (t: number) =>
  new Date(t).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
export const states = {
  blocked: '待授权',
  failed: '失败',
  stopped: '已停止',
  doing: '进行中',
  paused: '已暂停',
  review: '待验收',
  done: '已完成',
}
export const taskLabel = (t: Task) =>
  t.state === 'blocked' && t.work?.step === '待补资料' ? '待补资料' : states[t.state]
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    d.querySelector<HTMLElement>('input:not([type=file]):not([type=checkbox]),textarea')?.focus()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="modal-inner">
        <div className="titleline">
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Status({ label }: { label: string }) {
  return (
    <span
      className={
        'status ' +
        (label === '工作中' || label === '进行中'
          ? 'work'
          : label === '待验收'
            ? 'review'
            : label === '已暂停'
              ? 'paused'
              : '')
      }
    >
      <i />
      {label}
    </span>
  )
}
export function meter(t: Task, now: number) {
  const n = Math.floor(progress(t, now) * 100)
  return (
    <div className="meter">
      <div>
        <span style={{ width: n + '%' }} />
      </div>
      <small>{n}%</small>
    </div>
  )
}
export function empty(text: string) {
  return (
    <div className="empty">
      <BriefcaseBusiness size={27} />
      <p>{text}</p>
    </div>
  )
}
