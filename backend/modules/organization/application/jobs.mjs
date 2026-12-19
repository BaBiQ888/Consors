// The station only executes an explicitly authorized, bounded local Pi extract.
// Each durable row belongs to the authenticated account, not a supplied company.
import { transaction } from '../persistence/transaction.mjs'
import { createHash, randomBytes } from 'node:crypto'
import { execute } from '../../../generated/worker.mjs'

function check(test, status = 400, message = '请检查云端任务编号和请求内容。') {
  if (!test) throw Object.assign(Error(message), { name: 'CloudError', status })
}
const validId = (id) => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id)
const valid = (text, max) =>
  typeof text === 'string' &&
  text.length <= max &&
  text.trim() &&
  text.isWellFormed() &&
  !/[\x00-\x08\x0b-\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)
const single = (text, max) => valid(text, max) && !/[\r\n\t]/.test(text)
const exact = (obj, fields) =>
  !!obj &&
  typeof obj === 'object' &&
  !Array.isArray(obj) &&
  Object.keys(obj).length === fields.length &&
  fields.every((k) => Object.hasOwn(obj, k))
const day = 86400000
const leaseTime = 30000
const columns = 'id,title,goal,size,created,due,updated,status,work,revision'
const visible = "status <> 'deleted'"
function show(row) {
  const { work, revision, body, ...summary } = row
  if (work) summary.workspaceRef = { id: work, version: revision }
  if (body) summary.body = body
  return summary
}

