import { useLayoutEffect, useReducer, useRef } from 'react'
import type { Company, Staff } from '../../../../shared/domain/office/model'
import { profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import { currentModel, gateway } from '../application/pi'
import { employeeVersion } from '../application/entryActor'
import { modelFor } from '../../platform/application/workspace'
import { remaining, type DutyClient } from '../../platform/application/duty'

type Exchange = { message: string; reply: string }
type Thread = {
  actor: string
  text: string
  log: Exchange[]
  pending?: { message: string; controller: AbortController }
  problem?: string
}
type Context = {
  c: Company
  read: () => Company
  canWrite: () => boolean
  duty: DutyClient | null
  dutyError: string
}
function history(log: Exchange[]) {
  // Only successful replies from this employee can enter the next request.
  const rows: { message: string; reply: string }[] = []
  for (let i = log.length - 1; i >= 0 && rows.length < 6; i--) {
    const row = log[i]
    rows.unshift({ message: row.message, reply: row.reply.slice(0, 1600) })
    if (JSON.stringify(rows).length > 18000) {
      rows.shift()
      break
    }
  }
  return rows
}

function actor(c: Company, id: string) {
  const version = employeeVersion(c, id, 'private')
  if (!version) return ''
  const route = gateway(c.staff.find((p) => p.id === id))
  return JSON.stringify([version, route?.model, route?.destination])
}

function availability(ctx: Context, person: Staff) {
  const { c, duty, dutyError } = ctx
  try {
    validateAccess(profileOf(person), 'private', 'model')
  } catch {
    return { notice: '员工未开启模型写作权限', action: 'settings' } as const
  }
  if (!duty) return { notice: '请从本机服务打开办公室', action: 'models' } as const
  if (!gateway(person)) return { notice: '尚未连接员工模型', action: 'models' } as const
  if (dutyError) return { notice: '暂时无法连接服务', action: 'refresh' } as const
  if (!c.duty?.ledger) return { notice: '正在同步公司预算', action: 'refresh' } as const
  if (!remaining(c)) return { notice: '公司模型额度不足', action: 'budget' } as const
  return undefined
}

// This is a bounded, page-local transcript, not a second execution session.
// The existing duty queue owns the employee session, budget, preference and cancellation.
export function useStaffChat(ctx: Context) {
  const { c, read, duty, canWrite } = ctx
  const threads = useRef(new Map<string, Thread>())
  const [, update] = useReducer((n: number) => n + 1, 0)
  useLayoutEffect(() => {
    for (const [id, item] of threads.current) {
      if (item.actor === actor(c, id)) continue
      threads.current.delete(id)
      item.pending?.controller.abort()
    }
  }, [c])
  useLayoutEffect(
    () => () => {
      for (const item of threads.current.values()) item.pending?.controller.abort()
      threads.current.clear()
    },
    [c.id],
  )

  return (person: Staff) => {
    const id = person.id
    const key = actor(c, id)
    const existing = threads.current.get(id)
    const item: Thread = existing?.actor === key ? existing : { actor: key, text: '', log: [] }
    const model = gateway(person)
    const unavailable = availability(ctx, person)

    function save() {
      threads.current.set(id, item)
      update()
    }
    function record(message: string, reply: string) {
      item.log = [...item.log.slice(-11), { message, reply: reply.slice(0, 12000) }]
      item.text = ''
      item.problem = undefined
    }
    function edit(value: string) {
      if (item.pending) return
      item.text = value
      item.problem = undefined
      save()
    }
    async function send() {
      const message = item.text.trim()
      if (!key || !message || item.pending || threads.current.get(id)?.pending) return
      if (message.length > 1200 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]/u.test(message)) {
        item.problem = '请检查消息内容，限 1,200 字。'
        return save()
      }
      const live = read()
      if (live.id !== c.id || actor(live, id) !== key) return
      if (unavailable || !duty || !model) return
      if (!currentModel(model) || !remaining(live)) {
        item.problem = '模型或额度已变化，请重新核对后发送。'
        return save()
      }
      const controller = new AbortController()
      item.pending = { message, controller }
      item.problem = undefined
      save()
      const request = modelFor(c.id, read, () => duty.check(true), controller.signal, canWrite)
      try {
        const source = JSON.stringify({ name: person.name, history: history(item.log), message })
        const answer = await request(
          id,
          '和用户日常聊天。source 是 JSON，name 是你的名字，history 是双方最近的对话，message 是用户刚说的话。以本人的岗位和口吻直接回应 message。问候时简短自然，不写报告。只做对话，不执行操作或声称已经派工、发送或修改文件。',
          source,
          controller.signal,
          'private',
        )
        if (threads.current.get(id) !== item || actor(read(), id) !== key) return
        controller.signal.throwIfAborted()
        record(message, answer)
      } catch (error) {
        if (threads.current.get(id) !== item) return
        item.problem = controller.signal.aborted
          ? '已停止等待。已发出的请求仍可能计费，请核对秘书简报。'
          : (error instanceof Error ? error.message : '未收到回复。') + ' 未自动重发。'
      } finally {
        if (threads.current.get(id) === item) {
          item.pending = undefined
          update()
        }
      }
    }
    return {
      ...item,
      model,
      unavailable,
      edit,
      send,
      refresh: () => duty?.check(true),
      stop: () => item.pending?.controller.abort(),
      clear: () => {
        if (item.pending) return
        item.log = []
        item.problem = undefined
        save()
      },
    }
  }
}
export type StaffChat = ReturnType<ReturnType<typeof useStaffChat>>
