import { createHash } from 'node:crypto'
import { validAgent } from '../../../generated/worker.mjs'
import { routeFor } from '../../../providers/model-routes.mjs'
import { preferenceOf } from './session-grant.mjs'

const week = 7 * 86400000
const digest = (s) => createHash('sha256').update(s).digest('hex')
const hash = (v) => digest(JSON.stringify(v))
const code = (s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s)
const field = (s, n, optional = false) =>
  typeof s === 'string' &&
  (optional || !!s.trim()) &&
  s.length <= n &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s)
const denied = '周期授权或模型配置已变化，请撤销后重新授权。'
const expired = '周期授权已过期，请撤销后重新授权。'
const pending = '接单结果待核对，未自动重发。'
const originOf = (id, version) => ({ kind: 'schedule', id, version })
const providerPin = (route) => hash([route.endpoint, route.model, route.key, route.prices])

// Only a single model employee and built-in tools are eligible. Credential
// pins stay private. The public version binds the exact user-confirmed input.
function authorization(check, input, settings) {
  const { title, time, count, order } = input
  check(
    input.authorized === true &&
      input.engine === 'model' &&
      field(title, 60) &&
      typeof time === 'string' &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(time) &&
      Number.isInteger(count) &&
      count >= 1 &&
      count <= 7 &&
      order?.approved === true &&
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
  const person = order.employees[0]
  const route = order.routes[0]
  check(
    code(owner) &&
      person?.id === owner &&
      field(person.name, 60) &&
      field(person.role, 60) &&
      validAgent(person.profile) &&
      person.profile.model !== null &&
      person.profile.tools.includes('draft_markdown') &&
      field(goal, 1200) &&
      field(source, 12000, true) &&
      Number.isInteger(limit) &&
      limit >= 1 &&
      limit <= 24 &&
      Array.isArray(preferences) &&
      preferences.length <= 1 &&
      preferences.every((p) => p?.owner === owner && field(p.text, 400, true)),
  )
  const alias = person.profile.model || settings.model
  check(settings.model && settings.models.includes(alias), denied)
  const provider = routeFor(settings, alias)
  const destination = new URL(provider.endpoint).origin
  check(
    route?.owner === owner &&
      route.alias === alias &&
      route.model === provider.model &&
      route.destination === destination,
    denied,
  )
  const employee = { id: owner, name: person.name, role: person.role, profile: person.profile }
  return {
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
      preferences: [{ owner, text: preferences[0]?.text ?? '' }],
    },
  }
}

