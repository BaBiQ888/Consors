import { assistantOwner } from '../../../../shared/contracts/company-assistant'
import { interactiveDuty } from '../../../infrastructure/transport/employees'
import type { Company, Staff } from '../../../../shared/domain/office/model'
import { uid } from '../../../../shared/domain/office/journal'
import { profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import { gateway } from '../../employees/application/pi'
import { sources } from '../../../../shared/domain/platform/brief'
import { identity, type DutyClient, type Receipt } from './duty'
import type { Delivery, Ticket } from '../../../../shared/application/execution'

import type { Seed } from '../../../../shared/contracts/handoff'
export type { Seed, RoutineRef } from '../../../../shared/contracts/handoff'
export type TeamDraft = Required<Pick<Seed, 'name' | 'text' | 'lead' | 'goal' | 'routine'>>
export type ModelCall = (
  personId: string,
  prompt: string,
  source: string,
  signal: AbortSignal,
  kind?: 'private' | 'reply' | 'agent' | 'chat' | 'staffing',
  target?: string,
  slot?: string,
  onTicket?: (id: string) => void,
) => Promise<string>

export type ModuleProps = {
  c: Company
  mutate: (f: (c: Company) => void, message?: string) => boolean
  notify: (s: string) => void
  duty?: DutyClient
  model?: ModelCall
  seed?: Seed
  sendToTeam?: (draft: TeamDraft) => void
  startCompany?: (name: string, template: import('../../../../shared/domain/office/industries').TemplateId) => boolean
  share: (
    target: number,
    name: string,
    text: string,
    goal?: string,
    workspaceRef?: Seed['workspaceRef'],
    parentRun?: string,
    reference?: string,
    authorId?: string,
  ) => void
  openTask: (id: string) => void
  openProject?: (id: string) => void
  openStaff: (id: string) => void
  openBudget: () => void
  navigate?: (module: number) => void
  openWork?: (root: string) => void
  canWrite?: () => boolean
  importSnapshot?: (raw: string, onImported?: (company: Company) => void) => string | undefined
  partners?: { id: string; name: string }[]
  exchange?: (
    partnerId: string,
    run: (self: Company, partner: Company) => void,
    message?: string,
  ) => boolean
  visitCompany?: (id: string, module: number, seed?: Seed) => void
  createPartner?: (name: string) => string | undefined
}

export { supportsEntryWork, supportsEntryFeedback } from '../../../infrastructure/transport/http'
export { callHarness, callTools } from '../../../infrastructure/transport/employees'

// Both modes share the reserved queue identity without adding a roster entry.
export const companyManager: Staff = {
  id: assistantOwner, name: '总经理', role: '总经理', dept: '', boss: '', seat: '', look: 1,
}

// Each interactive turn has a unique execution ID but shares the meeting or
// project budget. Only the initiating panel can consume its response.
export function modelFor(
  company: string,
  read: () => Company,
  refresh: () => void,
  lifetime: AbortSignal,
  canWrite?: () => boolean,
): ModelCall {
  return async (personId, prompt, text, signal, kind = 'private', target = uid(), _slot, onTicket) => {
    if (canWrite && !canWrite()) throw Error('本页存档已过期，请先核对本地版本。')
    const current = read()
    if (current.id !== company) throw Error('公司已经切换，请重新授权')
    const managing = personId === assistantOwner
    const person = managing
      ? companyManager
      : current.staff.find((e) => e.id === personId)
    if (!person) throw Error('该员工已离开公司')
    const profile = profileOf(person)
    validateAccess(profile, kind === 'staffing' ? 'delegate' : kind, 'model')
    const info = gateway(person)
    if (!info) throw Error('模型不可用，请检查员工设置和本机模型配置')
    if (!prompt.trim() || !text.trim() || prompt.length > 1200 || text.length > 30000)
      throw Error('本次需要 1 至 1200 字的指令和 1 至 30000 字的资料。')
    const id = uid()
    onTicket?.(id)
    const source = { id: uid(), name: '本次授权材料', text }
    const ticket: Ticket = {
      id,
      kind: kind === 'chat' || kind === 'staffing' ? 'private' : kind,
      ...(kind === 'staffing' ? { staffing: true } : {}),
      ...(kind === 'chat' ? { chatOnly: true } : {}),
      ...(managing ? { omitPreference: true } : {}),
      profile,
      target,
      name: info.model,
      role: managing && kind !== 'chat' ? '公司管理助手' : person.role,
      scope: { company, owner: personId, task: kind === 'reply' ? id : target, source: source.id },
      source,
      prompt,
      engine: 'model',
    }
    const client = identity()
    const timeout = AbortSignal.timeout(150000)
    const live = AbortSignal.any([lifetime, signal, timeout])
    live.throwIfAborted()
    const request = (cmd: object, active = true) =>
      interactiveDuty(client, company, cmd, active ? live : AbortSignal.timeout(8000))
    let finished = false
    try {
      let res = await request({ action: 'submit', ticket, pending: [id] })
      for (;;) {
        live.throwIfAborted()
        const r = res.jobs.find((x: Receipt) => x.id === id) as
          | (Receipt & { result?: Delivery })
          | undefined
        if (!r || r.owner !== personId || r.target !== target || r.kind !== ticket.kind)
          throw Error('回执与本次授权不一致，已停止执行')
        if (r.status === 'budget')
          throw Error((r.message || '额度不足') + '请在秘书简报调整后重新发起。')
        if (['failed', 'uncertain', 'cancelled', 'needsInput'].includes(r.status)) {
          finished = true
          throw Error(r.message || '未收到可用结果，请检查秘书简报')
        }
        if (r.status === 'done') {
          finished = true
          const body = r.result?.output.body
          if (!body?.trim()) throw Error('没有收到模型正文')
          const suffix = '\n\n' + sources(source) + '\n'
          return body.endsWith(suffix) ? body.slice(0, -suffix.length) : body.trim()
        }
        await new Promise((resolve) => setTimeout(resolve, 450))
        live.throwIfAborted()
        res = await request({ action: 'sync', pending: [id] })
      }
    } catch (e) {
      if (timeout.aborted) throw Error('本次等待超时，请在秘书简报核对请求状态。')
      if (live.aborted) throw Error('本次已停止')
      throw e
    } finally {
      // A lost HTTP response never triggers a second generation.
      void request(
        finished ? { action: 'sync', ack: [id] } : { action: 'stop', id, ack: [id] },
        false,
      )
        .catch(() => undefined)
        .then(refresh)
    }
  }
}
