import type { Company } from '../../../../shared/domain/office/model'
import { amountOf, kinds, localDay, money, record, voidEntry } from '../../../../shared/domain/organization/finance'
import { remaining, type Command, type Receipt } from '../../../../shared/application/duty'
import { entryBudgetTarget } from '../../../../shared/contracts/work-status'
import { count } from './companyTeam'
import { byName, field, type Args, type CompanyDraft } from './companyTools'
import { findProject, type Order, type Prepared } from './companyOrders'
import type { Effect } from '../../../../shared/application/autonomy'

export type RequestDuty = (command: Command) => Promise<boolean>

function amounts(rows: Receipt[]) {
  const result = { calls: 0, held: 0, confirmedUSD: 0, estimateUSD: 0, heldUSD: 0, unknown: 0, uncertain: 0, budget: 0 }
  for (const r of rows) {
    if (r.status === 'budget') result.budget++
    if (r.status === 'uncertain') result.uncertain++
    if (r.called) result.calls++
    else if (r.reserved) result.held++
    else continue
    if (r.actual !== undefined) result.confirmedUSD += r.actual
    else if (r.estimate != null) result.estimateUSD += r.estimate
    else {
      if (r.reserveUSD != null) result.heldUSD += r.reserveUSD
      result.unknown++
    }
  }
  return { ...result, confirmedUSD: money(result.confirmedUSD), estimateUSD: money(result.estimateUSD),
    heldUSD: money(result.heldUSD) }
}

export function companyAlerts(c: Company, now = Date.now()) {
  const ledger = c.duty?.ledger
  if (!ledger) return []
  const blocked = ledger.jobs.filter(j => j.status === 'budget').length
  const unknown = ledger.jobs.filter(j => j.status === 'uncertain').length
  const overdue = (c.goalProjects ?? []).filter(p => !p.archivedAt && !!p.due && p.due < localDay(now))
  const feedback = c.tasks.filter(t => t.state === 'review' && t.round > 1).length
  return [
    blocked ? blocked + ' 项任务等待预算。核对上限后可按单继续。' : '',
    unknown ? unknown + ' 笔执行结果待核对，请勿重复提交。' : '',
    overdue.length ? overdue.length + ' 个未归档项目已过截止日，请核对交付状态。' : '',
    feedback ? feedback + ' 份返工稿待复核。' : '',
  ].filter(Boolean)
}

export function reportCompany(c: Company, orders: Order[], args: Args) {
  const ledger = c.duty?.ledger
  if (!ledger) throw Error('公司尚未同步账单。')
  const owner = args.name ? byName(c, field(args, 'name')).id : undefined
  const project = args.project ? findProject(c, field(args, 'project')).id : undefined
  const jobs = ledger.jobs.filter(r => (!owner || r.owner === owner) && (!project || r.target === project))
  const target = (o: Order) => entryBudgetTarget(o.origin) ?? o.id
  const scope = orders.filter(o => (!owner || o.owner === owner) && (!project || target(o) === project))
  const quality = (items: Order[]) => ({
    accepted: items.filter(o => o.review === 'accepted').length,
    returned: items.filter(o => o.review === 'returned').length,
    pending: items.filter(o => o.phase === 'done' && !o.review).length,
    help: items.filter(o => o.phase === 'help' && !o.continuedBy).length,
    uncertain: items.filter(o => o.phase === 'uncertain').length,
  })
  const accounting = (c.m19?.entries ?? []).filter(e => !e.voided)
  const total = (kind: 'income' | 'expense') => money(accounting.reduce((n, e) => n + (e.kind === kind ? e.amount : 0), 0))
  return {
    billing: amounts(jobs), quality: quality(scope), alerts: companyAlerts(c), remainingCalls: remaining(c, project),
    basis: '只统计本机保留的账单和工单。金额为美元，unknown 另计。员工按实际调用人计费，质量按负责人计算。各维度不可相加。',
    companyBooks: owner || project ? undefined : { income: total('income'), expense: total('expense'),
      latest: accounting.slice(0, 10).map(({ id, kind, day, amount }) => ({ id, kind, day, amount: money(amount) })) },
    detailScope: '各维度最多列出前 20 项，更多请按员工或项目查询。',
    employees: c.staff.flatMap(p => {
      const own = jobs.filter(j => j.owner === p.id)
      const tasks = scope.filter(o => o.owner === p.id)
      return own.length || tasks.length ? [{ name: p.name, ...amounts(own), quality: quality(tasks) }] : []
    }).slice(0, 20),
    projects: (c.goalProjects ?? []).filter(p => !project || p.id === project).map(p => ({
      title: p.title, ...amounts(jobs.filter(j => j.target === p.id)), quality: quality(scope.filter(o => target(o) === p.id)),
      callsLeft: remaining(c, p.id), deadlinePassed: !p.archivedAt && !!p.due && p.due < localDay(Date.now()),
    })).slice(0, 20),
    exceptions: jobs.filter(j => ['budget','uncertain','failed'].includes(j.status)).slice(0, 16)
      .map(({ id, status, owner }) => ({ id, status, owner: c.staff.find(p => p.id === owner)?.name })),
  }
}

