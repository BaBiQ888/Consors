import { createHash } from 'node:crypto'
import { validAgent, type Profile } from '../../../generated/worker.js'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { calendar, type AutonomousPlan, type Plan } from '../domain/schedule.ts'
import type { ResolveRoute, Settings } from '../ports.ts'
import type { EmployeeHarnessPort } from '../../employees/application/ports.ts'
import type { ScheduleRow, DueRow } from '../contracts.ts'
import { check, type RecurringOptions, type ScheduleCommand } from './schedule-ports.ts'
import { preferenceOf } from './session-grant.ts'

const week = 7 * 86400000
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const hash = (v: unknown) => digest(JSON.stringify(v))
const code = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s)
const field = (s: unknown, n: number, optional = false): s is string =>
  typeof s === 'string' &&
  (optional || !!s.trim()) &&
  s.length <= n &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s)
const denied = '周期授权或模型配置已变化，请撤销后重新授权。'
const expired = '周期授权已过期，请撤销后重新授权。'
const pending = '接单结果待核对，未自动重发。'
const originOf = (id: string, version: string) => ({ kind: 'schedule', id, version })
const providerPin = (route: ReturnType<ResolveRoute>) => hash([route.endpoint, route.model, route.key, route.prices, ...(route.protocol ? [route.protocol] : [])])

interface AuthorizedOrder {
  approved: true
  engine: 'model'
  owner: string
  goal: string
  source: string
  limit: number
  grants: []
  employees: [{ id: string; name: string; role: string; profile: Profile }]
  routes: [{ owner: string; alias: string; model: string; destination: string }]
  preferences: [{ owner: string; text: string }]
}

interface Issuance {
  pin: string
  issued: string[]
  stopped?: string
}
interface Grant extends Issuance {
  client: string
  company: string
  order: AuthorizedOrder
}
interface Exhausted extends Issuance {
  version: string
  alias: string
  preference: string
  employee: string
}
type Key = Pick<ScheduleRow, 'space' | 'id'>
type Version = Omit<ScheduleRow, 'source'>

// Only a single model employee and built-in tools are eligible. Credential
// pins stay private. The public version binds the exact user-confirmed input.
function authorization(input: Record<string, unknown>, settings: Settings, routeFor: ResolveRoute) {
  const { title, time, count, order } = input
  check(
    input.authorized === true &&
      input.engine === 'model' &&
      field(title, 60) &&
      typeof time === 'string' &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(time) &&
      typeof count === 'number' && Number.isInteger(count) &&
      count >= 1 &&
      count <= 7 &&
      record(order) && order.approved === true &&
      order.engine === 'model' &&
      (order.op === undefined || order.op === 'submit') &&
      Array.isArray(order.grants) &&
      !order.grants.length &&
      order.memories === undefined &&
      order.experience === undefined &&
      Array.isArray(order.employees) &&
      order.employees.length === 1 &&
      Array.isArray(order.routes) &&
      order.routes.length === 1,
    '请核对每日执行时间、授权次数、员工和工具范围。',
  )
  const { owner, limit, goal, source, preferences = [] } = order
  const person: unknown = order.employees[0]
  const route: unknown = order.routes[0]
  check(
    code(owner) &&
      record(person) && person.id === owner &&
      field(person.name, 60) &&
      field(person.role, 60) &&
      validAgent(person.profile) &&
      person.profile.model !== null &&
      (person.profile.autonomous ?? person.profile.tools.includes('draft_markdown')) &&
      field(goal, 1200) &&
      field(source, 12000, true) &&
      typeof limit === 'number' && Number.isInteger(limit) &&
      limit >= 1 &&
      limit <= 24 &&
      Array.isArray(preferences) &&
      preferences.length <= 1 &&
      preferences.every((p: unknown) => record(p) && p.owner === owner && field(p.text, 400, true)),
  )
  const alias = person.profile.model || settings.model
  check(settings.model && settings.models.includes(alias), denied)
  const provider = routeFor(settings, alias)
  const destination = new URL(provider.endpoint).origin
  check(
    record(route) && route.owner === owner &&
      route.alias === alias &&
      route.model === provider.model &&
      route.destination === destination,
    denied,
  )
  const preference: unknown = preferences[0]
  const text = record(preference) && typeof preference.text === 'string' ? preference.text : ''
  const employee = { id: owner, name: person.name, role: person.role, profile: person.profile }
  return {
    title, time, count, original: order,
    pin: providerPin(provider),
    order: {
      approved: true,
      engine: 'model',
      owner,
      goal,
      source,
      limit,
      grants: [],
      employees: [employee],
      routes: [{ owner, alias, model: provider.model, destination }],
      preferences: [{ owner, text }],
    } satisfies AuthorizedOrder,
  }
}