// A claim is durable before handing control to the employee domain. We never
// hold a transaction across the two stores or replay an unacknowledged claim.
export function openRecurring({
  db,
  settings,
  sessions,
  isClosed,
  clock,
  transaction,
  calendar,
  check,
  one,
  all,
  watched,
  checkpoint,
  insert,
}) {
  const update = db.prepare('UPDATE schedules SET plan=?,next=? WHERE space=? AND id=?')
  const clear = db.prepare('DELETE FROM watch_checks WHERE space=? AND id=?')
  const revoke = db.prepare(
    'UPDATE schedules SET plan=NULL,source=NULL,next=NULL WHERE space=? AND id=?',
  )
  const page = db.prepare(
    'SELECT rowid,space,id,plan,next FROM schedules WHERE rowid>? ORDER BY rowid LIMIT 128',
  )
  let cursor = 0
  let sweptAt
  const busy = new Map()
  let harness
  function connect(service) {
    check(!isClosed() && !harness && typeof service?.request === 'function')
    harness = service
  }
  function save(row, plan, next = null) {
    update.run(JSON.stringify(plan), next, row.space, row.id)
  }
  function lock(row, plan, issue) {
    transaction(() => {
      save(row, { ...plan, issue, locked: true })
      clear.run(row.space, row.id)
    })
  }
  // Paused, unacknowledged and exhausted grants have no next date. Sweep
  // one bounded rowid page per tick, including tombstones in the page limit.
  function sweep(now) {
    if (!harness || (sweptAt !== undefined && now >= sweptAt && now - sweptAt < 5000)) return
    sweptAt = now
    const rows = page.all(cursor)
    for (const row of rows) {
      if (row.next !== null || !row.plan) continue
      const plan = JSON.parse(row.plan)
      if (plan.mode === 'autonomous' && !plan.locked && now >= plan.expires)
        lock(row, plan, expired)
    }
    cursor = rows.length === 128 ? rows.at(-1).rowid : 0
  }
  function create(space, company, id, client, input, row) {
    check(harness && !isClosed(), '自主周期服务未就绪。')
    const { title, time, count } = input
    const { pin, order } = authorization(check, input, settings)
    check(
      (input.order.id === undefined || input.order.id === id) &&
        (input.order.origin === undefined ||
          (input.order.origin?.kind === 'schedule' && input.order.origin.id === id)),
    )
    const { owner, limit } = order
    check(preferenceOf(sessions, space, owner) === order.preferences[0].text, denied)
    const version = hash([space, id, title, time, count, order])
    if (row) {
      check(
        row.plan && JSON.parse(row.plan).version === version,
        '计划已变更或撤销，请核对原记录。',
      )
      return
    }
    const created = clock()
    const plan = {
      mode: 'autonomous',
      owner,
      title,
      prompt: '自主工作单',
      cadence: 'daily',
      time,
      weekday: 0,
      created,
      expires: created + week,
      count,
      remaining: count,
      limit,
      version,
    }
    // The join key is unique per schedule. As with watch mode the checkpoint
    // is private, never selected into the browser's company ledger.
    const grant = { client, company, pin, order, issued: [] }
    transaction(() => {
      insert.run(
        space,
        id,
        JSON.stringify(plan),
        '自主周期任务，请使用新版服务。',
        calendar(plan, created),
      )
      checkpoint.run(space, id, JSON.stringify(grant))
    })
  }
  function read(row, plan) {
    const { space, id } = row
    const { title, time, count, version } = plan
    const grant = JSON.parse(watched.get(space, id)?.mark ?? 'null')
    check(
      Array.isArray(grant?.issued) &&
        grant.issued.length === count - plan.remaining &&
        grant.issued.at(-1) === plan.last &&
        clock() < plan.expires,
      denied,
    )
    if (plan.remaining === 0) {
      check(
        grant.version === version &&
          settings.models.includes(grant.alias) &&
          providerPin(routeFor(settings, grant.alias)) === grant.pin &&
          hash(preferenceOf(sessions, space, plan.owner)) === grant.preference,
        denied,
      )
      return grant
    }
    check(digest(grant.client + '|' + grant.company) === space, denied)
    const { pin, order } = authorization(
      check,
      {
        title,
        time,
        count,
        engine: 'model',
        authorized: true,
        order: grant.order,
      },
      settings,
    )
    check(
      pin === grant.pin &&
        order.owner === plan.owner &&
        hash([space, id, title, time, count, order]) === version &&
        preferenceOf(sessions, space, plan.owner) === order.preferences[0].text,
      denied,
    )
    return { ...grant, order }
  }
  function restrict(space, people) {
    for (const row of all.all(space)) {
      const plan = JSON.parse(row.plan)
      if (plan.mode !== 'autonomous' || plan.locked) continue
      let valid = false
      try {
        const grant = read({ ...row, space }, plan)
        const fingerprint = grant.order ? hash(grant.order.employees[0]) : grant.employee
        valid = people.some((p) => p?.id === plan.owner && p.hash === fingerprint)
      } catch {
        // Missing, stale or incompatible confirmations fail closed.
      }
      if (!valid) lock({ ...row, space }, plan, clock() >= plan.expires ? expired : denied)
    }
  }

  function checkTurn(space, root, owner, target) {
    if (!/^scm_[0-9a-f]{48}$/.test(root)) return
    // The trusted employee adapter maps scheduled roots to the original
    // plan target. Both the plan and its grant are primary-key lookups.
    const row = one.get(space, target)
    const plan = row?.plan && JSON.parse(row.plan)
    check(
      plan?.mode === 'autonomous' &&
        plan.last === root &&
        plan.owner === owner &&
        !plan.locked &&
        clock() < plan.expires,
      denied,
    )
    const grant = read(row, plan)
    check(grant.stopped !== root, denied)
  }
  function same(row) {
    if (isClosed()) return false
    const live = one.get(row.space, row.id)
    return live?.plan === row.plan && live.next === row.next
  }
  async function dispatch(row, plan, job, grant) {
    const { space, id } = row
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
      const previous = reply.items?.[0]
      if (
        previous?.id !== plan.last ||
        previous.owner !== plan.owner ||
        previous.origin?.version !== plan.version ||
        previous.open !== false ||
        !['done', 'stopped'].includes(previous.phase)
      ) {
        save(row, { ...plan, issue: '上次工作尚未完成或需人工核对，已暂停。' })
        return
      }
      grant = read(row, plan)
    }
    const claim = { ...plan, last: job, remaining: plan.remaining - 1, issue: pending }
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
      checkpoint.run(space, id, JSON.stringify(stored))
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
    if (ack?.id !== job || ack?.accepted !== true) return
    const now = clock()
    if (now >= plan.expires) return lock(row, claim, expired)
    const next = claim.remaining ? Math.min(calendar(plan, now), plan.expires) : null
    claim.issue = next ? undefined : '授权次数已用完。'
    save(row, claim, next)
  }
  function trigger(row, plan, slot, run) {
    const { space, id } = row
    const job = 'scm_' + hash([space, id, run ? 'preview' : 'auto', run || slot]).slice(0, 48)
    const key = space + ':' + id
    let grant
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
    check(row.next !== null && plan.remaining > 0 && !plan.locked, '请核对剩余次数并先恢复计划。')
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
  function command(row, data) {
    const { operation, client, company } = data
    const { space, id } = row
    const plan = JSON.parse(row.plan)
    if (operation === 'revoke' || operation === 'pause') {
      transaction(() => {
        if (operation === 'revoke') {
          clear.run(space, id)
          revoke.run(space, id)
        } else {
          save(row, plan.locked ? plan : { ...plan, issue: '已暂停，恢复后按下一个时间执行。' })
          if (!plan.locked && plan.last) {
            const grant = JSON.parse(watched.get(space, id).mark)
            checkpoint.run(space, id, JSON.stringify({ ...grant, stopped: plan.last }))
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
    if (operation === 'preview') return trigger(row, plan, clock(), data.run)
    check(operation === 'resume' && plan.remaining > 0 && clock() < plan.expires)
    check(!busy.has(space + ':' + id), '接单状态尚未更新，请稍后再核对。')
    if (row.next === null) {
      read(row, plan)
      save(row, { ...plan, issue: undefined }, Math.min(calendar(plan, clock()), plan.expires))
    }
  }
  function due(row, plan, now) {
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
