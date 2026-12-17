import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { generate, providerInput, chosenModel } from './gateway.mjs'
import {
  execute,
  numberedSource,
  validDelegation,
  plannerInput,
  validPlan,
  validStyle,
  participants,
  validateAccess,
} from './worker.mjs'

const validId = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const field = (v, n) => typeof v === 'string' && v.trim() && v.length <= n
const digest = (s) => createHash('sha256').update(s).digest('hex')
const terminal = new Set(['done', 'needsInput', 'failed', 'cancelled', 'uncertain'])
function check(condition, message = '请检查任务编号和授权资料') {
  if (!condition) throw Object.assign(Error(message), { name: 'DutyError' })
}
function validate(j, company, settings) {
  check(
    j &&
      validId(j.id) &&
      validId(j.target) &&
      [
        'delegate',
        'agent',
        'private',
        'mission',
        'audit',
        'reply',
        'revision',
        'article',
        'cover',
      ].includes(j.kind),
  )
  const { scope, source } = j
  check(
    scope?.company === company && validId(scope.owner) && validId(scope.task) && validId(scope.source),
  )
  check(source?.id === scope.source && field(source.name, 150) && field(source.text, 30000))
  check(field(j.role, 20) && field(j.name, 128) && field(j.prompt, j.engine === 'model' ? 1200 : 3000))
  check(['model', 'extract'].includes(j.engine))
  try {
    if (j.profile !== undefined || j.kind === 'agent' || j.kind === 'delegate')
      validateAccess(j.profile, j.kind, j.engine)
    if (j.engine === 'model')
      check(
        j.name === chosenModel(settings, j.profile, j.kind) && j.kind !== 'cover',
        '模型配置已变更，请重新授权',
      )
  } catch (e) {
    check(false, e.message)
  }
  if (j.kind === 'delegate')
    check(
      j.target === scope.task &&
        field(j.prompt, 600) &&
        validDelegation(j.delegation, scope.owner) &&
        j.plan === undefined,
      '请检查主管与协作范围',
    )
  if (j.kind === 'mission')
    check(
      j.engine === 'extract' && j.target === scope.task && validPlan(j.plan, scope.owner),
      '请检查团队派工计划',
    )
  if (j.style !== undefined && (j.kind === 'private' || j.kind === 'agent'))
    check(j.engine === 'extract' && validStyle(j.style))
  if (j.kind === 'audit') {
    try {
      numberedSource(source.text)
    } catch {
      check(false, '请检查核查资料')
    }
  }
  if (j.kind === 'agent' || j.kind === 'private' || j.kind === 'audit') check(j.target === scope.task)
  if (j.kind === 'reply') check(j.engine === 'model' && j.id === scope.task)
  if (j.kind === 'revision') check(j.id === scope.task && field(j.feedback?.note, 800))
  if (j.kind === 'article') {
    const d = j.designer
    check(
      j.target === scope.source &&
        field(j.title, 100) &&
        ['feature', 'story'].includes(j.decision?.route),
    )
    check(j.decision.route !== 'story' || field(j.decision.evidence, 800))
    check(
      d?.company === company &&
        validId(d.owner) &&
        d.owner !== scope.owner &&
        validId(d.task) &&
        d.source === scope.task,
    )
  }
}
export function rates(env) {
  const prices = [env.CONSORS_INPUT_PER_MILLION, env.CONSORS_OUTPUT_PER_MILLION]
  if (prices.every((v) => !v?.trim())) return null
  if (
    !prices.every(
      (v) => v?.trim() && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100000,
    )
  )
    throw Error('请同时配置有效的输入和输出单价，或同时留空')
  return prices.map(Number)
}
// Monetary values are integer microdollars. Only a provider request consumes
// the hard call budget. Unknown bills keep their estimated reservation.
function cost(prices, usage) {
  if (!prices || usage?.input == null || usage?.output == null) return null
  return Math.ceil(prices[0] * usage.input + prices[1] * usage.output)
}
function allocation(prices, j) {
  const bytes = Buffer.byteLength(
    providerInput({
      role: j.role,
      prompt: j.prompt,
      source: j.kind === 'delegate' ? plannerInput(j.delegation) : j.source.text,
      audit: j.kind === 'audit',
      auto: j.kind === 'agent',
    }),
  )
  return cost(prices, {
    input:
      bytes +
      Buffer.byteLength(j.profile?.system || '') +
      (j.kind === 'agent' ? 4096 : j.kind === 'audit' ? 3072 : 1024),
    output: 4096,
  })
}
function totals(rows) {
  const budget = { used: 0, held: 0, amount: 0, unknown: 0 }
  for (const r of rows) {
    if (r.called) budget.used++
    if (r.reserved) budget.held++
    if (r.called || r.reserved) {
      const amount = r.actual ?? r.estimate ?? r.reserveUSD
      if (amount == null) budget.unknown++
      else budget.amount += amount
    }
  }
  return budget
}
const defaultLimit = { calls: 0, usd: null }
export function openDuty({ path, settings, prices = null, transport = fetch, worker = execute }) {
  const db = new DatabaseSync(path)
  // Only one local process can recover or claim work in this database.
  db.exec(`PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS runs (
      space TEXT, id TEXT, receipt TEXT NOT NULL, ticket TEXT, checkpoint TEXT, result TEXT, binding TEXT,
      PRIMARY KEY(space,id));
    CREATE TABLE IF NOT EXISTS limits (space TEXT, target TEXT, value TEXT, PRIMARY KEY(space,target));
    BEGIN EXCLUSIVE; COMMIT;`)
  const pricesFor = (name) =>
    name === settings.model
      ? prices
      : Object.hasOwn(settings.extraRates, name)
        ? settings.extraRates[name]
        : null
  const binding = digest(
    JSON.stringify([
      settings.model,
      settings.endpoint,
      prices,
      ...(settings.models.length > 1 ? [settings.models, settings.extraRates] : []),
    ]),
  )
  const one = (space, id) => db.prepare('SELECT * FROM runs WHERE space=? AND id=?').get(space, id)
  const list = (space) =>
    db
      .prepare('SELECT receipt FROM runs WHERE space=? ORDER BY rowid DESC')
      .all(space)
      .map((x) => JSON.parse(x.receipt))
  const limits = (space) =>
    Object.fromEntries(
      db
        .prepare('SELECT * FROM limits WHERE space=?')
        .all(space)
        .map((r) => [r.target, JSON.parse(r.value)]),
    )
  const save = (space, r) => {
    r.updated = Date.now()
    db.prepare('UPDATE runs SET receipt=? WHERE space=? AND id=?').run(JSON.stringify(r), space, r.id)
  }
  const finish = (space, r, status, message, result) => {
    Object.assign(r, { updated: Date.now(), status, message, reserved: false })
    db.prepare(
      `UPDATE runs SET receipt=?, ticket=NULL, result=?, checkpoint=CASE WHEN ? THEN NULL ELSE checkpoint END
                WHERE space=? AND id=?`,
    ).run(JSON.stringify(r), result ? JSON.stringify(result) : null, Number(!!result), space, r.id)
  }
  function reserve(space, r) {
    const rows = list(space)
    const caps = limits(space)
    for (const target of ['', r.target]) {
      const cap = caps[target] ?? (target ? null : defaultLimit)
      if (!cap) continue
      const t = totals(target ? rows.filter((other) => other.target === target) : rows)
      if (t.used + t.held >= cap.calls)
        return (target ? '项目' : '公司') + '调用额度已用完，尚未发送资料。'
      if (cap.usd !== null) {
        if (r.reserveUSD == null || t.unknown) return '有未知费用或单价未配置，无法预估本次金额。'
        if (t.amount + r.reserveUSD > cap.usd)
          return (target ? '项目' : '公司') + '剩余预算不足以预留本次费用。'
      }
    }
    r.reserved = true
  }
  let active,
    closed = false,
    scheduled = false
  const wake = () => {
    if (active || scheduled || closed) return
    scheduled = true
    setImmediate(() => {
      scheduled = false
      if (!closed)
        void drain().catch(() => {
          console.error('后台读写失败，请检查磁盘后重启服务。')
          close()
        })
    })
  }
  function queue(space, r) {
    r.message = r.engine === 'model' ? reserve(space, r) : undefined
    r.status = r.message ? 'budget' : 'queued'
    save(space, r)
    wake()
  }
  async function drain() {
    const row = db
      .prepare(
        "SELECT * FROM runs WHERE ticket IS NOT NULL AND json_extract(receipt,'$.status')='queued' ORDER BY rowid LIMIT 1",
      )
      .get()
    if (!row) return
    const { space } = row,
      r = JSON.parse(row.receipt),
      j = JSON.parse(row.ticket),
      controller = new AbortController()
    active = { space, id: r.id, controller }
    const { signal } = controller
    r.started ??= Date.now()
    r.status = row.checkpoint ? 'designing' : 'running'
    save(space, r)
    let failure
    try {
      const result = await worker(j, signal, {
        written: JSON.parse(row.checkpoint) || undefined,
        checkpoint(written) {
          signal.throwIfAborted()
          r.status = 'designing'
          r.updated = written.at
          db.prepare('UPDATE runs SET receipt=?, checkpoint=? WHERE space=? AND id=?').run(
            JSON.stringify(r),
            JSON.stringify(written),
            space,
            r.id,
          )
        },
        async generate(data) {
          signal.throwIfAborted()
          if (!r.reserved || r.called || row.binding !== binding)
            throw Error('模型授权无效，请重新提交。')
          Object.assign(r, { status: 'calling', reserved: false, called: Date.now() })
          // Commit the irreversible boundary before opening the connection.
          save(space, r)
          try {
            const out = await generate(
              settings,
              {
                ...data,
                profile: j.profile,
                planning: j.kind === 'delegate',
                auto: j.kind === 'agent',
                audit: j.kind === 'audit',
                reply: j.kind === 'reply',
              },
              signal,
              transport,
            )
            r.usage = out.usage
            r.estimate = cost(pricesFor(j.name), r.usage)
            return out
          } catch (e) {
            failure = e
            r.usage = e.usage
            r.estimate = cost(pricesFor(j.name), e.usage)
            throw e
          }
        },
      })
      if (!signal.aborted && j.kind === 'delegate' && result.output.plan)
        r.team = participants(result.output.plan).map((m) => m.id)
      if (!signal.aborted)
        finish(
          space,
          r,
          result.output.need ? 'needsInput' : 'done',
          result.output.need ? result.output.body : undefined,
          result,
        )
    } catch (e) {
      if (!signal.aborted)
        finish(
          space,
          r,
          failure?.uncertain ? 'uncertain' : 'failed',
          String(failure?.message || e.message || '执行中断').slice(0, 420),
        )
    }
    active = undefined
    wake()
  }
  for (const row of db
    .prepare('SELECT space,receipt,checkpoint,binding FROM runs WHERE ticket IS NOT NULL')
    .all()) {
    const r = JSON.parse(row.receipt)
    if (r.called && !row.checkpoint)
      finish(row.space, r, 'uncertain', '服务中断，模型请求结果待核对。请先检查账单，未自动重发。')
    else if (!row.checkpoint && r.engine === 'model' && row.binding !== binding)
      finish(row.space, r, 'failed', '模型、接口或单价发生变化，请重新授权。')
    else if (r.status !== 'budget') {
      r.status = 'queued'
      save(row.space, r)
    }
  }
  wake()
  function request(data) {
    const { client, company, action, id, target, ticket, pending = [], ack = [] } = data || {}
    check(typeof client === 'string' && /^[a-f0-9]{48}$/.test(client) && validId(company))
    const space = digest(client + '|' + company)
    check(Array.isArray(pending) && pending.every(validId) && Array.isArray(ack) && ack.every(validId))
    if (action === 'submit') {
      validate(ticket, company, settings)
      if (!one(space, ticket.id)) {
        const { id, kind, scope, target, name, engine } = ticket
        const r = {
          id,
          kind,
          target,
          owner: scope.owner,
          team:
            kind === 'delegate'
              ? [scope.owner, ...ticket.delegation.pool.map((p) => p.member.id)]
              : kind === 'mission'
                ? participants(ticket.plan).map((m) => m.id)
                : undefined,
          designer: ticket.designer?.owner,
          name,
          engine,
          created: Date.now(),
          reserveUSD: engine === 'model' ? allocation(pricesFor(name), ticket) : 0,
        }
        // No await between checking the remaining budget and committing the reservation.
        if (engine === 'model') r.message = reserve(space, r)
        r.status = r.message ? 'budget' : 'queued'
        r.updated = r.created
        db.prepare('INSERT INTO runs(space,id,receipt,ticket,binding) VALUES(?,?,?,?,?)').run(
          space,
          id,
          JSON.stringify(r),
          JSON.stringify(ticket),
          binding,
        )
        wake()
      }
    } else if (action === 'limit') {
      check(target === '' || validId(target))
      const { calls, usd } = data
      check(
        Number.isInteger(calls) &&
          calls >= 0 &&
          calls <= 100000 &&
          (usd === null || (Number.isSafeInteger(usd) && usd >= 0 && usd <= 1e12)),
        '请检查预算上限',
      )
      db.prepare('INSERT OR REPLACE INTO limits VALUES (?,?,?)').run(
        space,
        target,
        JSON.stringify({ calls, usd }),
      )
    } else if (['resume', 'stop', 'bill'].includes(action)) {
      check(validId(id))
      const row = one(space, id)
      if (!row && action === 'stop') {
        // Even if stop races ahead of submit, this id cannot be admitted later.
        const tombstone = { id, status: 'cancelled', updated: Date.now() }
        db.prepare('INSERT INTO runs(space,id,receipt) VALUES(?,?,?)').run(
          space,
          id,
          JSON.stringify(tombstone),
        )
      } else {
        check(row, '没有找到本次执行')
        const r = JSON.parse(row.receipt)
        if (action === 'resume' && r.status === 'budget') queue(space, r)
        if (action === 'bill') {
          check(
            terminal.has(r.status) &&
              r.called &&
              Number.isSafeInteger(data.usd) &&
              data.usd >= 0 &&
              data.usd <= 1e12,
            '请按实际账单填写金额',
          )
          r.actual = data.usd
          db.prepare('UPDATE runs SET receipt=? WHERE space=? AND id=?').run(
            JSON.stringify(r),
            space,
            r.id,
          )
        }
        if (action === 'stop' && !terminal.has(r.status)) {
          if (active?.id === id && active.space === space) active.controller.abort()
          finish(
            space,
            r,
            'cancelled',
            r.called ? '请求已发出，请核对模型账单。' : '已停止，未调用模型。',
          )
        }
      }
    } else check(action === 'sync')
    for (const id of ack)
      db.prepare(
        'UPDATE runs SET result=NULL, checkpoint=NULL WHERE space=? AND id=? AND ticket IS NULL',
      ).run(space, id)
    const rows = list(space),
      caps = limits(space)
    rows.sort((a, b) => b.updated - a.updated)
    const jobs = rows.map((r) => {
      if (!pending.includes(r.id) || !terminal.has(r.status)) return r
      const row = one(space, r.id)
      return {
        ...r,
        result: JSON.parse(row.result) || undefined,
        written: JSON.parse(row.checkpoint) || undefined,
      }
    })
    return { jobs, limits: { '': defaultLimit, ...caps }, totals: totals(rows), prices }
  }
  function close() {
    if (closed) return
    closed = true
    active?.controller.abort()
    db.close()
  }
  return { request, close }
}
