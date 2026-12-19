// A job runs only on the named version, never on a newer upload. Store a minimal
// projection instead of credentials, original material, or arbitrary commands.
import { DatabaseSync } from 'node:sqlite'
import { openCloud } from './station.mjs'

function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
function project(raw) {
  const { company } = JSON.parse(raw)
  const names = new Map(
    company.staff.map((s) => [s.id, typeof s.name === 'string' ? s.name.slice(0, 10) : '']),
  )
  return JSON.stringify(
    company.tasks
      .filter((t) => t.work)
      .map((t) => [
        typeof t.state === 'string' ? t.state.slice(0, 10) : '',
        names.get(t.owner) || '未在岗',
        typeof t.title === 'string' ? t.title.slice(0, 60).replace(/[\r\n]/g, ' ') : '未命名任务',
      ]),
  )
}
function report(payload) {
  const tasks = JSON.parse(payload)
  const done = tasks.filter(([state]) => state === 'done').length
  const waiting = tasks.filter(([state]) => state === 'review')
  const risks = tasks.filter(([state]) => ['blocked', 'failed', 'stopped'].includes(state))
  const follow = [...risks, ...waiting]
  return [
    '工作交付 ' +
      tasks.length +
      ' 单 · 已验收 ' +
      done +
      ' · 待验收 ' +
      waiting.length +
      ' · 需跟进 ' +
      risks.length,
    ...follow
      .slice(0, 8)
      .map(
        ([state, name, title]) =>
          (state === 'review' ? '请验收' : '请跟进') + ' · ' + name + ' · ' + title,
      ),
    ...(follow.length > 8 ? ['另有 ' + (follow.length - 8) + ' 项请在工作台查看。'] : []),
    '统计快照中的工作任务，不含演示任务和独立项目。',
  ].join('\n')
}
export function openHub({ path, database, invite, clock = Date.now, billing }) {
  const cloud = openCloud({ path, database, invite, clock, billing })
  let db
  try {
    db = database ?? new DatabaseSync(path)
    if (db.dialect !== 'postgres') db.exec(`PRAGMA busy_timeout=3000;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS inspections(
      id TEXT PRIMARY KEY, version INTEGER NOT NULL, status TEXT NOT NULL, due INTEGER NOT NULL,
      payload TEXT, report TEXT, finished INTEGER
    );
    CREATE INDEX IF NOT EXISTS inspection_schedule ON inspections(due) WHERE status='queued';`)
    return startInspections(cloud, db, clock, close)
  } catch (error) {
    close()
    throw error
  }

  function close() {
    try {
      if (!database) db?.close()
    } finally {
      cloud.close()
    }
  }
}

function startInspections(cloud, db, clock, release) {
  const read = db.prepare('SELECT version,status,due,report,finished FROM inspections WHERE id=?')
  const complete = db.prepare(
    "UPDATE inspections SET status='done',finished=?,report=?,payload=NULL WHERE id=? AND version=? AND status='queued'",
  )
  function tick() {
    const now = clock()
    for (const row of db
      .prepare(
        "SELECT id,version,payload FROM inspections WHERE status='queued' AND due<=? ORDER BY due LIMIT 8",
      )
      .all(now))
      complete.run(now, report(row.payload), row.id, row.version)
  }
  tick()
  const timer = setInterval(() => {
    try {
      tick()
    } catch {
      console.error('云端巡检暂未完成，请检查存储服务。')
    }
  }, 1500)
  timer.unref()
  async function request(data) {
    if (data?.action !== 'inspection') {
      const result = await cloud.request(data)
      if (data.action === 'push' && result.item.version > 1) {
        db.prepare('DELETE FROM inspections WHERE id=? AND version<?').run(
          result.item.id,
          result.item.version,
        )
      }
      return result
    }
    const { op, session, id, version, delay = 0 } = data
    check(
      ['queue', 'cancel', 'status'].includes(op) && [0, 60, 3600].includes(delay),
      '请检查巡检时间和操作。',
    )
    // The cloud store authorizes every operation, including result reads.
    const { item, raw } = await cloud.request({ action: 'pull', session, id })
    check(item.version === version, '快照已更新，请刷新后选择当前版本。', 409)
    if (op === 'queue') {
      const payload = project(raw)
      db.prepare(
        `INSERT INTO inspections(id,version,status,due,payload) VALUES(?,?,'queued',?,?)
        ON CONFLICT(id) DO UPDATE SET version=excluded.version,status='queued',due=excluded.due,
        payload=excluded.payload,report=NULL,finished=NULL
        WHERE inspections.version<excluded.version OR (inspections.version=excluded.version AND inspections.status='cancelled')`,
      ).run(id, version, clock() + 1000 * delay, payload)
    }
    if (op === 'cancel') {
      db.prepare(
        "UPDATE inspections SET status='cancelled',payload=NULL WHERE id=? AND version=? AND status='queued'",
      ).run(id, version)
    }
    tick()
    const job = read.get(id)
    return { job: job?.version === version ? job : null }
  }
  return {
    request,
    worker: cloud.worker,
    webhook: cloud.webhook,
    close() {
      clearInterval(timer)
      release()
    },
  }
}