// A claim is durable before handing control to the employee domain. We never
// hold a transaction across the two stores or replay an unacknowledged claim.
export function openRecurring({
  repository, settings, sessions, isClosed, clock, routeFor,
}: RecurringOptions) {
  const { transaction, one, all, watched, checkpoint, insert, clear, revoke, page } = repository
  let cursor = 0
  let sweptAt: number | undefined
  const busy = new Map<string, string>()
  let harness: EmployeeHarnessPort | undefined
  function connect(service: EmployeeHarnessPort) {
    check(!isClosed() && !harness && typeof service?.request === 'function')
    harness = service
  }
  function save(row: Key, plan: AutonomousPlan, next: number | null = null) {
    repository.save(JSON.stringify(plan), next, row.space, row.id)
  }
  function lock(row: Key, plan: AutonomousPlan, issue: string) {
    transaction(() => {
      save(row, { ...plan, issue, locked: true })
      clear(row.space, row.id)
    })
  }
  // Paused, unacknowledged and exhausted grants have no next date. Sweep
  // one bounded rowid page per tick, including tombstones in the page limit.
  function sweep(now: number) {
    if (!harness || (sweptAt !== undefined && now >= sweptAt && now - sweptAt < 5000)) return
    sweptAt = now
    const rows = page(cursor)
    for (const row of rows) {
      if (row.next !== null || !row.plan) continue
      const plan: Plan = JSON.parse(row.plan)
      if (plan.mode === 'autonomous' && !plan.locked && now >= plan.expires)
        lock(row, plan, expired)
    }
    cursor = rows.length === 128 ? rows.at(-1)!.rowid : 0
  }
  function create(space: string, company: string, id: string, client: string, input: Record<string, unknown>, row?: ScheduleRow) {
    check(harness && !isClosed(), '自主周期服务未就绪。')
    const { title, time, count, original, pin, order } = authorization(input, settings, routeFor)
    check(
      (original.id === undefined || original.id === id) &&
        (original.origin === undefined ||
          (record(original.origin) && original.origin.kind === 'schedule' && original.origin.id === id)),
    )
    const { owner, limit } = order
    check(preferenceOf(sessions, space, owner) === order.preferences[0].text, denied)
    const cadence = input.cadence ?? 'daily'
    const weekday = input.weekday ?? 0
    check((cadence === 'daily' || cadence === 'weekly' || cadence === 'workdays') &&
      typeof weekday === 'number' && Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 &&
      (cadence === 'weekly' || weekday === 0), '请核对周期和星期。')
    const version = hash([space, id, title, time, count, order, ...(cadence === 'daily' ? [] : [cadence, weekday])])
    if (row) {
      const existing: Plan | null = row.plan ? JSON.parse(row.plan) : null
      check(
        existing?.mode === 'autonomous' && existing.version === version,
        '计划已变更或撤销，请核对原记录。',
      )
      return
    }
    const created = clock()
    const plan: AutonomousPlan = {
      mode: 'autonomous',
      owner,
      title,
      prompt: '自主工作单',
      cadence,
      time,
      weekday,
      created,
      expires: created + week * (cadence === 'weekly' ? count : cadence === 'workdays' ? 2 : 1),
      count,
      remaining: count,
      limit,
      version,
    }
    // The join key is unique per schedule. As with watch mode the checkpoint
    // is private, never selected into the browser's company ledger.
    const grant: Grant = { client, company, pin, order, issued: [] }
    transaction(() => {
      insert(
        space,
        id,
        JSON.stringify(plan),
        '自主周期任务，请使用新版服务。',
        calendar(plan, created),
      )
      checkpoint(space, id, JSON.stringify(grant))
    })
  }
  function read(row: Key, plan: AutonomousPlan): Grant | Exhausted {
    const { space, id } = row
    const { title, time, count, version } = plan
    const grant: Grant | Exhausted | null = JSON.parse(watched(space, id) ?? 'null')
    check(
      grant && Array.isArray(grant.issued) &&
        grant.issued.length === count - plan.remaining &&
        grant.issued.at(-1) === plan.last &&
        clock() < plan.expires,
      denied,
    )
    if (plan.remaining === 0) {
      check(
        'version' in grant && grant.version === version &&
          settings.models.includes(grant.alias) &&
          providerPin(routeFor(settings, grant.alias)) === grant.pin &&
          hash(preferenceOf(sessions, space, plan.owner)) === grant.preference,
        denied,
      )
      return grant
    }
    check('order' in grant && digest(grant.client + '|' + grant.company) === space, denied)
    const { pin, order } = authorization(
      {
        title,
        time,
        count,
        engine: 'model',
        authorized: true,
        order: grant.order,
      },
      settings, routeFor,
    )
    check(
      pin === grant.pin &&
        order.owner === plan.owner &&
        hash([space, id, title, time, count, order,
          ...(plan.cadence === 'daily' ? [] : [plan.cadence, plan.weekday])]) === version &&
        preferenceOf(sessions, space, plan.owner) === order.preferences[0].text,
      denied,
    )
    return { ...grant, order }
  }
  function restrict(space: string, people: readonly { id: string; hash: string }[]) {
    for (const row of all(space)) {
      const plan: Plan = JSON.parse(row.plan)
      if (plan.mode !== 'autonomous' || plan.locked) continue
      let valid = false
      try {
        const grant = read({ ...row, space }, plan)
        const fingerprint = 'order' in grant ? hash(grant.order.employees[0]) : grant.employee
        valid = people.some((p) => p?.id === plan.owner && p.hash === fingerprint)
      } catch {
        // Missing, stale or incompatible confirmations fail closed.
      }
      if (!valid) lock({ ...row, space }, plan, clock() >= plan.expires ? expired : denied)
    }
  }

  function checkTurn(space: string, root: string, owner: string, target: string) {
    if (!/^scm_[0-9a-f]{48}$/.test(root)) return
    // The trusted employee adapter maps scheduled roots to the original
    // plan target. Both the plan and its grant are primary-key lookups.
    const row = one(space, target)
    const plan: Plan | undefined = row?.plan ? JSON.parse(row.plan) : undefined
    check(
      row && plan?.mode === 'autonomous' &&
        plan.last === root &&
        plan.owner === owner &&
        !plan.locked &&
        clock() < plan.expires,
      denied,
    )
    const grant = read(row, plan)
    check(grant.stopped !== root, denied)
  }
  function same(row: Version) {
    if (isClosed()) return false
    const live = one(row.space, row.id)
    return live?.plan === row.plan && live.next === row.next
  }
  async function dispatch(row: Version, plan: AutonomousPlan, job: string, grant: Grant) {
    const { space, id } = row
    check(harness, denied)
    const { client, company } = grant
    if (plan.last) {
      const reply = await harness.request({
        op: 'entry',
        client,
        company,
        id: plan.last,
        origin: { kind: 'schedule', id },
      })
      if (!same(row)) return
      const previous: unknown = record(reply) && Array.isArray(reply.items) ? reply.items[0] : undefined
      if (
        !record(previous) || previous.id !== plan.last ||
        previous.owner !== plan.owner ||
        !record(previous.origin) || previous.origin.version !== plan.version ||
        previous.open !== false ||
        (previous.phase !== 'done' && previous.phase !== 'stopped')
      ) {
        save(row, { ...plan, issue: '上次工作尚未完成或需人工核对，已暂停。' })
        return
      }
      const current = read(row, plan)
      check('order' in current, denied)
      grant = current
    }
    const claim: AutonomousPlan = { ...plan, last: job, remaining: plan.remaining - 1, issue: pending }
    transaction(() => {
      save(row, claim)
      grant.issued.push(job)
      // Once the final slot is claimed, the employee order owns the data.
      // Retain only deduplication ids and facts needed for the send gate.
      const stored = claim.remaining
        ? grant
        : {
            version: plan.version,
            alias: grant.order.routes[0].alias,
            pin: grant.pin,
            preference: hash(grant.order.preferences[0].text),
            employee: hash(grant.order.employees[0]),
            issued: grant.issued,
          }
      checkpoint(space, id, JSON.stringify(stored))
    })
    // A crash leaves next=NULL and the stable root id visible for review.
    const ack = await harness.request({
      ...grant.order,
      client,
      company,
      op: 'submit',
      id: job,
      origin: originOf(id, plan.version),
    })
    if (!same({ space, id, plan: JSON.stringify(claim), next: null })) return
    if (!record(ack) || ack.id !== job || ack?.accepted !== true) return
    const now = clock()
    if (now >= plan.expires) return lock(row, claim, expired)
    const next = claim.remaining ? Math.min(calendar(plan, now), plan.expires) : null
    claim.issue = next ? undefined : '授权次数已用完。'
    save(row, claim, next)
  }
  function trigger(row: Version, plan: AutonomousPlan, slot: number, run?: string) {
    const { space, id } = row
    const job = 'scm_' + hash([space, id, run ? 'preview' : 'auto', run || slot]).slice(0, 48)
    const key = space + ':' + id
    let grant: Grant | Exhausted
    try {
      grant = read(row, plan)
    } catch {
      lock(row, plan, clock() >= plan.expires ? expired : denied)
      if (run) check(false, denied)
      return
    }
    if (grant.issued.includes(job)) {
      if (!run) save(row, plan, calendar(plan, clock()))
      return
    }
    check('order' in grant && row.next !== null && plan.remaining > 0 && !plan.locked, '请核对剩余次数并先恢复计划。')
    if (busy.get(key) === job) return
    check(!busy.has(key) && busy.size < 8, '自主周期任务正在确认接单，请稍后核对。')
    busy.set(key, job)
    void dispatch(row, plan, job, grant)
      .catch(() => {
        // Once claimed, leave the fail-closed pending record untouched.
        if (same(row)) save(row, { ...plan, issue: '无法确认上次工作或授权，已暂停。' })
      })
      .finally(() => busy.delete(key))
  }
  function command(row: Version, plan: AutonomousPlan, data: ScheduleCommand) {
    const { operation, client, company } = data
    const { space, id } = row
    if (operation === 'revoke' || operation === 'pause') {
      transaction(() => {
        if (operation === 'revoke') {
          revoke(space, id)
        } else {
          save(row, plan.locked ? plan : { ...plan, issue: '已暂停，恢复后按下一个时间执行。' })
          if (!plan.locked && plan.last) {
            const mark = watched(space, id)
            check(mark, denied)
            const grant: Grant | Exhausted = JSON.parse(mark)
            checkpoint(space, id, JSON.stringify({ ...grant, stopped: plan.last }))
          }
        }
      })
      if (plan.last && harness) {
        void harness
          .request({
            op: 'stop',
            client,
            company,
            id: plan.last,
            origin: originOf(id, plan.version),
          })
          .catch(() => {})
      }
      return
    }
    check(harness && !isClosed() && !plan.locked, denied)
    if (operation === 'preview') {
      check(typeof data.run === 'string')
      return trigger(row, plan, clock(), data.run)
    }
    check(operation === 'resume' && plan.remaining > 0 && clock() < plan.expires)
    check(!busy.has(space + ':' + id), '接单状态尚未更新，请稍后再核对。')
    if (row.next === null) {
      read(row, plan)
      save(row, { ...plan, issue: undefined }, Math.min(calendar(plan, clock()), plan.expires))
    }
  }
  function due(row: DueRow, plan: AutonomousPlan, now: number) {
    if (!harness || busy.size >= 8 || busy.has(row.space + ':' + row.id)) return
    if (now >= plan.expires) return lock(row, plan, expired)
    // Never make up a missed paid slot after downtime. A manual preview has
    // its own id and consumes one of the same authorized calls.
    if (now - row.next >= 60000) return save(row, plan, Math.min(calendar(plan, now), plan.expires))
    trigger(row, plan, row.next)
  }
  function close() {
    busy.clear()
    harness = undefined
  }
  return { connect, create, command, due, restrict, checkTurn, sweep, close }
}
