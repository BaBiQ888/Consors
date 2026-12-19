// Membership is checked on every operation. Local employee permissions never grant access here.
import { randomBytes } from 'node:crypto'
import { object } from '../domain/cloud.ts'
import {
  type CollaborationRepository,
  type WorkOp,
  operation,
  check,
  field,
  validId,
  validVersion,
  writable,
  lifetime,
  missing,
  changed,
  denied,
  commands,
  noticeNames,
} from '../domain/collaboration.ts'

const newID = () => randomBytes(16).toString('hex')

export function openCollaboration(store: CollaborationRepository, clock: () => number) {
  function current(actor: string, id: string) {
    const row = store.current(actor, id)
    check(row, missing, 404)
    return row
  }
  function list(actor: string, now: number) {
    return { items: store.items(actor), invitations: store.inbox(actor, now) }
  }
  function read(actor: string, id: string, now: number) {
    const order = current(actor, id)
    const item = store.summary(actor, id)
    const members = store.members(id)
    const pending = order.role === 'owner' ? store.pending(id, now) : []
    const history = store.history(id)
    const drafts = store.drafts(id)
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
  function notifications(actor: string) {
    const invited = store.inbox(actor, clock()).map((i) => ({
      id: 'invite-' + i.id,
      title: '收到协作邀请',
      detail: '请核对发起人和角色，24 小时内决定是否加入。',
      level: 'action',
      at: i.expires - lifetime,
    }))
    // Active membership and its join version are checked every time. Old
    // notifications cannot be revived by rejoining or by a stale client.
    const events = store.events(actor)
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
  function available(actor: string) {
    check(store.participations(actor) < 128, '每个账号最多参与 128 张工作单。', 409)
  }
  function user(username: unknown) {
    const key = field(username, 128)
      .normalize('NFKC')
      .trim()
      .toLowerCase()
    const person = store.user(key)
    check(person, '请核对同一站点上的已注册账号。', 400)
    return person
  }
  function apply(data: Record<string, unknown>, op: WorkOp, actor: string, now: number) {
    const { id, version } = data
    if (op === 'list') return list(actor, now)
    if (op === 'get') {
      check(validId(id))
      return { item: read(actor, id, now) }
    }
    store.expire(now)
    if (op === 'create') {
      available(actor)
      check(store.created(actor) < 32, '每个账号最多发起 32 份工作单，请先清理旧单。', 409)
      const code = newID()
      store.create(
        code,
        actor,
        field(data.title, 120),
        field(data.goal, 300),
        field(data.text, 12000, true),
        now,
      )
      store.record(code, 1, actor, op, '', now)
      return { item: read(actor, code, now) }
    }
    check(validId(id))
    if (op === 'join' || op === 'decline') {
      const invite = store.invitation(id, actor, now)
      check(invite, '邀请不存在、已处理或已过期。', 404)
      store.decide(id)
      if (op === 'decline') return { ok: true }
      available(actor)
      const work = store.status(invite.work)
      check(work && work.state !== 'done', '工作单已结束。', 409)
      const next = work.version + 1
      store.join(invite.work, actor, invite.role, next, now)
      store.record(invite.work, next, actor, op, invite.role, now)
      return { item: read(actor, invite.work, now) }
    }
    const row = current(actor, id)
    if (op === 'comment') check(row.role !== 'viewer', denied, 403)
    else if (op === 'submit') writable(row, actor, version)
    else check(row.role === 'owner', denied, 403)
    check(version === row.version, changed, 409)
    if (op === 'delete') {
      store.remove(id)
      return { ok: true }
    }
    check(row.state !== 'done' || op === 'revoke', '该单已验收，不能再修改内容。', 409)
    const next = version + 1
    let note = ''
    if (op === 'invite') {
      check(data.role === 'editor' || data.role === 'viewer')
      const target = user(data.username)
      check(!store.member(id, target.id), '该账号已加入。', 409)
      check(!store.invited(id, target.id), '该账号已有有效邀请。', 409)
      check(store.size(id) < 12, '每张工作单含邀请最多 12 人。', 409)
      check(store.invitationCount(target.id) < 32, '该账号邀请已满。', 409)
      store.invite(newID(), id, target.id, data.role, now + lifetime)
      note = data.role
    } else if (op === 'cancelInvite') {
      check(validId(data.invitation))
      check(store.cancel(id, data.invitation), '邀请已处理或过期，请刷新。', 409)
    } else if (op === 'assign' || op === 'revoke') {
      const person = user(data.username)
      const member = store.member(id, person.id)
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
        store.revoke(id, person.id)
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
      store.submit(id, row.revision, now, actor, field(data.text, 30000, true))
      note = '第 ' + row.revision + ' 稿'
    } else {
      check(row.state === 'review', '当前没有可验收的稿件。', 409)
      if (op === 'approve') {
        row.state = 'done'
        store.clearInvites(id)
      } else {
        check(op === 'return')
        note = field(data.text, 1000, true)
        row.state = 'changes'
      }
    }
    check(store.save(row, now), changed, 409)
    store.record(id, next, actor, op, note, now)
    return { item: read(actor, id, now) }
  }
  function request(data: unknown, actor: string) {
    check(object(data))
    const op = data.op
    check(validId(actor) && operation(op))
    const keys = ['action', 'session', 'op', ...commands[op]]
    check(
      data.action === 'collab' &&
        Object.keys(data).length === keys.length &&
        keys.every((k) => Object.hasOwn(data, k)),
    )
    if ('id' in data) check(validId(data.id))
    if ('version' in data) check(validVersion(data.version))
    return store.run(() => apply(data, op, actor, clock()), op === 'get' || op === 'list')
  }
  return {
    request,
    notifications,
  }
}
