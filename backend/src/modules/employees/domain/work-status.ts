import type { WorkOrigin, WorkTask } from './types.ts'
import {
  type WorkDelivery,
  dutyPhaseLabels,
  orderPhaseLabels,
  workOrigins,
  validWorkOrigin,
} from '../../../../../shared/contracts/work-status.ts'
import type { RuntimeSource as Source } from '../../../../../shared/contracts/agent-runtime.ts'
import { code, check } from './validation.ts'

type Status = [state: string, step: string, reason: string, next: string]
interface WorkRow {
  id: string
  owner: string
  kind: string
  status: string
  updated: number
  root?: string
  target?: string | null
  engine?: string
  origin?: WorkOrigin
  delivery?: string | null
  rework?: boolean
  waiting?: number
  attempts?: number
  limit?: number | null
  used?: number | null
}
interface WorkItem {
  source: Source
  id: string
  root: string
  owner: string
  kind: string
  state: string
  step: string
  reason: string
  next: string
  updated: number
  label?: string
  target?: string
  origin?: WorkOrigin
  progress?: string
  trace?: string
  delivery?: WorkDelivery
}

const labels: Record<string, string> = {
  ...workOrigins,
  reply: '群聊或会议发言',
  article: '项目写稿',
  cover: '项目封面',
  mission: '团队任务',
  delegate: '主管委派',
  team: '团队协作单步',
  schedule: '周期任务',
}
const common: Record<string, Status> = {
  queued: ['queued', orderPhaseLabels.queued, '等待执行位置或可用资源', '等候开始，或到原记录停止'],
  budget: ['budget', dutyPhaseLabels.budget, '本次请求未获得足够额度', '到秘书简报核对额度和恢复条件'],
  uncertain: ['uncertain', orderPhaseLabels.uncertain, '外部调用结果或用量不明', '先核对服务回执，避免重复执行'],
  failed: ['failed', dutyPhaseLabels.failed, '本次尝试未完成', '到原记录查看原因，再决定是否重试'],
}
const duty: Record<string, Status> = {
  ...common,
  running: ['running', dutyPhaseLabels.running, '', '等待本次回执'],
  calling: ['running', dutyPhaseLabels.calling, '', '等待模型回执'],
  designing: ['running', dutyPhaseLabels.designing, '', '等待设计结果'],
  needsInput: ['help', dutyPhaseLabels.needsInput, '本次工作需要补充输入', '到原记录核对需求并补充资料'],
  done: ['done', dutyPhaseLabels.done, '', '查看原任务的结果和验收状态'],
  cancelled: ['stopped', dutyPhaseLabels.cancelled, '', '查看值班记录'],
}
// Only finite display codes go into the shared status index. The original
// phase stays on the task, and authorization still belongs to the scheduler.
const arrivals = {
  evidence: '已收到新证据',
  reply: '已收到同事回信',
  approval: '已收到工具回执',
}
export function displayStatus(task: WorkTask) {
  if (task.phase === 'listening') return task.wake?.quiet ? 'quietListening' : 'listening'
  if (task.phase !== 'queued' || !task.wake) return task.phase
  check(Object.hasOwn(arrivals, task.wake.kind), '唤醒来源无法核对。')
  return (task.wake.quiet ? 'quiet_' : 'wake_') + task.wake.kind
}
const harness: Record<string, Status> = {
  ...common,
  thinking: ['running', orderPhaseLabels.thinking, '', '等待员工决定下一步'],
  running: ['running', orderPhaseLabels.running, '', '等待工具结果'],
  waiting: ['waiting', orderPhaseLabels.waiting, '正在等待同事回信', '到员工后台查看分工与回复'],
  listening: ['waiting', orderPhaseLabels.listening, '员工已暂停本项工作', '到员工后台查看期限并补充证据'],
  quietListening: [
    'waiting',
    orderPhaseLabels.listening + ' · 已静默',
    '收到证据后仍会等待恢复',
    '到员工后台核对期限、补充证据或恢复唤醒',
  ],
  approval: [
    'approval',
    orderPhaseLabels.approval,
    '需要本次调用的单独授权',
    '到员工后台核对接收方和参数，再批准或拒绝',
  ],
  help: ['help', orderPhaseLabels.help, '本项无法继续', '到员工后台核对原因，必要时另行授权'],
  done: ['done', orderPhaseLabels.done, '', '到员工后台查看交付'],
  superseded: ['history', '此分项已改派', '原回信保留供追溯', '到员工后台查看最新分工'],
  reported: ['history', '根单已结束', '本项曾求助', '到员工后台查看处理结果'],
  stopped: ['stopped', orderPhaseLabels.stopped, '', '到员工后台查看记录'],
}
for (const [kind, reason] of Object.entries(arrivals)) {
  harness['wake_' + kind] = ['queued', '等待唤醒', reason, '等待员工继续判断，或到员工后台静默或取消']
  harness['quiet_' + kind] = ['waiting', '唤醒已静默', reason, '到员工后台核对期限、恢复唤醒或取消']
}
const invitationSteps: Record<string, string> = {
  decline: '已拒绝邀请',
  counter: '已提出其他方案',
  expired: '邀请已超时',
  pending: '已提出异议',
  adopt: '异议已采纳',
  overrule: '已说明保留原判断的理由',
  reassign: '已决定改派，尚未重新分工',
}
const deliveries: Record<string, [string, string]> = {
  pending: ['已交稿，待验收', '到员工后台查看交稿，验收或退回返工'],
  accepted: ['已验收', '到员工后台查看交稿和验收记录'],
  returned: ['已退回返工', '到员工后台查看退回记录和返工情况'],
}
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