export function financeEntry(d: CompanyDraft, args: Args) {
  const c = d.company
  let text: string
  if (args.action === 'void') {
    const id = field(args, 'id')!
    const old = c.m19?.entries.find(e => e.id === id)
    if (!old) throw Error('该笔记录不存在。')
    voidEntry(c, id)
    text = '冲销 ' + id + ' · ' + kinds[old.kind] + ' ' + money(old.amount) + ' · ' + old.note
  } else {
    const kind = args.action === 'income' ? 'income' : 'expense'
    const amount = amountOf(field(args, 'amount') ?? '')
    const day = field(args, 'day') ?? localDay(Date.now())
    const note = field(args, 'note') ?? ''
    const id = record(c, { kind, amount, note, target: '', day }, true)
    text = day + ' · ' + kinds[kind] + ' ' + money(amount) + ' · ' + note + ' · ' + id
  }
  // Bookkeeping stays with the owner. A void cannot be taken back.
  d.changes.push({ text, effect: args.action === 'void' ? 'delete' : 'authority' })
  return { staged: text }
}

// effect is fixed by each caller. Leaving it out means the owner is asked.
export function dutyAction(request: RequestDuty | undefined, command: Command, preview: string[], effect?: Effect): Prepared {
  if (!request) throw Error('公司服务未连接。')
  return { observation: { staged: true }, preview, effect, execute: async signal => {
    signal.throwIfAborted()
    if (!await request(command)) throw Error('后台未确认变更，请先核对最新状态。')
    return preview[0]
  } }
}

export function budgetTool(c: Company, args: Args, request?: RequestDuty): Prepared {
  const ledger = c.duty?.ledger
  if (!ledger) throw Error('先同步公司预算。')
  if (args.action === 'set') {
    const project = field(args, 'project')
    const target = project ? findProject(c, project).id : ''
    const current = ledger.limits[target]
    const calls = count(args, 'calls', 100000, 0)
    const raw = field(args, 'usd')
    const usd = raw === undefined ? current?.usd ?? null : amountOf(raw)
    if (raw !== undefined && !usd && raw !== '0') throw Error('请核对美元上限。')
    const action = dutyAction(request, { action: 'limit', target, calls, usd },
      ['调整' + (project ?? '公司') + '累计预算 · ' + calls + ' 次 · ' + (usd === null ? '无金额上限' : money(usd)),
        '当前调用上限 ' + (current?.calls ?? '未单独设置') + '。等待中的工作仍须按单确认恢复。'], 'authority')
    return action
  }
  const item = ledger.jobs.find(j => j.id === args.id)
  const resume = args.action === 'resume'
  if (!item || item.teamRun || (resume ? item.status !== 'budget' || !remaining(c, item.target) :
    !['queued','running','calling','budget'].includes(item.status)))
    throw Error('请检查原单状态、费用、团队授权和可用额度。')
  // Resuming a job held for budget is a budget decision. Stopping cannot be taken back.
  return dutyAction(request, { action: resume ? 'resume' : 'stop', id: item.id },
    [(resume ? '继续指定任务' : '停止指定任务') + ' · ' + item.id + ' · ' + item.name], resume ? 'authority' : 'delete')
}
