// Authentication and session revocation live in cloud.mjs. No company JSON,
// local employee permissions or credentials are ever part of a shared order.
import { transaction } from '../persistence/transaction.mjs'
import { randomBytes } from 'node:crypto'

const newID = () => randomBytes(16).toString('hex')
const validId = (v) => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v)
const validVersion = (v) => Number.isSafeInteger(v) && v > 0
const lifetime = 24 * 60 * 60 * 1000
function check(ok, message = '请核对协作操作和字段。', status = 400) {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
const missing = '找不到这份工作单或访问权限已撤销。'
const changed = '工作单已有更新，请刷新并检查变更后再操作。'
const denied = '当前成员无权执行这项操作。'
function field(s, n, multiline = false) {
  check(
    typeof s === 'string' &&
      s.length <= n &&
      s.trim() &&
      s.isWellFormed() &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffd]/u.test(s) &&
      (multiline || !/[\n\t\r]/.test(s)),
    '请检查内容。限 ' + n + ' 字，不可留空或含无效字符。',
  )
  return multiline ? s.replace(/\r\n?/g, '\n') : s.trim()
}

function current(db, actor, id) {
  const row = db
    .prepare(
      `SELECT w.*, m.role FROM co_work w JOIN co_members m
    ON m.work=w.id AND m.account=? WHERE w.id=?`,
    )
    .get(actor, id)
  check(row, missing, 404)
  return row
}

function writable(row, actor, version) {
  check(row.role === 'editor' && row.assignee === actor, denied, 403)
  check(row.version === version, changed, 409)
  check(['working', 'changes'].includes(row.state), '当前阶段不能交稿。', 409)
}

// Reused at M40 admission. A reference is not a capability. The account must
// still be a participating editor, assigned to this exact version.
export function assertWorkspaceRef(db, owner, ref) {
  check(
    ref &&
      typeof ref === 'object' &&
      Object.keys(ref).length === 2 &&
      validId(ref.id) &&
      validVersion(ref.version),
  )
  writable(current(db, owner, ref.id), owner, ref.version)
  return true
}

