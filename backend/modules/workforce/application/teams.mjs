// Durable team coordinator. The browser sends one authorized snapshot. The
// planner, draft, tool follow-up and review slots have stable names independent
// of completion order. Replay uses the committed responses, not another call.
import { createHash, randomBytes } from 'node:crypto'
import { chosenModel, generate } from '../../../application/generation.mjs'
import * as runner from '../../../generated/worker.mjs'
import { openPool } from './dispatch.mjs'
import { preferenceOf, preferenceDigest, verifyPreference, withSession } from './session-grant.mjs'

const uid = () => randomBytes(16).toString('hex')
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Legacy rows contain the validated ticket directly, with no preference grant.
function unpack(input) {
  const value = JSON.parse(input)
  return value.order ? { ticket: value } : value
}

export function openTeams({
  sessions,
  db,
  settings,
  binding,
  transport,
  pricesFor,
  cost,
  allocation,
  reserve,
  one,
  check,
  fatal,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS team_runs (
    space TEXT NOT NULL, id TEXT NOT NULL, input TEXT, summary TEXT, slots TEXT, delivery TEXT, binding TEXT,
    PRIMARY KEY(space,id));
    CREATE INDEX IF NOT EXISTS team_live ON team_runs(space) WHERE input IS NOT NULL;
    CREATE INDEX IF NOT EXISTS team_ready ON team_runs(json_extract(summary,'$.status')) WHERE input IS NOT NULL;`)
  const insert = db.prepare(
    'INSERT INTO team_runs(space,id,input,summary,slots,binding) VALUES (?,?,?,?,?,?)',
  )
  const checkpoint = db.prepare('UPDATE team_runs SET summary=?, slots=? WHERE space=? AND id=?')
  const finish = db.prepare(
    'UPDATE team_runs SET input=NULL,summary=NULL,slots=NULL,delivery=? WHERE space=? AND id=?',
  )
  const delivered = db.prepare(
    'SELECT delivery FROM team_runs WHERE space=? AND delivery IS NOT NULL ORDER BY rowid',
  )
  const receive = db.prepare(
    'UPDATE team_runs SET delivery=NULL WHERE space=? AND id=? AND delivery IS NOT NULL',
  )
  // Preserve the call's original position in the ledger across phase changes.
  const call = db.prepare(`INSERT INTO runs(space,id,receipt) VALUES(?,?,?)
    ON CONFLICT(space,id) DO UPDATE SET receipt=excluded.receipt`)
  const summaries = db.prepare(
    'SELECT summary FROM team_runs WHERE space=? AND input IS NOT NULL ORDER BY rowid',
  )
  const getTeam = db.prepare('SELECT * FROM team_runs WHERE space=? AND id=? AND input IS NOT NULL')
  const next = db.prepare(`SELECT * FROM team_runs
    WHERE input IS NOT NULL AND json_extract(summary,'$.status')='running'
      AND space || ':' || id NOT IN (SELECT value FROM json_each(?))
    ORDER BY rowid LIMIT 1`)
  function restore(row) {
    if (!row) return
    return {
      id: row.id,
      space: row.space,
      summary: JSON.parse(row.summary),
      slots: JSON.parse(row.slots),
      ...unpack(row.input),
    }
  }
  const pool = openPool(
    (active) => restore(next.get(JSON.stringify(active.map(({ space, id }) => space + ':' + id)))),
    executeTeam,
    fatal,
  )
  const persist = ({ summary, slots, space }) =>
    checkpoint.run(JSON.stringify(summary), JSON.stringify(slots), space, summary.id)
  const receipt = (space, id) => JSON.parse(one(space, id).receipt)
  const saveCall = (space, r) => {
    r.updated = Date.now()
    call.run(space, r.id, JSON.stringify(r))
  }
  function atomic(work) {
    db.exec('BEGIN IMMEDIATE')
    try {
      work()
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  function terminal(team, status, message, delivery) {
    const { space, summary: s, ticket, slots } = team
    pool.cancel(space, s.id)
    const result = delivery || {
      company: ticket.company,
      run: {
        id: s.id,
        goal: s.goal,
        lead: s.lead,
        source: s.source,
        size: s.size,
        created: s.created,
        ended: Math.max(Date.now(), s.created),
        calls: s.calls,
        steps: s.steps,
        status,
        engine: s.engine,
        message,
      },
    }
    result.run.calls = s.calls
    atomic(() => {
      for (const slot of Object.values(slots)) {
        const r = receipt(space, slot.id)
        if (['budget', 'calling', 'queued'].includes(r.status)) {
          r.reserved = false
          r.status = r.called ? 'uncertain' : 'cancelled'
          r.message = r.called ? '执行已停止，已发出的请求需核对账单。' : '协作已停止，未发送此项。'
          saveCall(space, r)
        }
      }
      // Erase the grant, raw source, role prompts and intermediate model
      // responses. Only the domain result survives until the browser ACK.
      finish.run(JSON.stringify(result), space, s.id)
    })
  }

  function pause(team) {
    const s = team.summary
    // A queued decision holds budget but has not contacted the provider.
    const outstanding = Object.values(team.slots).filter(
      (x) => x.body === undefined && receipt(team.space, x.id).status !== 'queued',
    )
    if (!outstanding.length) return false
    const uncertain = outstanding.some((x) => receipt(team.space, x.id).status !== 'budget')
    s.status = uncertain ? 'interrupted' : 'budget'
    s.phase = uncertain ? '请求中断，待核对' : '等待额度'
    s.message = uncertain
      ? '失败或中断的请求可能已计费。请先核对账单，确认后才会重新请求未完成的步骤。'
      : '请在秘书简报调整预算，再继续本次授权。已完成的步骤不会重复请求。'
    s.confirmation = uid()
    persist(team)
    return true
  }

  async function ask(team, owner, prompt, source, signal, kind, target, slot) {
    signal.throwIfAborted()
    const { ticket, summary: s, slots, space } = team
    const person = ticket.profiles.find((p) => p.id === owner)
    check(person && kind === 'private' && target === s.id, '协作范围已更改。')
    const { profile, role } = person
    const name = chosenModel(settings, profile, kind)
    const fingerprint = hash([owner, name, role, prompt, source])
    const saved = slots[slot]
    if (saved) {
      check(saved.fingerprint === fingerprint, '工作步骤与检查点不匹配，请重新授权。')
      if (saved.body !== undefined) return saved.body
    }
    check(s.calls < 15, '本次协作已到 15 次请求上限。')
    function approvedPreference() {
      const preference = preferenceOf(sessions, space, owner)
      try {
        verifyPreference(team.preferences?.[owner], preference)
      } catch (error) {
        terminal(team, 'failed', error.message)
        throw error
      }
      return preference
    }
    const preference = approvedPreference()
    const previous = saved && receipt(space, saved.id)
    const r =
      previous?.status === 'budget' || previous?.status === 'queued'
        ? previous
        : {
            id: uid(),
            kind,
            owner,
            target,
            name,
            engine: 'model',
            created: Date.now(),
            teamRun: s.id,
            reserveUSD: allocation(
              pricesFor(name),
              {
                profile,
                role,
                prompt,
                source: { text: source },
                kind,
              },
              preference,
            ),
          }
    slots[slot] = { id: r.id, fingerprint }
    // Reserve before queueing. A cached or budget-blocked step consumes no
    // employee turn. A queued grant survives restart without reserving twice.
    if (!r.reserved) {
      r.message = reserve(space, r)
      r.status = r.message ? 'budget' : 'queued'
      atomic(() => {
        saveCall(space, r)
        persist(team)
      })
      if (r.message) throw Error(r.message)
    }
    return withSession(
      sessions,
      { space, owner, kind: 'team', id: r.id, signal },
      async (context) => {
        signal.throwIfAborted()
        const sessionPreference = approvedPreference()
        check(s.calls < 15, '本次协作已到 15 次请求上限。')
        if (context) {
          r.sessionId = context.id
          r.sessionTurn = context.turns
        }
        r.reserved = false
        r.status = 'calling'
        r.called = Date.now()
        r.started = r.called
        s.calls++
        atomic(() => {
          saveCall(space, r)
          persist(team)
        })
        let response
        try {
          response = await generate(
            settings,
            { role, prompt, source, profile, sessionPreference },
            signal,
            transport,
          )
        } catch (e) {
          signal.throwIfAborted()
          r.usage = e.usage
          r.estimate = cost(pricesFor(name), e.usage)
          r.status = e.uncertain ? 'uncertain' : 'failed'
          r.message = String(e.message || '模型请求未完成').slice(0, 420)
          saveCall(space, r)
          throw e
        }
        signal.throwIfAborted()
        r.usage = response.usage
        r.estimate = cost(pricesFor(name), r.usage)
        r.status = 'done'
        slots[slot].body = response.body
        s.cached++
        atomic(() => {
          saveCall(space, r)
          persist(team)
        })
        return response.body
      },
    )
  }
  async function executeTeam(team, signal) {
    const { ticket, summary: s } = team
    const out = await runner
      .runTeam(
        ticket,
        s.created,
        signal,
        (...args) => ask(team, ...args),
        (steps, phase) => {
          signal.throwIfAborted()
          s.steps = steps
          s.phase = phase
          persist(team)
        },
      )
      .catch((error) => {
        if (!signal.aborted) throw error
      })
    if (signal.aborted) return
    if (out.run.status === 'failed' && s.calls < 15 && pause(team)) return
    terminal(team, out.run.status, out.run.message, out)
  }
  function admit(space, company, ticket) {
    try {
      runner.prepareTeam(ticket, company)
      if (ticket.order.engine === 'model') {
        for (const p of ticket.profiles) chosenModel(settings, p.profile, 'private')
      }
    } catch (e) {
      check(false, e instanceof TypeError ? '请核对后台协作授权。' : e.message)
    }
    const { id, order, profiles } = ticket
    const existing = db.prepare('SELECT input FROM team_runs WHERE space=? AND id=?').get(space, id)
    if (existing) {
      check(
        !existing.input || hash(unpack(existing.input).ticket) === hash(ticket),
        '同一协作的授权资料已更改，请核对原记录。',
      )
      return
    }
    const members = profiles.map((p) => p.id)
    for (const row of summaries.iterate(space)) {
      check(
        !JSON.parse(row.summary).members.some((id) => members.includes(id)),
        '选中成员正在参与后台协作。',
      )
    }
    const summary = {
      id,
      goal: order.goal,
      lead: order.lead,
      source: order.source.name,
      size: order.source.text.length,
      engine: order.engine,
      created: Date.now(),
      members,
      steps: [],
      calls: 0,
      cached: 0,
      status: 'running',
      phase: '准备分工',
    }
    const preferences =
      order.engine === 'model'
        ? Object.fromEntries(
            members.map((owner) => [owner, preferenceDigest(preferenceOf(sessions, space, owner))]),
          )
        : undefined
    const input = { ticket, preferences }
    insert.run(space, id, JSON.stringify(input), JSON.stringify(summary), '{}', binding)
    pool.wake()
  }
  function command(space, company, data) {
    if (data.operation === 'create') return admit(space, company, data.ticket)
    check(typeof data.id === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(data.id))
    const team = restore(getTeam.get(space, data.id))
    if (data.operation === 'stop') {
      if (team) terminal(team, 'stopped', '已停止本次后台协作。已发出的模型请求可能计费。')
      else db.prepare('INSERT OR IGNORE INTO team_runs(space,id) VALUES (?,?)').run(space, data.id)
      return
    }
    check(team && data.operation === 'resume', '协作已结束，请同步查看。')
    const s = team.summary
    check(
      s.status === 'budget' || (s.status === 'interrupted' && data.confirmation === s.confirmation),
      '请核对中断记录后重新确认。',
    )
    s.status = 'running'
    s.phase = s.cached ? '从已完成步骤继续' : '准备分工'
    delete s.message
    delete s.confirmation
    persist(team)
    pool.wake()
  }

  // Restart from a bounded page of identifiers. Paused teams retain only
  // their SQLite records, including drafts and grants required for replay.
  const batch = db.prepare(`SELECT rowid,space,id FROM team_runs
    WHERE input IS NOT NULL AND rowid>? ORDER BY rowid LIMIT 128`)
  let cursor = 0
  for (;;) {
    const rows = batch.all(cursor)
    if (!rows.length) break
    for (const { space, id } of rows) {
      const row = getTeam.get(space, id)
      const team = restore(row)
      if (team.summary.engine === 'model' && row.binding !== binding) {
        terminal(team, 'failed', '模型、接口或单价已更改，请重新授权。')
        continue
      }
      for (const slot of Object.values(team.slots)) {
        const r = receipt(space, slot.id)
        if (r.status === 'calling') {
          r.status = 'uncertain'
          r.message = '服务中断，未自动重发。请核对账单后在团队协作中决定是否重试。'
          saveCall(space, r)
        }
      }
      pause(team)
    }
    cursor = rows.at(-1).rowid
  }
  pool.wake()
  return {
    command,
    snapshot(space, ack) {
      for (const id of ack) receive.run(space, id)
      const teams = Array.from(summaries.iterate(space), (row) => JSON.parse(row.summary))
      const teamDeliveries = Array.from(delivered.iterate(space), (row) => JSON.parse(row.delivery))
      return {
        ...(teams.length ? { teams } : {}),
        ...(teamDeliveries.length ? { teamDeliveries } : {}),
      }
    },
    close: pool.close,
  }
}