export function describeWork(source: Source, row: WorkRow): WorkItem {
  const { id, owner, kind, status, updated } = row
  const order = source === 'harness'
  const states = order ? harness : duty
  check(
    code(id) &&
      code(owner) &&
      count(updated) &&
      Object.hasOwn(states, status) &&
      (order ? kind === 'harness' && code(row.root) : Object.hasOwn(labels, kind)),
    '工作状态无法核对。',
  )
  const description = states[status]
  check(description)
  const [state, step, reason, next] = description
  const item: WorkItem = {
    source,
    id,
    root: order && row.root ? row.root : id,
    owner,
    kind,
    state,
    step,
    reason,
    next,
    updated,
  }
  if (!order) {
    item.label = labels[kind]
    if (code(row.target)) item.target = row.target
    return item
  }
  const origin = row.origin
  item.label = row.engine === 'local' ? '本地演练' : '自主派工'
  if (validWorkOrigin(origin)) {
    item.origin = { kind: origin.kind, id: origin.id }
    item.label = workOrigins[origin.kind] + ' · 自主派工'
  }
  if (row.root !== id) {
    item.label += ' · 分项'
    if (row.delivery === 'invited') {
      item.step = '邀请待回应'
      item.reason = '同事尚未决定是否接受'
    } else if (status === 'reported' && row.delivery && Object.hasOwn(invitationSteps, row.delivery)) {
      item.step = invitationSteps[row.delivery] ?? step
      item.reason = '已通知发起人'
      item.next = '到员工后台查看协商记录'
    }
  } else {
    if (row.rework) item.label += ' · 返工单'
    if (status === 'done') {
      const current = row.delivery && Object.hasOwn(deliveries, row.delivery)
        ? deliveries[row.delivery]
        : undefined
      const [deliveryStep, action] = current ?? ['执行已结束', '到员工后台核对交稿和回执']
      item.delivery = row.delivery === 'pending' || row.delivery === 'accepted' ||
        row.delivery === 'returned' ? row.delivery : 'none'
      item.step = deliveryStep
      item.next = action
    } else if (status === 'reported') {
      item.step = '已补料续办'
      item.reason = '原单保留求助记录'
      item.next = '到员工后台查看续办记录'
    } else if (status === 'help' && row.waiting === 0)
      item.next = '到员工后台核对原因，可补充资料后重新授权'
  }
  if (count(row.limit) && row.limit && count(row.used))
    item.progress =
      '整单 ' +
      row.used +
      ' / ' +
      row.limit +
      ' 轮' +
      (row.root !== id && count(row.attempts) ? ' · 本项 ' + row.attempts + ' 轮' : '')
  if (status === 'waiting' && count(row.waiting) && row.waiting)
    item.reason = '还有 ' + row.waiting + ' 项协作等待回信'
  return item
}

const active = (state: string): 0 | 1 => (['done', 'stopped', 'failed', 'history'].includes(state) ? 0 : 1)
const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1)
// Keep the SQL seek order byte-for-byte. IDs are ASCII, not locale sorted.
export const compareWork = (a: WorkItem, b: WorkItem) =>
  active(b.state) - active(a.state) ||
  b.updated - a.updated ||
  cmp(a.id, b.id) ||
  cmp(a.source, b.source)
export const workPosition = (row: WorkItem) => ({
  active: active(row.state),
  updated: row.updated,
  id: row.id,
})