export function openM40(db, clock = Date.now, assertWorkspaceRef) {
  if (db.dialect !== 'postgres') db.exec(`CREATE TABLE IF NOT EXISTS m40_jobs(
    owner TEXT NOT NULL REFERENCES cloud_users(id),
    id TEXT NOT NULL, signature TEXT, status TEXT NOT NULL,
    title TEXT, goal TEXT, input TEXT, size INTEGER, body TEXT,
    work TEXT, revision INTEGER,
    created INTEGER NOT NULL, due INTEGER NOT NULL, updated INTEGER NOT NULL,
    lease TEXT, until INTEGER, PRIMARY KEY(owner,id)
  );
  CREATE INDEX IF NOT EXISTS m40_due ON m40_jobs(status,due);
  CREATE INDEX IF NOT EXISTS m40_owner ON m40_jobs(owner,created);
  CREATE INDEX IF NOT EXISTS m40_deleted ON m40_jobs(updated) WHERE status='deleted';`)
  const detail = db.prepare(
    `SELECT ${columns},body FROM m40_jobs WHERE owner=? AND id=? AND ${visible}`,
  )
  const list = db.prepare(
    `SELECT ${columns} FROM m40_jobs WHERE owner=? AND ${visible} ORDER BY created DESC,rowid DESC`,
  )
  const ready = db.prepare(`
    UPDATE m40_jobs SET status='running',lease=?,until=?,updated=?
    WHERE rowid=(SELECT rowid FROM m40_jobs
      WHERE (status='queued' AND due<=?) OR (status='running' AND until<=?)
      ORDER BY due,rowid LIMIT 1${db.dialect === 'postgres' ? ' FOR UPDATE SKIP LOCKED' : ''})
    RETURNING owner,id,title,goal,input`)
  const finish =
    db.prepare(`UPDATE m40_jobs SET status=?,body=?,updated=?,lease=NULL,until=NULL,input=NULL
    WHERE owner=? AND id=? AND status='running' AND lease=?`)
  const unclaim = db.prepare(`UPDATE m40_jobs SET status='queued',lease=NULL,until=NULL
    WHERE owner=? AND id=? AND status='running' AND lease=?`)
  let active = null
  let stopped = false
  let healthy = false
  let last = 0

  function lookup(owner, id) {
    const row = detail.get(owner, id)
    check(row, 404, '找不到可访问的云端任务，请刷新列表。')
    return row
  }
  function create(data, owner) {
    const { id, title, goal, text, delay, confirmed, workspaceRef: ref } = data
    check(
      confirmed === true && [0, 60, 3600, 86400].includes(delay),
      400,
      '请核对本次资料、时间和授权。',
    )
    check(
      single(title, 150) && single(goal, 300) && valid(text, 12000) && !text.includes('\ufffd'),
      400,
      '标题最多 150 字，目标最多 300 字，正文最多 12000 字。请移除控制字符。',
    )
    if (ref !== undefined)
      check(
        exact(ref, ['id', 'version']) &&
          validId(ref.id) &&
          Number.isSafeInteger(ref.version) &&
          ref.version > 0,
        400,
        '协作工作单引用无效。',
      )
    const signature = createHash('sha256')
      .update(JSON.stringify([title, goal, text, delay, ref?.id, ref?.version]))
      .digest('hex')
    const now = clock()
    return transaction(db, () => {
      const prior = db
        .prepare('SELECT signature FROM m40_jobs WHERE owner=? AND id=?')
        .get(owner, id)
      if (prior) {
        check(signature === prior.signature, 409, '编号已使用或记录已删除，请刷新并重新确认。')
      } else {
        if (ref) {
          check(typeof assertWorkspaceRef === 'function', 409, '请在支持协作的同步站重新派工。')
          assertWorkspaceRef(db, owner, ref)
        }
        const quota = db
          .prepare(
            `SELECT
          count(*) FILTER (WHERE status IN ('queued','running')) AS pending,
          count(*) FILTER (WHERE ${visible}) AS kept,
          count(*) FILTER (WHERE created>?) AS daily
          FROM m40_jobs WHERE owner=?`,
          )
          .get(now - day, owner)
        check(quota.pending < 8, 429, '最多同时保留 8 条未完成任务。')
        check(quota.kept < 80, 429, '最多保留 80 条云端任务，请先下载并清理旧记录。')
        check(quota.daily < 60, 429, '每个账号 24 小时内最多提交 60 条任务。')
        db.prepare(
          `INSERT INTO m40_jobs(owner,id,signature,status,title,goal,input,size,work,revision,created,due,updated)
          VALUES(?,?,?,'queued',?,?,?,?,?,?,?,?,?)`,
        ).run(
          owner,
          id,
          signature,
          title,
          goal,
          text,
          text.length,
          ref?.id ?? null,
          ref?.version ?? null,
          now,
          now + delay * 1000,
          now,
        )
      }
      return { job: show(lookup(owner, id)) }
    })
  }
  function request(data, owner) {
    check(!stopped, 503, '云端任务服务已停止。')
    check(data?.action === 'jobs' && typeof owner === 'string' && owner.length)
    const keys = ['action', 'op', 'session']
    if (data.op === 'list') {
      check(exact(data, keys))
      return { items: list.all(owner).map(show) }
    }
    keys.push('id')
    check(validId(data.id))
    if (data.op === 'create') {
      keys.push('title', 'goal', 'text', 'delay', 'confirmed')
      if (Object.hasOwn(data, 'workspaceRef')) keys.push('workspaceRef')
      check(exact(data, keys))
      return create(data, owner)
    }
    check(['get', 'stop', 'delete'].includes(data.op))
    if (data.op !== 'get') {
      keys.push('confirmed')
      check(data.confirmed === true)
    }
    check(exact(data, keys))
    const row = lookup(owner, data.id)
    if (data.op === 'stop') {
      if (row.status !== 'stopped') {
        const result = db
          .prepare(
            `UPDATE m40_jobs SET status='stopped', input=NULL,lease=NULL,until=NULL,updated=?
           WHERE owner=? AND id=? AND status IN ('queued','running')`,
          )
          .run(clock(), owner, data.id)
        check(result.changes === 1, 409, '任务已经结束，不能停止。')
        if (active && active.id === data.id && active.owner === owner) active.controller.abort()
      }
      return { job: show(lookup(owner, data.id)) }
    }
    if (data.op === 'delete') {
      // Retain just the request key and timestamps to reject stale replays.
      const result = db
        .prepare(
          `UPDATE m40_jobs SET status='deleted',title=NULL,goal=NULL,work=NULL,revision=NULL,
         input=NULL,size=NULL,body=NULL,signature=NULL,updated=?
         WHERE owner=? AND id=? AND status IN ('done','failed','stopped')`,
        )
        .run(clock(), owner, data.id)
      check(result.changes === 1, 409, '请先停止任务或核对最终状态。')
      return { deleted: true }
    }
    return { job: show(row) }
  }

  // A single atomic claim works across processes. Aborted hosts release their
  // own claim, crashed hosts leave an expiring lease. Recovered computation is
  // side-effect free; a fenced update can publish at most one final result.
  async function tick() {
    if (stopped || active) return
    healthy = false
    db.prepare("DELETE FROM m40_jobs WHERE status='deleted' AND updated<=?").run(clock() - 30 * day)
    for (let i = 0; !stopped && i < 8; i++) {
      const now = clock()
      const lease = randomBytes(16).toString('hex')
      const row = ready.get(lease, now + leaseTime, now, now, now)
      if (!row) break
      const { owner, id, title, goal, input } = row
      const controller = new AbortController()
      active = { lease, owner, id, controller }
      let body = null
      try {
        const result = await execute(
          {
            id,
            kind: 'private',
            target: id,
            name: '同步站 Pi 摘录',
            engine: 'extract',
            scope: { company: owner, owner, task: id, source: id },
            role: '资料整理员',
            prompt: goal,
            source: { id, name: title, text: input },
          },
          AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        )
        if (valid(result?.output?.body, 30000)) body = result.output.body
      } catch {
        // Do not persist errors that might contain text from the account.
      } finally {
        if (!stopped) active = null
      }
      if (!stopped) finish.run(body ? 'done' : 'failed', body, clock(), owner, id, lease)
    }
    last = clock()
    healthy = !stopped
  }

  function notifications(owner) {
    const rows = db
      .prepare(
        `SELECT id,status,updated FROM m40_jobs
      WHERE owner=? AND status IN ('done','failed','stopped') ORDER BY updated DESC,rowid DESC LIMIT 80`,
      )
      .all(owner)
    return rows.map(({ id, status, updated }) => ({
      id: id + '.' + status,
      target: id,
      at: updated,
      title:
        status === 'done'
          ? '云端任务已交稿'
          : status === 'failed'
            ? '云端任务未完成'
            : '云端任务已停止',
      level: status === 'done' ? 'action' : status === 'failed' ? 'warning' : 'info',
      detail:
        '任务尾号 ' +
        id.slice(-6) +
        (status === 'done'
          ? ' · 可查看交付正文'
          : status === 'failed'
            ? ' · 请核对输入资料'
            : ' · 已清除待处理原文'),
    }))
  }
  function close() {
    stopped = true
    if (active) {
      const { controller, owner, id, lease } = active
      controller.abort()
      active = null
      unclaim.run(owner, id, lease)
    }
  }
  return {
    request,
    tick,
    notifications,
    close,
    health: () => ({
      service: 'cloud-jobs',
      version: 1,
      ready: !stopped && ((healthy && clock() - last < 15000) || !!active),
    }),
  }
}