const commands = {
  create: ['title', 'goal', 'text'],
  list: [],
  get: ['id'],
  join: ['id'],
  decline: ['id'],
  invite: ['id', 'version', 'username', 'role'],
  cancelInvite: ['id', 'version', 'invitation'],
  assign: ['id', 'version', 'username'],
  revoke: ['id', 'version', 'username'],
  submit: ['id', 'version', 'text'],
  comment: ['id', 'version', 'text'],
  return: ['id', 'version', 'text'],
  approve: ['id', 'version'],
  delete: ['id', 'version'],
}
const noticeNames = {
  join: '新成员已加入',
  assign: '负责人已更新',
  comment: '有新讨论',
  submit: '协作稿已提交',
  return: '协作稿已退回',
  approve: '协作稿已验收',
  revoke: '成员权限已更新',
}
export function openM41(db, clock = Date.now) {
  if (db.dialect !== 'postgres') db.exec(`
    CREATE TABLE IF NOT EXISTS co_work(
      id TEXT PRIMARY KEY, creator TEXT NOT NULL REFERENCES cloud_users(id), title TEXT NOT NULL,
      goal TEXT NOT NULL, material TEXT NOT NULL, assignee TEXT REFERENCES cloud_users(id),
      state TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS co_created ON co_work(creator);
    CREATE TABLE IF NOT EXISTS co_members(
      work TEXT NOT NULL REFERENCES co_work(id) ON DELETE CASCADE, account TEXT NOT NULL REFERENCES cloud_users(id),
      role TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY(work,account)
    );
    CREATE INDEX IF NOT EXISTS co_access ON co_members(account);
    CREATE TABLE IF NOT EXISTS co_invites(
      id TEXT PRIMARY KEY, work TEXT NOT NULL REFERENCES co_work(id) ON DELETE CASCADE,
      target TEXT NOT NULL REFERENCES cloud_users(id), role TEXT NOT NULL, expires INTEGER NOT NULL,
      UNIQUE(work,target)
    );
    CREATE INDEX IF NOT EXISTS co_inbox ON co_invites(target);
    CREATE TABLE IF NOT EXISTS co_events(
      work TEXT NOT NULL REFERENCES co_work(id) ON DELETE CASCADE, version INTEGER NOT NULL,
      at INTEGER NOT NULL, op TEXT NOT NULL, author TEXT NOT NULL REFERENCES cloud_users(id), note TEXT NOT NULL,
      PRIMARY KEY(work,version)
    );
    CREATE TABLE IF NOT EXISTS co_drafts(
      work TEXT NOT NULL REFERENCES co_work(id) ON DELETE CASCADE, revision INTEGER NOT NULL,
      at INTEGER NOT NULL, author TEXT NOT NULL REFERENCES cloud_users(id), body TEXT NOT NULL,
      PRIMARY KEY(work,revision)
    );
  `)
  const summary = `SELECT w.id,w.title,w.state,w.version,w.updated,w.revision,m.role,
    u.display AS creator,a.display AS assignee FROM co_members m JOIN co_work w ON w.id=m.work
    JOIN cloud_users u ON u.id=w.creator LEFT JOIN cloud_users a ON a.id=w.assignee WHERE m.account=?`
  const inbox = (actor, now) =>
    db
      .prepare(
        `SELECT i.id,i.role,i.expires,u.display AS creator
    FROM co_invites i JOIN co_work w ON i.work=w.id JOIN cloud_users u ON w.creator=u.id
    WHERE i.target=? AND i.expires>? ORDER BY i.expires DESC`,
      )
      .all(actor, now)
  function list(actor, now) {
    return {
      items: db.prepare(summary + ' ORDER BY w.updated DESC,w.rowid DESC').all(actor),
      invitations: inbox(actor, now),
    }
  }
  function read(actor, id, now) {
    const order = current(db, actor, id)
    const item = db.prepare(summary + ' AND w.id=?').get(actor, id)
    const members = db
      .prepare(
        `SELECT u.display AS username, m.role FROM co_members m
      JOIN cloud_users u ON m.account=u.id WHERE work=? ORDER BY m.since`,
      )
      .all(id)
    const pending =
      order.role === 'owner'
        ? db
            .prepare(
              `SELECT i.id,u.display AS username,i.expires,i.role
      FROM co_invites i JOIN cloud_users u ON u.id=i.target WHERE i.work=? AND expires>? ORDER BY i.expires`,
            )
            .all(id, now)
        : []
    const history = db
      .prepare(
        `SELECT u.display AS username, e.version,e.at,e.op,e.note FROM co_events e
      JOIN cloud_users u ON u.id=e.author WHERE e.work=? ORDER BY version DESC`,
      )
      .all(id)
    const drafts = db
      .prepare(
        `SELECT u.display AS username,d.at,d.revision,d.body FROM co_drafts d
      JOIN cloud_users u ON u.id=d.author WHERE d.work=? ORDER BY revision DESC`,
      )
      .all(id)
    return {
      ...item,
      goal: order.goal,
      text: order.material,
      members,
      pending,
      history,
      drafts,
      delivery: drafts[0]?.body ?? '',
    }
  }
  function notifications(actor) {
    const invited = inbox(actor, clock()).map((i) => ({
      id: 'invite-' + i.id,
      title: '收到协作邀请',
      detail: '请核对发起人和角色，24 小时内决定是否加入。',
      level: 'action',
      at: i.expires - lifetime,
    }))
    // Active membership and its join version are checked every time. Old
    // notifications cannot be revived by rejoining or by a stale client.
    const events = db
      .prepare(
        `SELECT e.work,e.version,e.at,e.op,m.role,w.assignee,w.state,
      NOT EXISTS (SELECT 1 FROM co_events n WHERE n.work=e.work AND n.version>e.version
        AND n.op IN ('assign','submit','return','approve')) AS latest
      FROM co_events e
      JOIN co_members m ON m.work=e.work AND m.account=? AND e.version>=m.since
      JOIN co_work w ON w.id=e.work WHERE e.author<>? AND e.op NOT IN ('invite','cancelInvite','create')
      ORDER BY e.at DESC,e.rowid DESC LIMIT 64`,
      )
      .all(actor, actor)
    return [
      ...invited,
      ...events.map((e) => {
        const action =
          e.latest &&
          ((e.op === 'submit' && e.role === 'owner' && e.state === 'review') ||
            ((e.op === 'assign' || e.op === 'return') &&
              e.assignee === actor &&
              ['working', 'changes'].includes(e.state)))
        const title =
          action && e.op === 'submit'
            ? '协作稿待验收'
            : action && e.op === 'return'
              ? '协作稿需要修改'
              : noticeNames[e.op]
        return {
          id: 'work-' + e.work + '-' + e.version,
          target: e.work,
          title,
          detail: '协作单 ' + e.work.slice(-6) + ' · v' + e.version + '，请打开查看当前进度。',
          level: action ? (e.op === 'return' ? 'warning' : 'action') : 'info',
          at: e.at,
        }
      }),
    ]
  }
  function record(id, version, actor, op, note, at) {
    db.prepare('INSERT INTO co_events(work,version,at,op,author,note) VALUES(?,?,?,?,?,?)').run(id, version, at, op, actor, note)
    db.prepare('DELETE FROM co_events WHERE work=? AND version<=?').run(id, version - 80)
  }
  function available(actor) {
    check(
      db.prepare('SELECT COUNT(*) AS n FROM co_members WHERE account=?').get(actor).n < 128,
      '每个账号最多参与 128 张工作单。',
      409,
    )
  }
  function user(username) {
    const key = field(username, 128).normalize('NFKC').trim().toLowerCase()
    const person = db.prepare('SELECT id,display FROM cloud_users WHERE account=?').get(key)
    check(person, '请核对同一站点上的已注册账号。', 400)
    return person
  }
  function apply(data, actor, now) {
    const { op, id, version } = data
    if (op === 'list') return list(actor, now)
    if (op === 'get') return { item: read(actor, id, now) }
    db.prepare('DELETE FROM co_invites WHERE expires<=?').run(now)
    if (op === 'create') {
      available(actor)
      check(
        db.prepare('SELECT COUNT(*) AS n FROM co_work WHERE creator=?').get(actor).n < 32,
        '每个账号最多发起 32 份工作单，请先清理旧单。',
        409,
      )
      const code = newID()
      db.prepare(
        `INSERT INTO co_work(id,creator,title,goal,material,state,version,updated)
        VALUES(?,?,?,?,?,'open',1,?)`,
      ).run(
        code,
        actor,
        field(data.title, 120),
        field(data.goal, 300),
        field(data.text, 12000, true),
        now,
      )
      db.prepare("INSERT INTO co_members VALUES(?,?,'owner',1)").run(code, actor)
      record(code, 1, actor, op, '', now)
      return { item: read(actor, code, now) }
    }
    if (op === 'join' || op === 'decline') {
      const invite = db
        .prepare('SELECT * FROM co_invites WHERE id=? AND target=? AND expires>?')
        .get(id, actor, now)
      check(invite, '邀请不存在、已处理或已过期。', 404)
      db.prepare('DELETE FROM co_invites WHERE id=?').run(id)
      if (op === 'decline') return { ok: true }
      available(actor)
      const work = db.prepare('SELECT version,state FROM co_work WHERE id=?').get(invite.work)
      check(work && work.state !== 'done', '工作单已结束。', 409)
      const next = work.version + 1
      db.prepare('INSERT INTO co_members VALUES(?,?,?,?)').run(
        invite.work,
        actor,
        invite.role,
        next,
      )
      db.prepare('UPDATE co_work SET version=?,updated=? WHERE id=?').run(next, now, invite.work)
      record(invite.work, next, actor, op, invite.role, now)
      return { item: read(actor, invite.work, now) }
    }
    const row = current(db, actor, id)
    if (op === 'comment') check(row.role !== 'viewer', denied, 403)
    else if (op === 'submit') writable(row, actor, version)
    else check(row.role === 'owner', denied, 403)
    check(version === row.version, changed, 409)
    if (op === 'delete') {
      db.prepare('DELETE FROM co_work WHERE id=?').run(id)
      return { ok: true }
    }
    check(row.state !== 'done' || op === 'revoke', '该单已验收，不能再修改内容。', 409)
    const next = version + 1
    let note = ''
    if (op === 'invite') {
      check(['editor', 'viewer'].includes(data.role))
      const target = user(data.username)
      check(
        !db.prepare('SELECT 1 FROM co_members WHERE work=? AND account=?').get(id, target.id),
        '该账号已加入。',
        409,
      )
      check(
        !db.prepare('SELECT 1 FROM co_invites WHERE work=? AND target=?').get(id, target.id),
        '该账号已有有效邀请。',
        409,
      )
      const total = db
        .prepare(
          `SELECT (SELECT COUNT(*) FROM co_members WHERE work=?) +
        (SELECT COUNT(*) FROM co_invites WHERE work=?) AS n`,
        )
        .get(id, id)
      check(total.n < 12, '每张工作单含邀请最多 12 人。', 409)
      check(
        db.prepare('SELECT COUNT(*) AS n FROM co_invites WHERE target=?').get(target.id).n < 32,
        '该账号邀请已满。',
        409,
      )
      db.prepare('INSERT INTO co_invites VALUES(?,?,?,?,?)').run(
        newID(),
        id,
        target.id,
        data.role,
        now + lifetime,
      )
      note = data.role
    } else if (op === 'cancelInvite') {
      check(validId(data.invitation))
      check(
        db.prepare('DELETE FROM co_invites WHERE work=? AND id=?').run(id, data.invitation).changes,
        '邀请已处理或过期，请刷新。',
        409,
      )
    } else if (op === 'assign' || op === 'revoke') {
      const person = user(data.username)
      const member = db
        .prepare('SELECT role FROM co_members WHERE work=? AND account=?')
        .get(id, person.id)
      check(member && member.role !== 'owner', '请选择已加入的其他成员。')
      if (op === 'assign') {
        check(member.role === 'editor', '只能分配给协作成员。', 403)
        check(
          row.state !== 'review' && row.assignee !== person.id,
          '需先处理现有交稿或选择其他成员。',
          409,
        )
        row.assignee = person.id
        row.state = 'working'
      } else {
        db.prepare('DELETE FROM co_members WHERE work=? AND account=?').run(id, person.id)
        if (row.assignee === person.id) {
          row.assignee = null
          if (row.state !== 'done') row.state = 'open'
        }
      }
      note = person.display
    } else if (op === 'comment') note = field(data.text, 1000, true)
    else if (op === 'submit') {
      row.state = 'review'
      row.revision++
      db.prepare('INSERT INTO co_drafts VALUES(?,?,?,?,?)').run(
        id,
        row.revision,
        now,
        actor,
        field(data.text, 30000, true),
      )
      db.prepare('DELETE FROM co_drafts WHERE work=? AND revision<=?').run(id, row.revision - 8)
      note = '第 ' + row.revision + ' 稿'
    } else {
      check(row.state === 'review', '当前没有可验收的稿件。', 409)
      if (op === 'approve') {
        row.state = 'done'
        db.prepare('DELETE FROM co_invites WHERE work=?').run(id)
      } else {
        check(op === 'return')
        note = field(data.text, 1000, true)
        row.state = 'changes'
      }
    }
    check(
      db
        .prepare(
          `UPDATE co_work SET version=?,updated=?,state=?,assignee=?,revision=?
      WHERE id=? AND version=?`,
        )
        .run(next, now, row.state, row.assignee, row.revision, id, version).changes === 1,
      changed,
      409,
    )
    record(id, next, actor, op, note, now)
    return { item: read(actor, id, now) }
  }
  function request(data, actor) {
    const op = data?.op
    check(validId(actor) && typeof op === 'string' && Object.hasOwn(commands, op))
    const keys = ['action', 'session', 'op', ...commands[op]]
    check(
      data.action === 'collab' &&
        Object.keys(data).length === keys.length &&
        keys.every((k) => Object.hasOwn(data, k)),
    )
    if ('id' in data) check(validId(data.id))
    if ('version' in data) check(validVersion(data.version))
    return transaction(db, () => apply(data, actor, clock()), {
      readOnly: op === 'get' || op === 'list',
    })
  }
  return {
    request,
    notifications,
    assertWorkspaceRef: (owner, ref) => assertWorkspaceRef(db, owner, ref),
  }
}
