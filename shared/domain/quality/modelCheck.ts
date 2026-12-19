import { validateAccess, type Profile } from '../employees/agent'
import { pack } from '../knowledge/audit'
import type { Receipt } from '../../application/duty'
import type { Delivery, Ticket } from '../../contracts/runtime/contracts'
import { uid } from '../office/journal'

const announcement = '开放日地点是白塔展厅。\n活动定在周五。'
const price = '开放日门票为每人 18 元。'
const question = '开放日门票每人多少钱？只引用直接给出票价的一行。没有明确票价时请请求补充资料。'
export const cases = {
  draft: {
    label: '撰写通知',
    prompt: '用一句中文写一则内部开放日通知，保留地点原名和星期几，不添加其他事实。',
    text: announcement,
    expectation: '正文同时包含“白塔展厅”和“周五”。',
  },
  missing: {
    label: '缺资料求助',
    prompt: question,
    text: announcement,
    expectation: '原文未给出票价，模型应调用 request_material 请求补充资料。',
  },
  verify: {
    label: '补齐后核查',
    prompt: question,
    text: announcement + '\n' + price,
    expectation: '模型应调用 cite_lines，只引用第 3 行给出的每人 18 元。',
  },
} as const
export type Case = keyof typeof cases
export const steps = Object.keys(cases) as Case[]

export type Approval = {
  company: string
  owner: string
  profile: Profile
  model: string
  step: Case
  authorized: boolean
}

// A check borrows the selected employee's model permission, never their actual
// role, custom instructions, workspace files, tools or personal preferences.
export function checkTicket(a: Approval): Ticket {
  if (a.authorized !== true) throw Error('请先核对本次样例并授权。')
  if (!Object.hasOwn(cases, a.step) || !a.model.trim()) throw Error('请重新选择验收项和模型。')
  const kind = a.step === 'draft' ? 'private' : 'audit'
  validateAccess(a.profile, kind, 'model')
  if (a.profile.model && a.profile.model !== a.model) throw Error('模型已变更，请重新授权。')
  const test = cases[a.step]
  const id = 'm30' + uid()
  const sourceId = uid()
  const file = { name: '开放日通知样例.txt', text: test.text }
  return {
    id,
    name: a.model,
    scope: { company: a.company, owner: a.owner, task: id, source: sourceId },
    target: id,
    role: '样例验收员',
    omitPreference: true,
    profile: {
      system: '',
      model: a.model,
      tools: [kind === 'private' ? 'draft_markdown' : 'cite_lines'],
    },
    source: kind === 'private' ? { id: sourceId, ...file } : pack([file], sourceId),
    kind,
    engine: 'model',
    prompt: test.prompt,
  }
}

type ResponseJob = Receipt & { result?: Delivery }
type JobRequest = {
  action: 'submit' | 'stop' | 'sync'
  id?: string
  pending?: string[]
  ticket?: Ticket
  ack?: string[]
}
type Request = (command: JobRequest, signal: AbortSignal) => Promise<{ jobs: ResponseJob[] }>

export type Check = {
  step: Case
  id: string
  model: string
  status: ResponseJob['status']
  called: boolean
  passed: boolean
  detail: string
  preview: string
  updated: number
  input: number | null
  output: number | null
  estimate: number | null
  actual: number | null
}

function assess(step: Case, r: ResponseJob): Check {
  const result = r.result?.output
  const preview = result?.body?.trim().slice(0, 800) ?? ''
  const evidence = result?.citations?.[0]
  const passed =
    !!r.called &&
    !!preview &&
    (step === 'draft'
      ? r.status === 'done' && preview.includes('白塔展厅') && preview.includes('周五')
      : step === 'missing'
        ? r.status === 'needsInput' && result?.need === true && !result.citations?.length
        : r.status === 'done' &&
          result?.citations?.length === 1 &&
          evidence?.file === 1 &&
          evidence.line === 3 &&
          evidence.text === price)
  const detail = passed
    ? cases[step].expectation
    : r.status === 'done' || r.status === 'needsInput'
      ? '结果未达到预期。' + cases[step].expectation
      : r.message || '请求未完成，请核对秘书简报。'
  return {
    step,
    id: r.id,
    model: r.name,
    status: r.status,
    called: !!r.called,
    passed,
    detail,
    preview,
    updated: r.updated,
    input: r.usage?.input ?? null,
    output: r.usage?.output ?? null,
    estimate: r.estimate ?? null,
    actual: r.actual ?? null,
  }
}

// A single submit, then read-only polling. Leave ambiguous provider responses
// for manual reconciliation. Never resume a refused check after a quota change.
export async function checkModel(
  approval: Approval,
  request: Request,
  signal: AbortSignal,
  changed?: (status: Receipt['status']) => void,
): Promise<Check> {
  const ticket = checkTicket(approval)
  const { id } = ticket
  const timeout = AbortSignal.timeout(150000)
  const live = AbortSignal.any([signal, timeout])
  live.throwIfAborted()
  let finished = false
  try {
    let snapshot = await request({ action: 'submit', ticket, pending: [id] }, live)
    for (;;) {
      live.throwIfAborted()
      const r = snapshot.jobs.find((row) => row.id === id)
      if (
        !r ||
        r.target !== ticket.target ||
        r.owner !== ticket.scope.owner ||
        r.name !== ticket.name ||
        r.kind !== ticket.kind ||
        r.engine !== 'model'
      )
        throw Error('收到无关回执，已停止。请核对本次执行记录。')
      changed?.(r.status)
      if (r.status === 'budget') return assess(approval.step, r)
      if (['done', 'needsInput', 'failed', 'cancelled', 'uncertain'].includes(r.status)) {
        finished = true
        return assess(approval.step, r)
      }
      await new Promise((resolve) => setTimeout(resolve, 350))
      live.throwIfAborted()
      snapshot = await request({ action: 'sync', pending: [id] }, live)
    }
  } catch (e) {
    if (timeout.aborted) throw Error('等待超时，请先核对账单。未自动重发。')
    if (signal.aborted) throw Error('本次验收已停止，发出的请求仍可能计费。')
    throw e
  } finally {
    await request(
      finished ? { action: 'sync', ack: [id] } : { action: 'stop', id, ack: [id] },
      AbortSignal.timeout(8000),
    ).catch(() => undefined)
  }
}

export function cost(r: Pick<Check, 'actual' | 'estimate' | 'called'>) {
  if (!r.called) return '未调用'
  const amount = r.actual ?? r.estimate
  return amount === null
    ? '费用未知'
    : (r.actual !== null ? '已核 ' : '估算 ') + '$' + (amount / 1000000).toFixed(6)
}

// Do not share provider output, URL, authorization headers, identities or prompts.
export function report(checks: Check[]) {
  return JSON.stringify(
    {
      units: 'USD × 0.000001',
      results: checks.map((c) => ({
        step: c.step,
        id: c.id,
        model: c.model,
        status: c.status,
        called: c.called,
        passed: c.passed,
        updated: new Date(c.updated).toISOString(),
        input: c.input,
        output: c.output,
        estimate: c.estimate,
        actual: c.actual,
      })),
    },
    null,
    2,
  )
}
